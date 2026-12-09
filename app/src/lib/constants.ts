// Shared constants for the Caparra frontend.
// Amounts follow the program's scaled unit system, the same one used in the
// Day 2 and Day 3 devnet rehearsals: notional_ngn is NGN x 1e6 and
// token_amount is token x 1e6. Display helpers in format.ts divide by 1e6.

export const PROGRAM_ID =
  process.env.NEXT_PUBLIC_CAPARRA_PROGRAM_ID ??
  "GYHZyx4WvJbbEiMjg2PQji6wf2jaSdzjNFhUfHd3hf8j";

export const RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL ?? "https://api.devnet.solana.com";

export const NETWORK = process.env.NEXT_PUBLIC_SOLANA_NETWORK ?? "devnet";

export const UNIT = 1_000_000; // scaled units per whole NGN / per whole token

export const USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const TEST_MINT = "BLN1aY81hkwf8pvWTVouM6WTvRbbTgp292aHDrmgDTGQ";

export interface TokenMeta {
  symbol: string;
  name: string;
  coingeckoId: string;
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
  [USDC_MINT]: { symbol: "USDC", name: "USD Coin (devnet)", coingeckoId: "usd-coin", displayScale: UNIT },
  [WSOL_MINT]: { symbol: "SOL", name: "Wrapped SOL", coingeckoId: "solana", displayScale: UNIT },
  [TEST_MINT]: {
    symbol: "TEST",
    name: "Rehearsal test mint",
    coingeckoId: "solana",
    rehearsalMint: true,
    displayScale: 1,
  },
};

export function tokenMeta(mint: string): TokenMeta {
  return (
    TOKENS[mint] ?? {
      symbol: "TOKEN",
      name: "Unknown mint",
      coingeckoId: "solana",
      displayScale: UNIT,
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
