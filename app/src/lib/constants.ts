// Shared constants for the Caparra frontend.
// Naira notionals/rates use 1e6. Token amounts use each mint's raw units:
// USDC has 6 decimals; wrapped SOL has 9. Keep these scales separate.

export const PROGRAM_ID =
  process.env.NEXT_PUBLIC_CAPARRA_PROGRAM_ID ??
  "GYHZyx4WvJbbEiMjg2PQji6wf2jaSdzjNFhUfHd3hf8j";

export const RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL ?? "https://api.devnet.solana.com";

export const NETWORK = process.env.NEXT_PUBLIC_SOLANA_NETWORK ?? "devnet";

export const UNIT = 1_000_000; // micro-naira / scaled rate units

export const USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const TEST_MINT = "BLN1aY81hkwf8pvWTVouM6WTvRbbTgp292aHDrmgDTGQ";

export interface TokenMeta {
  symbol: string;
  name: string;
  coingeckoId: string;
  decimals: number;
  tokenScale: number;
  /** True for the Day 2 throwaway rehearsal mint. */
  rehearsalMint?: boolean;
  /**
   * Display divisor for scaled amounts of this mint. The product pools use
   * the program unit system (amounts x 1e6). The Day 2 rehearsal fixture on
   * the test mint used whole units, so its records display at scale 1.
   */
  displayScale: number;
}

export const TOKENS: Record<string, TokenMeta> = {
  [USDC_MINT]: { symbol: "USDC", name: "USD Coin (devnet)", coingeckoId: "usd-coin", displayScale: UNIT, decimals: 6, tokenScale: 1_000_000 },
  [WSOL_MINT]: { symbol: "SOL", name: "Wrapped SOL", coingeckoId: "solana", displayScale: UNIT, decimals: 9, tokenScale: 1_000_000_000 },
  [TEST_MINT]: {
    symbol: "TEST",
    name: "Rehearsal test mint",
    coingeckoId: "solana",
    rehearsalMint: true,
    displayScale: 1,
    decimals: 0,
    tokenScale: 1,
  },
};

export function tokenMeta(mint: string): TokenMeta {
  return (
    TOKENS[mint] ?? {
      symbol: "TOKEN",
      name: "Unknown mint",
      coingeckoId: "solana",
      displayScale: UNIT,
      decimals: 6,
      tokenScale: UNIT,
    }
  );
}

/** Mints a visitor can create a payment link for, in display order. */
export const CREATABLE_MINTS = [WSOL_MINT, USDC_MINT];

export function explorerTx(sig: string): string {
  return `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
}

export function explorerAddress(addr: string): string {
  return `https://explorer.solana.com/address/${addr}?cluster=devnet`;
}

export function shortAddr(addr: string, chars = 4): string {
  if (!addr || addr.length <= chars * 2 + 1) return addr;
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`;
}
