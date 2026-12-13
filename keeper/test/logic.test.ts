import { test } from "node:test";
import assert from "node:assert/strict";
import {
  divergencePct,
  evaluateSettlement,
  floorRateScaled,
  fromScaledRate,
  isDiverged,
  midpoint,
  payoutAmount,
  U64_MAX,
  snapshotHash,
  toScaledRate,
} from "../src/logic.js";

// ---- Divergence rule -------------------------------------------------------

test("divergence: agreeing sources are not diverged", () => {
  // 100.00 vs 100.40: 0.4 apart on a 100.2 midpoint = ~0.399 percent.
  assert.equal(isDiverged(100.0, 100.4), false);
  assert.ok(Math.abs(divergencePct(100.0, 100.4) - 0.3992015968) < 1e-6);
});

test("divergence: clearly apart sources are diverged", () => {
  // 100 vs 103: 3 apart on a 101.5 midpoint = ~2.96 percent.
  assert.equal(isDiverged(100, 103), true);
  // Symmetric: source order must not matter.
  assert.equal(isDiverged(103, 100), true);
  assert.equal(divergencePct(100, 103), divergencePct(103, 100));
});

test("divergence: exactly 1 percent is NOT diverged (rule is strictly more than)", () => {
  // 99.5 and 100.5 are exact in binary floating point; midpoint 100,
  // difference exactly 1, so divergence is exactly 1.0 percent.
  assert.equal(divergencePct(99.5, 100.5), 1);
  assert.equal(isDiverged(99.5, 100.5), false);
  // A hair past the boundary flips the decision.
  assert.equal(isDiverged(99.49, 100.51), true);
  // Identical rates never diverge.
  assert.equal(divergencePct(84_641, 84_641), 0);
  assert.equal(isDiverged(84_641, 84_641), false);
});

test("divergence: custom threshold is honoured", () => {
  assert.equal(isDiverged(100, 101.5, 2), false);
  assert.equal(isDiverged(100, 101.5, 1), true);
});

// ---- Settlement decision ----------------------------------------------------

const QUOTE_RATE = 100_000_000n; // 100 NGN per token, scaled
const BAND_200 = 200; // 2 percent band -> floor is exactly 98 NGN

test("settlement: floor maths matches the program", () => {
  assert.equal(floorRateScaled(QUOTE_RATE, BAND_200), 98_000_000n);
  assert.equal(floorRateScaled(QUOTE_RATE, 0), QUOTE_RATE);
  // Tight band, 10 bps on the Day 2 fixture rate: 100 x (1 - 0.001) = 99.9
  assert.equal(floorRateScaled(QUOTE_RATE, 10), 99_900_000n);
});

test("settlement: breach below the floor", () => {
  const r = evaluateSettlement(QUOTE_RATE, BAND_200, 95_000_000n);
  assert.equal(r.decision, "breach");
  assert.equal(r.breached, true);
  assert.equal(r.floorRateScaled, 98_000_000n);
});

test("settlement: no breach above the floor", () => {
  const r = evaluateSettlement(QUOTE_RATE, BAND_200, 99_000_000n);
  assert.equal(r.decision, "no_breach");
  assert.equal(r.breached, false);
});

test("settlement: exactly at the floor pays nothing and closes", () => {
  const r = evaluateSettlement(QUOTE_RATE, BAND_200, 98_000_000n);
  assert.equal(r.decision, "at_floor");
  assert.equal(r.breached, false);
});

// ---- Rate scaling -----------------------------------------------------------

test("scaling: whole and fractional rates scale by 1e6", () => {
  assert.equal(toScaledRate(95), 95_000_000n);
  assert.equal(toScaledRate(100), 100_000_000n);
  assert.equal(toScaledRate(84_641.5), 84_641_500_000n);
  assert.equal(toScaledRate(1_365.25), 1_365_250_000n);
});

test("scaling: rounds to the nearest scaled unit and round-trips", () => {
  assert.throws(() => toScaledRate(0.0000004)); // a zero onchain rate is invalid
  assert.equal(toScaledRate(0.0000006), 1n);
  assert.equal(fromScaledRate(toScaledRate(84_641.5)), 84_641.5);
  assert.equal(fromScaledRate(95_000_000n), 95);
});

test("scaling: non-positive or non-finite rates are rejected", () => {
  assert.throws(() => toScaledRate(0));
  assert.throws(() => toScaledRate(-5));
  assert.throws(() => toScaledRate(Number.NaN));
  assert.throws(() => toScaledRate(Number.POSITIVE_INFINITY));
});

// ---- Midpoint and snapshot hash ---------------------------------------------

test("midpoint of two agreeing sources", () => {
  assert.equal(midpoint(100, 102), 101);
  assert.equal(midpoint(99.5, 100.5), 100);
});

test("snapshot hash is deterministic regardless of key order", () => {
  const a = snapshotHash({ quote: "Q", rates: { simple: 100, onchain: 101 } });
  const b = snapshotHash({ rates: { onchain: 101, simple: 100 }, quote: "Q" });
  assert.equal(a.hex, b.hex);
  assert.equal(a.bytes.length, 32);
  const c = snapshotHash({ quote: "Q", rates: { simple: 100, onchain: 102 } });
  assert.notEqual(a.hex, c.hex);
});


test("scaling rejects unsafe integer conversion and overflow", () => {
  assert.throws(() => toScaledRate(Number.MAX_SAFE_INTEGER));
  assert.throws(() => toScaledRate(Number.MAX_VALUE));
});

test("nonfinite source rates and invalid thresholds fail closed", () => {
  for (const value of [Infinity, -Infinity, NaN, 0, -1]) {
    assert.throws(() => midpoint(value, 100));
    assert.throws(() => divergencePct(value, 100));
  }
  assert.throws(() => isDiverged(100, 100, NaN));
  assert.throws(() => isDiverged(100, 100, -1));
});

test("published payout matches integer floor, rate cap and token cap", () => {
  assert.equal(payoutAmount(1000n, QUOTE_RATE, 200, 95_000_000n), 31n);
  assert.equal(payoutAmount(1000n, QUOTE_RATE, 200, 1_000_000n), 88n);
  assert.equal(payoutAmount(1000n, QUOTE_RATE, 10, 1_000_000n), 100n);
  assert.equal(payoutAmount(1000n, QUOTE_RATE, 200, 98_000_000n), 0n);
  assert.equal(payoutAmount(1000n, QUOTE_RATE, 200, 105_000_000n), 0n);
  assert.equal(payoutAmount(U64_MAX, QUOTE_RATE, 10, 1n), U64_MAX / 10n);
});

test("settlement rejects invalid onchain integer inputs", () => {
  assert.throws(() => evaluateSettlement(0n, 200, 1n));
  assert.throws(() => evaluateSettlement(QUOTE_RATE, 200, 0n));
  assert.throws(() => payoutAmount(U64_MAX + 1n, QUOTE_RATE, 200, 1n));
});
