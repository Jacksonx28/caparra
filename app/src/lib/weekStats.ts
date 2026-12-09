// Statistics for a week of prices, shared by the recorded snapshot script's
// output shape and the live chart section. The headline figure is the
// biggest peak-to-trough fall (maximum drawdown): how far the rate fell from
// its highest point to the lowest point that came after it.

export interface WeekStats {
  fromT: number;
  toT: number;
  startRate: number;
  endRate: number;
  biggestFall: {
    pct: number;
    peakRate: number;
    peakT: number;
    troughRate: number;
    troughT: number;
  };
  /** With a 2% band under the peak rate, the floor and when the rate first crossed it. */
  bandFloor: number;
  firstCrossT: number | null;
}

export function computeWeekStats(prices: [number, number][]): WeekStats {
  let runPeak = prices[0][1];
  let runPeakT = prices[0][0];
  let best = {
    pct: 0,
    peakRate: prices[0][1],
    peakT: prices[0][0],
    troughRate: prices[0][1],
    troughT: prices[0][0],
  };
  for (const [t, r] of prices) {
    if (r > runPeak) {
      runPeak = r;
      runPeakT = t;
    }
    const dd = (runPeak - r) / runPeak;
    if (dd > best.pct) {
      best = { pct: dd, peakRate: runPeak, peakT: runPeakT, troughRate: r, troughT: t };
    }
  }
  const bandFloor = best.peakRate * 0.98;
  let firstCrossT: number | null = null;
  for (const [t, r] of prices) {
    if (t > best.peakT && r < bandFloor) {
      firstCrossT = t;
      break;
    }
  }
  return {
    fromT: prices[0][0],
    toT: prices[prices.length - 1][0],
    startRate: prices[0][1],
    endRate: prices[prices.length - 1][1],
    biggestFall: { ...best, pct: best.pct * 100 },
    bandFloor,
    firstCrossT,
  };
}

export function fmtDay(ms: number): string {
  return new Date(ms).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
