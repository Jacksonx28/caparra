// Pure maths shared by the UI, the API routes and the receipt recomputation.
// Mirrors the program's integer maths in programs/caparra exactly.

export interface PayoutResult {
  floorRateScaled: number;
  coveredRateScaled: number;
  payout: number; // scaled token units
  breached: boolean;
}

/**
 * The program's auto_payout maths:
 * floor = quote rate x (1 - band). At or above the floor the payout is 0.
 * Below it, the covered settlement rate is floored at 90% of the quote rate
 * (the 10% slip cap) and the payout is clamped to the quote's worst case
 * (10% of token_amount), the exact exposure the gate reserved.
 */
export function computePayout(
  tokenAmount: number,
  quoteRateScaled: number,
  bandBps: number,
  settlementRateScaled: number,
): PayoutResult {
  for (const value of [tokenAmount, quoteRateScaled, bandBps, settlementRateScaled]) {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError("Payout inputs must be non-negative safe integers");
  }
  if (quoteRateScaled === 0 || settlementRateScaled === 0 || bandBps > 10_000) throw new RangeError("Invalid payout rate or band");
  const denominator = BigInt(10_000);
  const quoteRate = BigInt(quoteRateScaled);
  const floorRateScaled = Number(quoteRate * BigInt(10_000 - bandBps) / denominator);
  if (settlementRateScaled >= floorRateScaled) {
    return { floorRateScaled, coveredRateScaled: settlementRateScaled, payout: 0, breached: false };
  }
  const capRateScaled = Number(quoteRate * BigInt(9_000) / denominator);
  const coveredRateScaled = Math.max(settlementRateScaled, capRateScaled);
  const shortfall = floorRateScaled - coveredRateScaled;
  let payout = Number(BigInt(tokenAmount) * BigInt(shortfall) / BigInt(coveredRateScaled));
  const worstCase = Math.floor(tokenAmount / 10);
  if (payout > worstCase) payout = worstCase;
  return { floorRateScaled, coveredRateScaled, payout, breached: true };
}

export function worstCase(tokenAmount: number): number {
  return Math.floor(tokenAmount / 10);
}

export function premiumAmount(tokenAmount: number, premiumBps: number): number {
  if (!Number.isSafeInteger(tokenAmount) || tokenAmount < 0 || !Number.isSafeInteger(premiumBps) || premiumBps < 0 || premiumBps > 10_000) {
    throw new RangeError("Invalid premium inputs");
  }
  return Number(BigInt(tokenAmount) * BigInt(premiumBps) / BigInt(10_000));
}

/**
 * Median worst 72-hour drop across a price series, as a fraction.
 * Used for the live 7-day volatility leg of the premium derivation.
 */
export function medianWorstDrop72h(prices: [number, number][]): number {
  if (prices.length < 4) return 0;
  const drops: number[] = [];
  const windowMs = 72 * 3600 * 1000;
  for (let i = 0; i < prices.length; i++) {
    const [t0, p0] = prices[i];
    let min = p0;
    for (let j = i + 1; j < prices.length && prices[j][0] <= t0 + windowMs; j++) {
      if (prices[j][1] < min) min = prices[j][1];
    }
    if (min < p0) drops.push((p0 - min) / p0);
  }
  if (!drops.length) return 0;
  drops.sort((a, b) => a - b);
  return drops[Math.floor(drops.length / 2)];
}

export interface PremiumDerivation {
  premiumBps: number;
  baseBps: number;
  liveVolPct: number; // median worst 72h drop on the 7-day chart, percent
  refVolPct: number; // 90-day reference from SWITCHING_VALUE.md, percent
  breachPct: number; // measured 90-day breach frequency at a 2% band
  avgShortfallPct: number; // measured average shortfall beyond the band
  expectedLossPct: number;
  marginPct: number;
  explanation: string[];
}

/**
 * Premium derivation. The base is set from measured expected loss over 90
 * days of CoinGecko history (SWITCHING_VALUE.md): SOL quotes breached a 2%
 * band in 44.4% of 72-hour windows with an average shortfall beyond the band
 * of 4.05%, an expected payout near 1.8% of the amount, priced at 2.5% with
 * margin. USDC breached 0% of windows, so it sits at the 25 bps floor.
 * The live leg scales the base by how the last 7 days of volatility compare
 * with the 90-day reference, clamped to the program's 25 to 500 bps bounds.
 */
export function derivePremium(
  symbol: "SOL" | "USDC",
  liveVolFraction: number,
): PremiumDerivation {
  const measured =
    symbol === "SOL"
      ? { baseBps: 250, refVolPct: 3.95, breachPct: 44.4, avgShortfallPct: 4.05, expectedLossPct: 1.8, marginPct: 0.7 }
      : { baseBps: 25, refVolPct: 0.12, breachPct: 0, avgShortfallPct: 0, expectedLossPct: 0, marginPct: 0.25 };
  const liveVolPct = liveVolFraction * 100;
  let premiumBps = measured.baseBps;
  if (measured.refVolPct > 0 && liveVolPct > 0) {
    premiumBps = Math.round(measured.baseBps * (liveVolPct / measured.refVolPct));
  }
  premiumBps = Math.min(500, Math.max(25, premiumBps));
  return {
    premiumBps,
    baseBps: measured.baseBps,
    liveVolPct,
    refVolPct: measured.refVolPct,
    breachPct: measured.breachPct,
    avgShortfallPct: measured.avgShortfallPct,
    expectedLossPct: measured.expectedLossPct,
    marginPct: measured.marginPct,
    explanation: [
      `Over 90 days of CoinGecko history, ${symbol}/NGN slipped past a 2% band inside 72 hours in ${measured.breachPct}% of windows.`,
      `When it slipped, the average shortfall past the band was ${measured.avgShortfallPct}%, so the pool expects to pay out about ${measured.expectedLossPct}% of a quote.`,
      `The last 7 days show a typical worst 72-hour drop of ${liveVolPct.toFixed(2)}%, against ${measured.refVolPct}% across the 90 days, which moves the premium from its ${measured.baseBps / 100}% base.`,
      `Premium is held inside the program's limits of 0.25% to 5%.`,
    ],
  };
}
