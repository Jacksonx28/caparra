// Seeded records from the real devnet rehearsal runs of 9 Dec 2026
// (prep/DAY2_LOG.md and prep/DAY3_LOG.md). These are genuine transactions
// and keeper snapshots, labelled as rehearsal records wherever they show.
// Live chain reads are merged over the top of these by the pages.

export type LedgerEventKind =
  | "pool_seeded"
  | "quote_issued"
  | "payment"
  | "payment_registered"
  | "settlement"
  | "payout"
  | "expiry"
  | "keeper_snapshot";

export interface LedgerEvent {
  id: string;
  ts: number; // unix seconds
  kind: LedgerEventKind;
  title: string;
  detail: string;
  quotePda?: string;
  tx?: string;
  rehearsal: boolean;
}

export const SEED_EVENTS: LedgerEvent[] = [
  {
    id: "d2-test-pool-init",
    ts: 1796836200,
    kind: "pool_seeded",
    title: "Rehearsal pool opened",
    detail: "A pool for the Day 2 test mint was initialised and seeded with 10,000 units so the full lifecycle could run with real funds.",
    tx: "3sF7DGa6BiZytybMLLBgoMGowrcLSDtPmj2eTpzKdkYGH6RnBPtMVG4faU6VboCoZZdQXG9efDiuPKKTRVeVS6j9",
    rehearsal: true,
  },
  {
    id: "d2-test-issue",
    ts: 1796836915,
    kind: "quote_issued",
    title: "Quote issued",
    detail: "₦100,000 at ₦100 per token, 2% band, 90 second window. Premium of 25 units moved into the pool.",
    quotePda: "CTYbz6f4ujtdRpZJz9VRT91aVMKLL74omasxfvbDMKLz",
    tx: "5RmG4w4qfWfvmott5hqjeiCzAGvwwo1so18a9drk8QFvajgvvZNtrnLD267U2f7bNUVzCLYNfxpVzhMu1LAHCY7x",
    rehearsal: true,
  },
  {
    id: "d2-test-payment",
    ts: 1796836940,
    kind: "payment",
    title: "Buyer paid the merchant in full",
    detail: "1,000 units moved directly from buyer to merchant. Nothing was held back.",
    quotePda: "CTYbz6f4ujtdRpZJz9VRT91aVMKLL74omasxfvbDMKLz",
    tx: "3kCa4my9wLWmEf44gBcJEDbDLM5ZBhsabd8L6wZWn5w34DjtRgcwTHjcH1oCNDCY59iXzjibFmCmbsRjfjkdLiMh",
    rehearsal: true,
  },
  {
    id: "d2-test-register",
    ts: 1796836960,
    kind: "payment_registered",
    title: "Payment registered",
    detail: "The payment was recorded against the quote onchain, for the exact quoted amount.",
    quotePda: "CTYbz6f4ujtdRpZJz9VRT91aVMKLL74omasxfvbDMKLz",
    tx: "bmr7XFhJZNxPca3jLsANfXaUDFn2pejnVgBWnVJwsuEfykrKVAyvzjRCKpuugtcjHYLCGkBq2a9mVrEeP28uMPA",
    rehearsal: true,
  },
  {
    id: "d2-test-payout",
    ts: 1796837005,
    kind: "payout",
    title: "Pool paid the top-up",
    detail: "The rate settled at ₦95 against a floor of ₦98. The pool paid the merchant exactly 31 units, with no claim filed.",
    quotePda: "CTYbz6f4ujtdRpZJz9VRT91aVMKLL74omasxfvbDMKLz",
    tx: "3b8jVKfJjMwDbr3tbApoWPXhYA9vdzxS539rF2U9dwkEKucPDkujVsiUJHvrpNcXyWyYDBU5ixtM1NZBhYTVMY4T",
    rehearsal: true,
  },
  {
    id: "d2-usdc-dust",
    ts: 1796837100,
    kind: "quote_issued",
    title: "First quote on the USDC pool",
    detail: "A dust sized quote (₦10,000 at ₦1,365 per USDC) proved the quote path on the USDC pool before it was funded.",
    quotePda: "CAQmLeS5FgtEziMh4KekSjV3ViJgepWrrocYRNJczAtG",
    tx: "2JqxAXdPZLGVHa4ND97LEWuEtYqTGvhuoDnZHTo8DhxuZxWPoSZTHCnNvrG7osyZfcTuB5EFqMGpzjn64xdLXzZW",
    rehearsal: true,
  },
  {
    id: "d3-usdc-seed",
    ts: 1796837600,
    kind: "pool_seeded",
    title: "USDC pool funded",
    detail: "10 USDC of devnet funds moved into the USDC pool vault, ready to stand behind quotes.",
    tx: "2PDktH33yaipDxArTfh8H5ZzNG8KRm6HCMMqBbTnsw1MprySjxG6gLaMoCMHiAftsYRT9zvqb25V6hEvf4as3A9V",
    rehearsal: true,
  },
  {
    id: "d3-sol-pool-init",
    ts: 1796837700,
    kind: "pool_seeded",
    title: "SOL pool opened",
    detail: "A pool for wrapped SOL was initialised and its vault seeded, with the keeper set to watch it.",
    tx: "41t1dtb2onaNMuxdrt8XHvJet2JFYWtWR3N6N2Gq9ufbzgh91qG9eoSHSU4A8a6JyCAZNvT6LFHz7UBZDDdeptMh",
    rehearsal: true,
  },
  {
    id: "d3-q1-issue",
    ts: 1796837889,
    kind: "quote_issued",
    title: "Quote issued on the SOL pool",
    detail: "₦844,160 at ₦84,416 per SOL, tight 0.1% band, 4 minute window. Premium of 250 units moved into the pool.",
    quotePda: "9JwQ4Fk3WJY1SQdM57Z3KC4BieEVuKDZJ2svU6hqj8Qc",
    tx: "4zydViG7YoicHhrKVmZUqKdUehcX2JfZ2MJfe6NLHG73v59R8kzNhKBL3m1xNQftSbDyVntu6jEoPz427TJFgFc4",
    rehearsal: true,
  },
  {
    id: "d3-q1-payment",
    ts: 1796837920,
    kind: "payment",
    title: "Buyer paid the merchant in full",
    detail: "10,000 units moved directly from buyer to merchant at the quoted rate.",
    quotePda: "9JwQ4Fk3WJY1SQdM57Z3KC4BieEVuKDZJ2svU6hqj8Qc",
    tx: "2WVFjhYrBVQUE4uUJGGE5vbVihZPnekbyVPSujnSXrYchRuWfa7Ern9dkZwYTU6steMpWupBpuxynQzEYbhWfgDN",
    rehearsal: true,
  },
  {
    id: "d3-q1-settle",
    ts: 1796838149,
    kind: "keeper_snapshot",
    title: "Keeper settled the quote",
    detail: "CoinGecko read ₦84,459 and the onchain price read ₦84,314.59, 0.171% apart, inside the 1% rule. The rate used, ₦84,386.80, stayed above the floor, so the quote closed with no top-up owed.",
    quotePda: "9JwQ4Fk3WJY1SQdM57Z3KC4BieEVuKDZJ2svU6hqj8Qc",
    tx: "2mpgt1WjbX7mgs5AYeD5k9SwtJq84LWyrgn3kT9bnqAJCqrE3Zi8ZT4L4CZ4CVDRAjihijk2MQfzJFPBmt7iQzVA",
    rehearsal: true,
  },
  {
    id: "d3-q2-issue",
    ts: 1796838195,
    kind: "quote_issued",
    title: "Quote issued on the SOL pool",
    detail: "₦844,590 at ₦84,459 per SOL, tight 0.1% band, 3 minute window.",
    quotePda: "6rUnk1e55ZdeRZC4qcwgu9oRBzJGMHgT2YyjzYsh3Z2h",
    tx: "2wF9GC6MpLEbma6Eh8UokfQGkh4e9gh4dxhUX5P33Q8KFjWxYhsURmzpyZNKF2FaiGP4HARABKDdbdQdRs1mpAvd",
    rehearsal: true,
  },
  {
    id: "d3-q2-settle",
    ts: 1796838394,
    kind: "keeper_snapshot",
    title: "Keeper settled the quote",
    detail: "CoinGecko read ₦84,522 and the onchain price read ₦84,315.21, 0.245% apart, inside the 1% rule. The rate used, ₦84,418.60, stayed above the floor, so the quote closed with no top-up owed.",
    quotePda: "6rUnk1e55ZdeRZC4qcwgu9oRBzJGMHgT2YyjzYsh3Z2h",
    tx: "4WE9XSdLS7oAwD4qgXdy7MXsLJ5NLuy14FtPibjYoCsHb2AZh3aHLRDANGu2vQDUsBJXMaA3coMRzBeeE9fbkrJp",
    rehearsal: true,
  },
  {
    id: "d3-dust-expiry",
    ts: 1796840522,
    kind: "expiry",
    title: "Unpaid quote expired",
    detail: "The first USDC quote reached the end of its window with no payment registered. The keeper closed it and released its cover.",
    quotePda: "CAQmLeS5FgtEziMh4KekSjV3ViJgepWrrocYRNJczAtG",
    tx: "2oLykXsFgENF2y9f9dr9AMvyCAcvGnK8Kuh4rCF7iKBn9a86QJoBN2qtzNveYh2aDh3sit3v2VbnKnbyv3GEuXoH",
    rehearsal: true,
  },
];

export interface SettlementSnapshot {
  simplePriceNgn: number;
  onchainPriceNgn: number;
  divergencePct: number;
  rateUsedNgn: number;
  decision: string;
  snapshotHash: string;
  tx: string;
  sourceNote: string;
}

/** Keeper settlement snapshots from the Day 3 run, keyed by quote PDA. */
export const SETTLEMENT_SNAPSHOTS: Record<string, SettlementSnapshot> = {
  "9JwQ4Fk3WJY1SQdM57Z3KC4BieEVuKDZJ2svU6hqj8Qc": {
    simplePriceNgn: 84459,
    onchainPriceNgn: 84314.59,
    divergencePct: 0.171,
    rateUsedNgn: 84386.8,
    decision: "No breach. The rate held above the floor.",
    snapshotHash: "320717d5d5f01d977001a73cffed786fff89876f98fc959de5b49e2e9039b89b",
    tx: "2mpgt1WjbX7mgs5AYeD5k9SwtJq84LWyrgn3kT9bnqAJCqrE3Zi8ZT4L4CZ4CVDRAjihijk2MQfzJFPBmt7iQzVA",
    sourceNote: "CoinGecko /simple/price and the CoinGecko onchain price for the deepest SOL pool, read by the keeper at window close.",
  },
  "6rUnk1e55ZdeRZC4qcwgu9oRBzJGMHgT2YyjzYsh3Z2h": {
    simplePriceNgn: 84522,
    onchainPriceNgn: 84315.21,
    divergencePct: 0.245,
    rateUsedNgn: 84418.6,
    decision: "No breach. The rate held above the floor.",
    snapshotHash: "e6a750d257b386e974ac5b77e8cf5679ba4a29592ee56cfebaa0fe2276045daa",
    tx: "4WE9XSdLS7oAwD4qgXdy7MXsLJ5NLuy14FtPibjYoCsHb2AZh3aHLRDANGu2vQDUsBJXMaA3coMRzBeeE9fbkrJp",
    sourceNote: "CoinGecko /simple/price and the CoinGecko onchain price for the deepest SOL pool, read by the keeper at window close.",
  },
  "CTYbz6f4ujtdRpZJz9VRT91aVMKLL74omasxfvbDMKLz": {
    simplePriceNgn: 95,
    onchainPriceNgn: 95,
    divergencePct: 0,
    rateUsedNgn: 95,
    decision: "Breach. The rate settled below the floor and the pool paid the difference.",
    snapshotHash: "9023d147de09aee336277393b1d33f0f60aba0ae9229028b1e84e79e4f303807",
    tx: "3b8jVKfJjMwDbr3tbApoWPXhYA9vdzxS539rF2U9dwkEKucPDkujVsiUJHvrpNcXyWyYDBU5ixtM1NZBhYTVMY4T",
    sourceNote: "Day 2 rehearsal settlement: the settlement rate of ₦95 was supplied to the same auto_payout instruction the keeper calls, against a quote rate of ₦100 and a floor of ₦98.",
  },
};
