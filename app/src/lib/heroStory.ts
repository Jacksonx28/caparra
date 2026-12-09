// The hero's worked example: one real quote, played out on the real
// SOL/NGN week recorded from CoinGecko (lib/rateWeek.json). A ₦50,000 sale
// is quoted at the hour below, with the standard 2% band and 72 hour cover
// window, and settled with the program's own payout maths (lib/maths.ts).
// Every figure the hero shows comes from here, so the film, the step cards
// and the still poster always agree.

import snapshot from "./rateWeek.json";
import { computePayout, premiumAmount } from "./maths";
import { UNIT } from "./constants";

export const STORY_PRICE_NGN = 50_000;
export const STORY_BAND_BPS = 200;
export const STORY_WINDOW_H = 72;
export const STORY_PREMIUM_BPS = 250; // the SOL base premium (maths.ts)
const QUOTE_T = Date.UTC(2026, 11, 4, 10); // Fri 4 Dec 2026, 10:00 UTC

const prices = snapshot.prices as [number, number][];

export interface HeroStory {
  /** hourly [ms, NGN per SOL] for the whole recorded week */
  prices: [number, number][];
  quoteIndex: number;
  settleIndex: number;
  quoteT: number;
  settleT: number;
  quoteRate: number;
  floorRate: number;
  settleRate: number;
  slipPct: number;
  sol: number; // what the buyer pays
  premiumSol: number;
  payoutSol: number;
  /** NGN value the merchant holds after the top-up, at the settlement rate */
  heldNgn: number;
  /** NGN value without Caparra, at the settlement rate */
  unprotectedNgn: number;
  source: string;
}

function build(): HeroStory {
  let quoteIndex = prices.findIndex(([t]) => t >= QUOTE_T);
  if (quoteIndex < 0 || quoteIndex + STORY_WINDOW_H >= prices.length) quoteIndex = 0;
  const settleIndex = Math.min(prices.length - 1, quoteIndex + STORY_WINDOW_H);
  const quoteRate = prices[quoteIndex][1];
  const settleRate = prices[settleIndex][1];
  const quoteScaled = Math.round(quoteRate * UNIT);
  const settleScaled = Math.round(settleRate * UNIT);
  const tokenAmount = Math.floor((STORY_PRICE_NGN * UNIT * UNIT) / quoteScaled);
  const maths = computePayout(tokenAmount, quoteScaled, STORY_BAND_BPS, settleScaled);
  const sol = tokenAmount / UNIT;
  const payoutSol = maths.payout / UNIT;
  return {
    prices,
    quoteIndex,
    settleIndex,
    quoteT: prices[quoteIndex][0],
    settleT: prices[settleIndex][0],
    quoteRate,
    floorRate: maths.floorRateScaled / UNIT,
    settleRate,
    slipPct: ((quoteRate - settleRate) / quoteRate) * 100,
    sol,
    premiumSol: premiumAmount(tokenAmount, STORY_PREMIUM_BPS) / UNIT,
    payoutSol,
    heldNgn: (sol + payoutSol) * settleRate,
    unprotectedNgn: sol * settleRate,
    source: snapshot.source,
  };
}

export const HERO_STORY = build();

const ngn0 = new Intl.NumberFormat("en-NG", { maximumFractionDigits: 0 });
export const naira = (v: number) => `₦${ngn0.format(Math.round(v))}`;
export const solAmt = (v: number, dp = 4) => `${v.toFixed(dp)} SOL`;
export const dayTime = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  }) + " WAT";
export const dayShort = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Africa/Lagos",
  });
