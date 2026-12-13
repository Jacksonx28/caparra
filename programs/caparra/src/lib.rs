pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use error::CaparraError;
pub use instructions::*;
pub use state::*;

declare_id!("GYHZyx4WvJbbEiMjg2PQji6wf2jaSdzjNFhUfHd3hf8j");

#[program]
pub mod caparra {
    use super::*;

    /// Create the Pool PDA and its vault token account for one mint, and
    /// record the keeper pubkey. One pool per mint.
    pub fn initialize_pool(ctx: Context<InitializePool>) -> Result<()> {
        crate::instructions::initialize_pool::handle_initialize_pool(ctx)
    }

    /// Issue a keeper-approved guaranteed quote: computes the token amount
    /// from the quote rate, charges the premium into the vault, and enforces the
    /// underwriting gate against the pool's open worst-case exposure.
    pub fn issue_quote(
        ctx: Context<IssueQuote>,
        quote_id: u64,
        notional_ngn: u64,
        quote_rate_scaled: u64,
        band_bps: u16,
        premium_bps: u16,
        window_seconds: i64,
        quote_snapshot_hash: [u8; 32],
    ) -> Result<()> {
        crate::instructions::issue_quote::handle_issue_quote(
            ctx,
            quote_id,
            notional_ngn,
            quote_rate_scaled,
            band_bps,
            premium_bps,
            window_seconds,
            quote_snapshot_hash,
        )
    }

    /// Bind a buyer payment to an open quote: records the buyer, the amount
    /// paid and the payment transaction reference, and moves the quote to
    /// Paid. The pool keeper must attest the payment before the window ends,
    /// and the amount must equal the quote's token amount exactly.
    pub fn register_payment(
        ctx: Context<RegisterPayment>,
        buyer: Pubkey,
        amount_paid: u64,
        payment_tx: [u8; 64],
    ) -> Result<()> {
        crate::instructions::register_payment::handle_register_payment(
            ctx,
            buyer,
            amount_paid,
            payment_tx,
        )
    }

    /// Settle a paid quote at window close (keeper only). Pays the
    /// deterministic shortfall amount from the vault if the settlement rate
    /// fell below the quote's band floor, subject to the 10 percent slip
    /// cap; otherwise closes the quote with no payout. Either way the
    /// quote's reserved exposure is released.
    pub fn auto_payout(
        ctx: Context<AutoPayout>,
        settlement_rate_scaled: u64,
        settlement_snapshot_hash: [u8; 32],
    ) -> Result<()> {
        crate::instructions::auto_payout::handle_auto_payout(
            ctx,
            settlement_rate_scaled,
            settlement_snapshot_hash,
        )
    }

    /// Close out a quote whose window ended with no registered payment.
    /// No payout can ever be made on an expired quote; its reserved
    /// exposure is released back to the pool.
    pub fn expire_quote(ctx: Context<ExpireQuote>) -> Result<()> {
        crate::instructions::expire_quote::handle_expire_quote(ctx)
    }
}
