use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

use crate::{
    constants::*,
    error::CaparraError,
    state::{Pool, QuoteRecord, QuoteState},
};

#[derive(Accounts)]
#[instruction(quote_id: u64)]
pub struct IssueQuote<'info> {
    /// The pool's trusted rate attestor must approve every quote. A merchant
    /// cannot choose an arbitrary reference rate against the pool's funds.
    pub keeper: Signer<'info>,

    #[account(mut)]
    pub merchant: Signer<'info>,

    #[account(
        mut,
        seeds = [POOL_SEED, pool.mint.as_ref()],
        bump = pool.bump,
        has_one = mint,
        has_one = vault
    )]
    pub pool: Account<'info, Pool>,

    pub mint: Account<'info, Mint>,

    #[account(
        init,
        payer = merchant,
        space = 8 + QuoteRecord::INIT_SPACE,
        seeds = [QUOTE_SEED, merchant.key().as_ref(), quote_id.to_le_bytes().as_ref()],
        bump
    )]
    pub quote: Account<'info, QuoteRecord>,

    #[account(
        mut,
        token::mint = mint,
        token::authority = merchant
    )]
    pub merchant_token_account: Account<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [VAULT_SEED, pool.key().as_ref()],
        bump = pool.vault_bump,
        token::mint = mint,
        token::authority = pool
    )]
    pub vault: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_issue_quote(
    ctx: Context<IssueQuote>,
    quote_id: u64,
    notional_ngn: u64,
    quote_rate_scaled: u64,
    band_bps: u16,
    premium_bps: u16,
    window_seconds: i64,
    quote_snapshot_hash: [u8; 32],
) -> Result<()> {
    // ---- Validations -------------------------------------------------------
    require_keys_eq!(
        ctx.accounts.keeper.key(),
        ctx.accounts.pool.keeper,
        CaparraError::WrongKeeper
    );
    require!(notional_ngn > 0, CaparraError::InvalidAmount);
    require!(quote_rate_scaled > 0, CaparraError::InvalidRate);
    require!(
        (MIN_BAND_BPS..=MAX_BAND_BPS).contains(&band_bps),
        CaparraError::BadBandBounds
    );
    require!(
        (MIN_PREMIUM_BPS..=MAX_PREMIUM_BPS).contains(&premium_bps),
        CaparraError::BadPremiumBounds
    );
    require!(window_seconds > 0, CaparraError::InvalidWindow);

    // ---- Derived amounts (u128 headroom, all checked) ----------------------
    // Both the notional and rate use 1e6 scaling, so their scales cancel.
    // Convert the resulting whole-token amount to this mint's base units.
    // WSOL has 9 decimals; using RATE_SCALE here undercharges it by 1,000x.
    let mint_scale = 10u128
        .checked_pow(ctx.accounts.mint.decimals as u32)
        .ok_or(CaparraError::MathOverflow)?;
    let token_amount = (notional_ngn as u128)
        .checked_mul(mint_scale)
        .ok_or(CaparraError::MathOverflow)?
        .checked_div(quote_rate_scaled as u128)
        .ok_or(CaparraError::MathOverflow)?;
    require!(token_amount > 0, CaparraError::InvalidAmount);
    let token_amount =
        u64::try_from(token_amount).map_err(|_| error!(CaparraError::MathOverflow))?;

    let premium_amount = (token_amount as u128)
        .checked_mul(premium_bps as u128)
        .ok_or(CaparraError::MathOverflow)?
        / BPS_DENOMINATOR as u128;
    let premium_amount =
        u64::try_from(premium_amount).map_err(|_| error!(CaparraError::MathOverflow))?;

    // Worst case for this quote: the 10 percent slip cap on its token amount.
    let worst_case = (token_amount as u128)
        .checked_mul(SLIP_CAP_BPS as u128)
        .ok_or(CaparraError::MathOverflow)?
        / BPS_DENOMINATOR as u128;
    let worst_case =
        u64::try_from(worst_case).map_err(|_| error!(CaparraError::MathOverflow))?;

    // ---- Underwriting gate --------------------------------------------------
    // Fail if open exposure plus this quote's worst case would exceed
    // 80 percent of the vault balance (balance read before the premium lands,
    // so the premium being paid in does not inflate its own gate).
    let pool = &ctx.accounts.pool;
    let projected_exposure = (pool.open_exposure as u128)
        .checked_add(worst_case as u128)
        .ok_or(CaparraError::MathOverflow)?;
    let gate_limit = (ctx.accounts.vault.amount as u128)
        .checked_mul(GATE_PERCENT as u128)
        .ok_or(CaparraError::MathOverflow)?
        / 100;
    require!(
        projected_exposure <= gate_limit,
        CaparraError::GateExceeded
    );

    // ---- Premium into the vault --------------------------------------------
    if premium_amount > 0 {
        let cpi_accounts = Transfer {
            from: ctx.accounts.merchant_token_account.to_account_info(),
            to: ctx.accounts.vault.to_account_info(),
            authority: ctx.accounts.merchant.to_account_info(),
        };
        let cpi_ctx = CpiContext::new(ctx.accounts.token_program.key(), cpi_accounts);
        token::transfer(cpi_ctx, premium_amount)?;
    }

    // ---- Record the quote ----------------------------------------------------
    let clock = Clock::get()?;
    let quote = &mut ctx.accounts.quote;
    quote.merchant = ctx.accounts.merchant.key();
    quote.buyer = Pubkey::default();
    quote.mint = ctx.accounts.mint.key();
    quote.pool = ctx.accounts.pool.key();
    quote.quote_id = quote_id;
    quote.notional_ngn = notional_ngn;
    quote.token_amount = token_amount;
    quote.quote_rate_scaled = quote_rate_scaled;
    quote.band_bps = band_bps;
    quote.premium_bps = premium_bps;
    quote.premium_amount = premium_amount;
    quote.window_end = clock
        .unix_timestamp
        .checked_add(window_seconds)
        .ok_or(CaparraError::MathOverflow)?;
    quote.payment_tx = [0u8; 64];
    quote.payment_registered = false;
    quote.quote_snapshot_hash = quote_snapshot_hash;
    quote.settlement_rate_scaled = 0;
    quote.settlement_snapshot_hash = [0u8; 32];
    quote.state = QuoteState::Open;
    quote.bump = ctx.bumps.quote;

    let pool = &mut ctx.accounts.pool;
    pool.open_exposure = pool
        .open_exposure
        .checked_add(worst_case)
        .ok_or(CaparraError::MathOverflow)?;
    pool.total_quotes = pool
        .total_quotes
        .checked_add(1)
        .ok_or(CaparraError::MathOverflow)?;

    msg!(
        "Quote {} issued: {} NGN at rate {} (scaled), token_amount {}, premium {}, worst_case {}",
        quote_id,
        notional_ngn,
        quote_rate_scaled,
        token_amount,
        premium_amount,
        worst_case
    );
    Ok(())
}
