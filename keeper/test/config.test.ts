import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig, loadTokenRegistry, TOKEN_REGISTRY } from "../src/config.js";

test("keeper scheduling configuration rejects NaN, fractional and negative limits", () => {
  for (const name of ["KEEPER_POLL_MS", "KEEPER_GRACE_SECONDS", "KEEPER_MAX_PASSES"]) {
    for (const value of ["NaN", "Infinity", "-1", "0.5", ""]) {
      assert.throws(() => loadConfig({ KEEPER_KEYPAIR_PATH: "unused", [name]: value }), new RegExp(name));
    }
  }
  assert.throws(() => loadConfig({ KEEPER_KEYPAIR_PATH: "unused", KEEPER_POLL_MS: "0" }));
});

test("invalid registry entries fail before any rates or transactions are attempted", () => {
  for (const raw of ["null", "[]", '{"not-a-mint":{}}']) {
    assert.throws(() => loadTokenRegistry({ KEEPER_TOKEN_REGISTRY_JSON: raw }));
  }
  assert.deepEqual(loadTokenRegistry({}), TOKEN_REGISTRY);
});

test("optional demo merchant is an explicit validated public key", () => {
  const base = { KEEPER_KEYPAIR_PATH: "unused" };
  assert.equal(loadConfig(base).demoMerchant, undefined);
  const merchant = "So11111111111111111111111111111111111111112";
  assert.equal(loadConfig({ ...base, CAPARRA_DEMO_MERCHANT: merchant }).demoMerchant?.toBase58(), merchant);
  assert.throws(() => loadConfig({ ...base, CAPARRA_DEMO_MERCHANT: "invalid" }));
});
