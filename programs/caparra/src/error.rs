use anchor_lang::prelude::*;

#[error_code]
pub enum CaparraError {
    #[msg("Underwriting gate exceeded: open worst-case exposure plus this quote would pass 80 percent of the vault balance")]
    GateExceeded,
    #[msg("Only the pool keeper may call this instruction")]
    WrongKeeper,
    #[msg("Quote has no registered payment")]
    NotPaid,
    #[msg("Quote is already settled or closed")]
    AlreadySettled,
    #[msg("The quote window has not closed yet")]
    WindowNotClosed,
    #[msg("Premium is outside the allowed bounds (25 to 500 bps)")]
    BadPremiumBounds,
    #[msg("Registered payment does not match the quote")]
    PaymentMismatch,
    #[msg("Band is outside the allowed bounds (10 to 1000 bps)")]
    BadBandBounds,
    #[msg("Quote rate must be greater than zero")]
    InvalidRate,
    #[msg("Window length must be greater than zero")]
    InvalidWindow,
    #[msg("Amount must be greater than zero")]
    InvalidAmount,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("Quote is not open (only an open, unpaid quote can expire)")]
    QuoteNotOpen,
    #[msg("The quote window has closed; new payments cannot be registered")]
    WindowClosed,
}
