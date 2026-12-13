use anchor_lang::prelude::*;

use crate::{
    constants::*,
    error::CaparraError,
    state::{Pool, QuoteRecord, QuoteState},
};

#[derive(Accounts)]
pub struct ExpireQuote<'info> {
    /// Anyone may expire a quote whose window has ended with no payment;
    /// expiry moves no funds, it only closes the record and releases the
    /// quote's reserved exposure back to the pool.
    pub caller: Signer<'info>,

    #[account(
        mut,
        seeds = [POOL_SEED, pool.mint.as_ref()],
        bump = pool.bump
    )]
    pub pool: Account<'info, Pool>,

    #[account(
        mut,
        seeds = [QUOTE_SEED, quote.merchant.as_ref(), quote.quote_id.to_le_bytes().as_ref()],
        bump = quote.bump,
        constraint = quote.pool == pool.key() @ CaparraError::PaymentMismatch,
        constraint = quote.mint == pool.mint @ CaparraError::PaymentMismatch
    )]
    pub quote: Account<'info, QuoteRecord>,
}

/// Close out a quote that never received a payment.
///
/// Per the worklist, a quote with no registered payment by window end
/// simply expires and no payout can ever be made on it. This instruction is
/// that expiry made explicit: after window_end, an Open quote is closed and
/// its worst-case exposure is released, so an abandoned quote cannot lock
/// pool capacity forever. Paid quotes are not expirable; they settle
/// through auto_payout.
pub fn handle_expire_quote(ctx: Context<ExpireQuote>) -> Result<()> {
    let clock = Clock::get()?;
    require!(
        clock.unix_timestamp >= ctx.accounts.quote.window_end,
        CaparraError::WindowNotClosed
    );

    match ctx.accounts.quote.state {
        QuoteState::Open => {}
        QuoteState::Settled | QuoteState::Closed => {
            return err!(CaparraError::AlreadySettled)
        }
        QuoteState::Paid | QuoteState::Held => {
            return err!(CaparraError::QuoteNotOpen)
        }
    }
    require!(!ctx.accounts.quote.payment_registered, CaparraError::QuoteNotOpen);

    let quote = &ctx.accounts.quote;
    let worst_case = (quote.token_amount as u128)
        .checked_mul(SLIP_CAP_BPS as u128)
        .ok_or(CaparraError::MathOverflow)?
        / BPS_DENOMINATOR as u128;
    let worst_case =
        u64::try_from(worst_case).map_err(|_| error!(CaparraError::MathOverflow))?;
    let quote_id = quote.quote_id;

    let quote = &mut ctx.accounts.quote;
    quote.state = QuoteState::Closed;

    let pool = &mut ctx.accounts.pool;
    pool.open_exposure = pool
        .open_exposure
        .checked_sub(worst_case)
        .ok_or(CaparraError::MathOverflow)?;

    msg!(
        "Quote {} expired unpaid and closed; released worst-case exposure {}",
        quote_id, worst_case
    );
    Ok(())
}
