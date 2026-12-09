// Records a real 7 day SOL/NGN week from CoinGecko into src/lib/rateWeek.json.
// The hero's data section uses this recorded week as its fallback when the
// live API is unreachable, and the file states its own dates so the label on
// the page is honest. Run: node scripts/record-rate-week.mjs
import fs from "node:fs";

const KEY = process.env.COINGECKO_API_KEY;
const HOST = KEY ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";

const res = await fetch(`${HOST}/coins/solana/market_chart?vs_currency=ngn&days=7`, {
  headers: KEY ? { "x-cg-pro-api-key": KEY } : {},
});
if (!res.ok) throw new Error(`CoinGecko chart failed with ${res.status}`);
const data = await res.json();
const prices = data.prices.map(([t, r]) => [t, Math.round(r * 100) / 100]);

// Biggest peak-to-trough fall (maximum drawdown) inside the week.
let runPeak = prices[0][1];
let runPeakT = prices[0][0];
let best = { pct: 0, peakRate: prices[0][1], peakT: prices[0][0], troughRate: prices[0][1], troughT: prices[0][0] };
for (const [t, r] of prices) {
  if (r > runPeak) {
    runPeak = r;
    runPeakT = t;
  }
  const dd = (runPeak - r) / runPeak;
  if (dd > best.pct) best = { pct: dd, peakRate: runPeak, peakT: runPeakT, troughRate: r, troughT: t };
}

const out = {
  asset: "solana",
  vs: "ngn",
  recordedAt: new Date().toISOString(),
  source: KEY ? "CoinGecko Pro API" : "CoinGecko public API",
  fromT: prices[0][0],
  toT: prices[prices.length - 1][0],
  biggestFall: {
    pct: Math.round(best.pct * 10000) / 100,
    peakRate: best.peakRate,
    peakT: best.peakT,
    troughRate: best.troughRate,
    troughT: best.troughT,
  },
  prices,
};
const dest = new URL("../src/lib/rateWeek.json", import.meta.url);
fs.writeFileSync(dest, JSON.stringify(out, null, 1));
console.log(
  `recorded ${prices.length} points, biggest fall ${out.biggestFall.pct}% ` +
    `from ${new Date(best.peakT).toISOString()} to ${new Date(best.troughT).toISOString()}`,
);
