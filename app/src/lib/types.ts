// JSON shapes served by /api/chain. All scaled integers are plain numbers
// (devnet rehearsal amounts stay far below Number.MAX_SAFE_INTEGER).

export type QuoteStateName = "open" | "paid" | "settled" | "closed" | "held";

export interface PoolJson {
  pubkey: string;
  authority: string;
  keeper: string;
  mint: string;
  vault: string;
  vaultBalance: number; // scaled units held in the vault right now
  openExposure: number;
  totalQuotes: number;
  totalPaidOut: number;
}

export interface QuoteJson {
  pubkey: string;
  merchant: string;
  buyer: string;
  mint: string;
  pool: string;
  quoteId: string;
  notionalNgn: number;
  tokenAmount: number;
  quoteRateScaled: number;
  bandBps: number;
  premiumBps: number;
  premiumAmount: number;
  windowEnd: number;
  paymentRegistered: boolean;
  paymentTx: string | null; // base58 signature, when registered
  quoteSnapshotHash: string; // hex
  settlementRateScaled: number;
  settlementSnapshotHash: string; // hex
  state: QuoteStateName;
  /** Display divisor for this quote's scaled amounts (see chain.ts). */
  displayScale: number;
}

export interface ChainJson {
  pools: PoolJson[];
  quotes: QuoteJson[];
  fetchedAt: number;
}
