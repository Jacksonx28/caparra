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

    /// Issue a guaranteed quote: computes the token amount from the quote
    /// rate, charges the premium into the vault, and enforces the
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
}
