import { test } from "node:test";
import assert from "node:assert/strict";
import { computePayout, premiumAmount } from "../src/lib/maths.ts";
import { tokenDecimalAmount } from "../src/lib/token-units.ts";

test("matches the Rust rehearsal payout, floor boundary and both caps", () => {
  assert.equal(computePayout(1000, 100_000_000, 200, 95_000_000).payout, 31);
  assert.equal(computePayout(1000, 100_000_000, 200, 98_000_000).payout, 0);
  assert.equal(computePayout(1000, 100_000_000, 200, 20_000_000).payout, 88);
  assert.equal(computePayout(1000, 100_000_000, 10, 20_000_000).payout, 100);
});

test("avoids the previous floating point one-unit overpayment", () => {
  assert.equal(computePayout(9_007_199_254_000_019, 100_000_001, 200, 95_000_000).payout, 284_437_871_178_947);
});

test("rounds dust down and never pays more than reserved exposure", () => {
  assert.equal(computePayout(9, 100_000_000, 10, 1).payout, 0);
  assert.equal(premiumAmount(1001, 250), 25);
  assert.equal(premiumAmount(Number.MAX_SAFE_INTEGER, 10_000), Number.MAX_SAFE_INTEGER);
});

test("rejects corrupt rates, fractions, and unsafe quantities", () => {
  for (const bad of [NaN, Infinity, -1, 0, 1.1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => computePayout(1000, bad, 200, 95));
  }
  assert.throws(() => computePayout(1000, 100, 200, 0));
  assert.throws(() => premiumAmount(1.5, 250));
});

test("wallet URLs spell raw SOL and USDC quantities exactly", () => {
  assert.equal(tokenDecimalAmount(1_000_000_000, 9), "1");
  assert.equal(tokenDecimalAmount(1_000_000, 6), "1");
  assert.equal(tokenDecimalAmount(1, 9), "0.000000001");
  assert.equal(tokenDecimalAmount(123456789, 9), "0.123456789");
  assert.equal(tokenDecimalAmount(0, 6), "0");
  assert.throws(() => tokenDecimalAmount(Number.MAX_SAFE_INTEGER + 1, 9));
});
