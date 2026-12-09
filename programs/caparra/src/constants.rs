use anchor_lang::prelude::*;

/// PDA seeds
#[constant]
pub const POOL_SEED: &[u8] = b"pool";

#[constant]
pub const VAULT_SEED: &[u8] = b"vault";

#[constant]
pub const QUOTE_SEED: &[u8] = b"quote";

/// Rates are stored as NGN per token x RATE_SCALE.
pub const RATE_SCALE: u64 = 1_000_000;

/// Band bounds in basis points. Default 200 (2 percent). Tight bands down to
/// 10 bps are allowed on purpose (9 Dec audit, feature 3): a breach should be
/// a normal, schedulable event, not a rarity.
pub const MIN_BAND_BPS: u16 = 10;
pub const MAX_BAND_BPS: u16 = 1_000;
pub const DEFAULT_BAND_BPS: u16 = 200;

/// Premium bounds in basis points. Defaults are set by the server from
/// measured expected loss (SWITCHING_VALUE.md): SOL 250 bps, USDC 25 bps.
pub const MIN_PREMIUM_BPS: u16 = 25;
pub const MAX_PREMIUM_BPS: u16 = 500;

/// The slip cap: the pool never covers a settlement rate below 90 percent of
/// the quote rate, so a quote's worst case is 10 percent of its token amount.
pub const SLIP_CAP_BPS: u64 = 1_000;

/// Underwriting gate: open worst-case exposure may not exceed 80 percent of
/// the vault balance.
pub const GATE_PERCENT: u64 = 80;

pub const BPS_DENOMINATOR: u64 = 10_000;
