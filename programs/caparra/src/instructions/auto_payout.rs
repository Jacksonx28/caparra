use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

use crate::{
    constants::*,
    error::CaparraError,
    state::{Pool, QuoteRecord, QuoteState},
};

#[derive(Accounts)]
pub struct AutoPayout<'info> {
    /// Only the keeper recorded on the pool may settle quotes; enforced in
    /// the handler so the failure surfaces as WrongKeeper.
    pub keeper: Signer<'info>,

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
        mut,
        seeds = [QUOTE_SEED, quote.merchant.as_ref(), quote.quote_id.to_le_bytes().as_ref()],
        bump = quote.bump,
        constraint = quote.pool == pool.key() @ CaparraError::PaymentMismatch,
        constraint = quote.mint == pool.mint @ CaparraError::PaymentMismatch
    )]
    pub quote: Account<'info, QuoteRecord>,

    #[account(
        mut,
        seeds = [VAULT_SEED, pool.key().as_ref()],
        bump = pool.vault_bump,
        token::mint = mint,
        token::authority = pool
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = mint,
        constraint = merchant_token_account.owner == quote.merchant @ CaparraError::PaymentMismatch
    )]
    pub merchant_token_account: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

/// Settle a paid quote at window close. Keeper only, Paid quotes only, and
/// only at or after window_end.
///
/// The maths is deterministic and published (PROGRAM_WORKLIST.md), so anyone
/// can recompute the payout from the quote snapshot and the settlement
/// snapshot:
/// - floor_rate = quote_rate x (1 - band). At or above it: no payout, the
///   quote closes.
/// - Below it: the covered settlement rate is floored at 90 percent of the
///   quote rate (the 10 percent slip cap). shortfall per token =
///   floor_rate - covered_rate, and
///   payout = token_amount x shortfall_per_token / covered_rate,
///   additionally clamped to the quote's worst case (10 percent of
///   token_amount), which is exactly the exposure the underwriting gate
///   reserved at issue time. The pool can therefore never owe more on a
///   quote than the gate allowed for.
/// - Exactly one settlement per quote, enforced by state; the quote's
///   worst-case exposure is released back to the pool either way.
pub fn handle_auto_payout(
    ctx: Context<AutoPayout>,
    settlement_rate_scaled: u64,
    settlement_snapshot_hash: [u8; 32],
) -> Result<()> {
    // ---- Keeper only -------------------------------------------------------
    require!(
        ctx.accounts.keeper.key() == ctx.accounts.pool.keeper,
        CaparraError::WrongKeeper
    );

    // ---- State: exactly one settlement, and only on a paid quote -----------
    match ctx.accounts.quote.state {
        QuoteState::Paid => {}
        QuoteState::Settled | QuoteState::Closed => {
            return err!(CaparraError::AlreadySettled)
        }
        QuoteState::Open | QuoteState::Held => {
            return err!(CaparraError::NotPaid)
        }
    }
    require!(ctx.accounts.quote.payment_registered, CaparraError::NotPaid);

    // ---- Window must have closed -------------------------------------------
    let clock = Clock::get()?;
    require!(
        clock.unix_timestamp >= ctx.accounts.quote.window_end,
        CaparraError::WindowNotClosed
    );
    require!(settlement_rate_scaled > 0, CaparraError::InvalidRate);

    // ---- Deterministic claim maths (u128 headroom, all checked) ------------
    let quote = &ctx.accounts.quote;
    let quote_rate = quote.quote_rate_scaled as u128;
    let settlement = settlement_rate_scaled as u128;
    let band = quote.band_bps as u128;

    let floor_rate = quote_rate
        .checked_mul(BPS_DENOMINATOR as u128 - band)
        .ok_or(CaparraError::MathOverflow)?
        / BPS_DENOMINATOR as u128;
    // The covered settlement rate never drops below 90 percent of the quote
    // rate: the 10 percent slip cap.
    let cap_rate = quote_rate
        .checked_mul(BPS_DENOMINATOR as u128 - SLIP_CAP_BPS as u128)
        .ok_or(CaparraError::MathOverflow)?
        / BPS_DENOMINATOR as u128;
    // The exposure this quote reserved at issue time, and the most it can
    // ever pay out.
    let worst_case = (quote.token_amount as u128)
        .checked_mul(SLIP_CAP_BPS as u128)
        .ok_or(CaparraError::MathOverflow)?
        / BPS_DENOMINATOR as u128;
    let worst_case =
        u64::try_from(worst_case).map_err(|_| error!(CaparraError::MathOverflow))?;

    let breached = settlement < floor_rate;
    let mut payout: u64 = 0;
    if breached {
        let covered_rate = settlement.max(cap_rate);
        let shortfall_per_token = floor_rate.saturating_sub(covered_rate);
        let raw_payout = (quote.token_amount as u128)
            .checked_mul(shortfall_per_token)
            .ok_or(CaparraError::MathOverflow)?
            / covered_rate;
        let raw_payout =
            u64::try_from(raw_payout).map_err(|_| error!(CaparraError::MathOverflow))?;
        payout = raw_payout.min(worst_case);
    }

    // ---- Pay out of the vault, signed by the Pool PDA ----------------------
    if payout > 0 {
        let mint_key = ctx.accounts.mint.key();
        let pool_seeds: &[&[u8]] = &[POOL_SEED, mint_key.as_ref(), &[ctx.accounts.pool.bump]];
        let signer_seeds: &[&[&[u8]]] = &[pool_seeds];
        let cpi_accounts = Transfer {
            from: ctx.accounts.vault.to_account_info(),
            to: ctx.accounts.merchant_token_account.to_account_info(),
            authority: ctx.accounts.pool.to_account_info(),
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            cpi_accounts,
            signer_seeds,
        );
        token::transfer(cpi_ctx, payout)?;
    }

    // ---- Record the settlement and release the exposure --------------------
    let quote = &mut ctx.accounts.quote;
    quote.settlement_rate_scaled = settlement_rate_scaled;
    quote.settlement_snapshot_hash = settlement_snapshot_hash;
    quote.state = if breached {
        QuoteState::Settled
    } else {
        QuoteState::Closed
    };

    let pool = &mut ctx.accounts.pool;
    pool.open_exposure = pool
        .open_exposure
        .checked_sub(worst_case)
        .ok_or(CaparraError::MathOverflow)?;
    pool.total_paid_out = pool
        .total_paid_out
        .checked_add(payout)
        .ok_or(CaparraError::MathOverflow)?;

    msg!(
        "Quote {} settled: quote_rate {}, settlement_rate {}, floor {}, payout {}",
        quote.quote_id,
        quote.quote_rate_scaled,
        settlement_rate_scaled,
        u64::try_from(floor_rate).unwrap_or(u64::MAX),
        payout
    );
    Ok(())
}
