use anchor_lang::prelude::*;

/// One guarantee pool per payout mint. Seeds: ["pool", mint].
#[account]
#[derive(InitSpace)]
pub struct Pool {
    /// Admin only (Jackson's wallet).
    pub authority: Pubkey,
    /// Trusted quote/payment/rate attestor. Required for quote issuance,
    /// payment registration and settlement.
    pub keeper: Pubkey,
    /// The payout token mint for this pool.
    pub mint: Pubkey,
    /// The pool's token account PDA, seeds ["vault", pool].
    pub vault: Pubkey,
    /// Running worst-case obligation across open quotes, in token units.
    /// Each open quote contributes token_amount x 10 percent (the slip cap).
    pub open_exposure: u64,
    pub total_quotes: u64,
    pub total_paid_out: u64,
    pub bump: u8,
    pub vault_bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum QuoteState {
    Open,
    Paid,
    Settled,
    Closed,
    Held,
}

/// One guaranteed quote. Seeds: ["quote", merchant, quote_id].
#[account]
#[derive(InitSpace)]
pub struct QuoteRecord {
    pub merchant: Pubkey,
    /// Set at payment registration; zero before.
    pub buyer: Pubkey,
    pub mint: Pubkey,
    pub pool: Pubkey,
    pub quote_id: u64,
    /// The NGN amount the merchant priced at, scaled by 1,000,000.
    pub notional_ngn: u64,
    /// What the buyer pays, in this mint's base units (10^mint.decimals).
    pub token_amount: u64,
    /// NGN per token x 1,000,000, as read by the server at quote time.
    pub quote_rate_scaled: u64,
    pub band_bps: u16,
    pub premium_bps: u16,
    /// Premium paid into the vault at issue, in token units.
    pub premium_amount: u64,
    pub window_end: i64,
    /// Recorded payment signature reference; zero before payment.
    pub payment_tx: [u8; 64],
    pub payment_registered: bool,
    /// Hash of the CoinGecko quote response.
    pub quote_snapshot_hash: [u8; 32],
    /// Zero until settled.
    pub settlement_rate_scaled: u64,
    pub settlement_snapshot_hash: [u8; 32],
    pub state: QuoteState,
    pub bump: u8,
}
