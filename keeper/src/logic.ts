/**
 * Pure keeper logic: no I/O, no Solana, no network. Everything here is
 * unit-tested (test/logic.test.ts) and mirrors the onchain maths in
 * programs/caparra so the keeper's published decision can be re-derived
 * from the same numbers the program used.
 */
import { createHash } from "node:crypto";

/** Rates onchain are NGN per token x 1,000,000 (RATE_SCALE in the program). */
export const RATE_SCALE = 1_000_000;

/** Basis-point denominator used by the program. */
export const BPS_DENOMINATOR = 10_000;
export const U64_MAX = (1n << 64n) - 1n;

/** Default divergence threshold from KEEPER.md: sources more than 1 percent
 *  apart means the keeper does not pay on that pass. */
export const DEFAULT_DIVERGENCE_THRESHOLD_PCT = 1;

/**
 * Convert a floating NGN-per-token rate to the program's scaled-integer
 * format (rate x 1,000,000, rounded to the nearest integer).
 */
export function toScaledRate(rateNgn: number): bigint {
  if (!Number.isFinite(rateNgn) || rateNgn <= 0) {
    throw new Error(`invalid rate: ${rateNgn}`);
  }
  const scaled = Math.round(rateNgn * RATE_SCALE);
  if (!Number.isSafeInteger(scaled) || scaled <= 0) {
    throw new Error("rate is outside the positive, exactly representable scaled range");
  }
  return BigInt(scaled);
}

/** Inverse of toScaledRate, for display and comparison only. */
export function fromScaledRate(scaled: bigint): number {
  return Number(scaled) / RATE_SCALE;
}

/** With two sources, the rate used is the midpoint (KEEPER.md). */
export function midpoint(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) {
    throw new Error("midpoint needs two finite positive rates");
  }
  return a / 2 + b / 2;
}

/**
 * How far apart two source rates are, as a percentage of their midpoint.
 * Using the midpoint keeps the measure symmetric: swapping the sources
 * cannot change the result.
 */
export function divergencePct(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b) || !(a > 0) || !(b > 0)) {
    throw new Error(`divergence needs two positive rates, got ${a} and ${b}`);
  }
  return (Math.abs(a - b) / midpoint(a, b)) * 100;
}

/**
 * The divergence rule: strictly more than the threshold means diverged.
 * Sources exactly at the threshold still agree (the rule in KEEPER.md is
 * "differ by more than 1 percent").
 */
export function isDiverged(
  a: number,
  b: number,
  thresholdPct: number = DEFAULT_DIVERGENCE_THRESHOLD_PCT,
): boolean {
  if (!Number.isFinite(thresholdPct) || thresholdPct < 0) {
    throw new Error("invalid divergence threshold");
  }
  return divergencePct(a, b) > thresholdPct;
}

/**
 * floor_rate = quote_rate x (1 - band), computed with the program's exact
 * integer maths (u128 multiply, integer divide) so keeper and program agree
 * bit for bit.
 */
export function floorRateScaled(quoteRateScaled: bigint, bandBps: number): bigint {
  requirePositiveU64(quoteRateScaled, "quote rate");
  if (!Number.isInteger(bandBps) || bandBps < 0 || bandBps > BPS_DENOMINATOR) {
    throw new Error(`invalid band_bps: ${bandBps}`);
  }
  return (quoteRateScaled * BigInt(BPS_DENOMINATOR - bandBps)) / BigInt(BPS_DENOMINATOR);
}

export type SettlementDecision = "breach" | "no_breach" | "at_floor";

export interface SettlementEvaluation {
  decision: SettlementDecision;
  floorRateScaled: bigint;
  /** True when the program will move money (settlement strictly below floor). */
  breached: boolean;
}

/**
 * The settlement decision the program will make for a given settlement rate:
 * below the floor is a breach (payout), exactly at the floor pays zero and
 * closes, above the floor pays zero and closes.
 */
export function evaluateSettlement(
  quoteRateScaled: bigint,
  bandBps: number,
  settlementRateScaled: bigint,
): SettlementEvaluation {
  requirePositiveU64(settlementRateScaled, "settlement rate");
  const floor = floorRateScaled(quoteRateScaled, bandBps);
  if (settlementRateScaled < floor) {
    return { decision: "breach", floorRateScaled: floor, breached: true };
  }
  if (settlementRateScaled === floor) {
    return { decision: "at_floor", floorRateScaled: floor, breached: false };
  }
  return { decision: "no_breach", floorRateScaled: floor, breached: false };
}

function requirePositiveU64(value: bigint, label: string): void {
  if (value <= 0n || value > U64_MAX) throw new Error(`invalid ${label}`);
}

/** Reproduce both onchain caps and integer rounding, in raw token units. */
export function payoutAmount(
  tokenAmount: bigint,
  quoteRateScaled: bigint,
  bandBps: number,
  settlementRateScaled: bigint,
): bigint {
  requirePositiveU64(tokenAmount, "token amount");
  const evaluation = evaluateSettlement(quoteRateScaled, bandBps, settlementRateScaled);
  if (!evaluation.breached) return 0n;
  const capRate = (quoteRateScaled * 9_000n) / 10_000n;
  const coveredRate = settlementRateScaled > capRate ? settlementRateScaled : capRate;
  const shortfall = evaluation.floorRateScaled > coveredRate
    ? evaluation.floorRateScaled - coveredRate
    : 0n;
  const raw = (tokenAmount * shortfall) / coveredRate;
  const reserved = (tokenAmount * 1_000n) / 10_000n;
  return raw < reserved ? raw : reserved;
}

/** Deterministic JSON: object keys sorted at every depth, so the same
 *  snapshot payload always hashes identically. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

/** SHA-256 of a snapshot payload; this is the hash handed to auto_payout. */
export function snapshotHash(payload: unknown): { hex: string; bytes: Uint8Array } {
  const digest = createHash("sha256").update(canonicalJson(payload), "utf8").digest();
  return { hex: digest.toString("hex"), bytes: new Uint8Array(digest) };
}
