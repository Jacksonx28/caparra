import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair, Transaction } from "@solana/web3.js";
import { NATIVE_MINT } from "@solana/spl-token";
import { runPass, type PassContext } from "../src/keeper.js";
import { CoinGeckoRates } from "../src/rates.js";
import { SnapshotStore } from "../src/snapshots.js";
import { loadConfig, TOKEN_REGISTRY } from "../src/config.js";
import { snapshotHash } from "../src/logic.js";

function fixture(t: { after(fn: () => void): void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "caparra-keeper-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "snapshots.jsonl");
  const keeperKeypair = Keypair.generate();
  const pool = Keypair.generate().publicKey;
  const quoteKey = Keypair.generate().publicKey;
  const quote = {
    state: { paid: {} }, windowEnd: Math.floor(Date.now() / 1000) - 86_500,
    quoteId: 1, merchant: Keypair.generate().publicKey, pool, mint: NATIVE_MINT,
    quoteRateScaled: 100_000_000, tokenAmount: 1000, bandBps: 200,
  };
  let onchainUsd = 95;
  let unavailable = false;
  let sent = 0;
  const records = () => fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
  const fetcher = (async (url) => {
    if (unavailable) return new Response("down", { status: 503 });
    const raw = String(url).includes("simple/price") ? {
      solana: { ngn: 95, last_updated_at: Math.floor(Date.now() / 1000) },
      "usd-coin": { ngn: 1, last_updated_at: Math.floor(Date.now() / 1000) },
    } : { data: [{ attributes: { base_token_price_usd: String(onchainUsd), reserve_in_usd: "1000000", address: "test-pool" },
      relationships: { base_token: { data: { id: `solana_${NATIVE_MINT}` } } } }] };
    return new Response(JSON.stringify(raw));
  }) as typeof fetch;
  const context: PassContext = {
    program: {
      provider: { connection: {} },
      account: {
        pool: { all: async () => [{ publicKey: pool, account: { keeper: keeperKeypair.publicKey, vault: Keypair.generate().publicKey } }] },
        quoteRecord: { all: async () => [{ publicKey: quoteKey, account: quote }] },
      },
      methods: { autoPayout: () => ({ accounts: () => ({ transaction: async () => new Transaction() }) }) },
    },
    keeperKeypair, snapshots: new SnapshotStore(file), rates: new CoinGeckoRates(undefined, { fetcher }),
    registry: TOKEN_REGISTRY, cfg: loadConfig({ KEEPER_KEYPAIR_PATH: "unused-test-keypair" }), held: new Map(), pass: 1,
    sendTransaction: async () => {
      const intent = records().at(-1);
      assert.equal(intent.event, "settlement_intent", "evidence must precede transmission");
      assert.equal(snapshotHash(intent.evidence).hex, intent.snapshotHash);
      assert.ok(intent.evidence.onchainPrice.raw);
      sent++;
      return "test-settlement-signature";
    },
  };
  return { context, quote, quoteKey, records, sent: () => sent,
    setOnchain: (price: number) => { onchainUsd = price; },
    setUnavailable: () => { unavailable = true; } };
}

test("settlement persists verifiable full evidence before sending", async (t) => {
  const f = fixture(t);
  await runPass(f.context);
  assert.equal(f.sent(), 1);
  const final = f.records().at(-1);
  assert.equal(final.event, "settlement");
  assert.equal(final.expectedPayoutRaw, "31");
  assert.equal(snapshotHash(final.evidence).hex, final.snapshotHash);
});

test("divergence past grace keeps cover held and recovered sources can settle", async (t) => {
  const f = fixture(t);
  f.setOnchain(110);
  await runPass(f.context);
  assert.equal(f.sent(), 0);
  assert.equal(f.records().filter((r) => r.event === "grace_elapsed_held").length, 1);
  assert.equal(f.records().some((r) => r.event === "grace_expired_unpaid"), false);
  f.setOnchain(95);
  f.context.pass++;
  await runPass(f.context);
  assert.equal(f.sent(), 1);
  assert.equal(f.context.held.has(f.quoteKey.toBase58()), false);
});

test("missing rate evidence never submits a settlement", async (t) => {
  const f = fixture(t);
  f.setUnavailable();
  await runPass(f.context);
  assert.equal(f.sent(), 0);
  assert.equal(f.records().at(-1).event, "rates_unavailable");
});

test("closed quote is not paid again after a keeper restart", async (t) => {
  const f = fixture(t);
  f.quote.state = { settled: {} } as unknown as typeof f.quote.state;
  await runPass(f.context);
  assert.equal(f.sent(), 0);
  assert.equal(f.records().length, 0);
});

test("failed evidence persistence prevents transaction submission", async (t) => {
  const f = fixture(t);
  f.context.snapshots.append = () => { throw new Error("disk unavailable"); };
  await assert.rejects(runPass(f.context), /disk unavailable/);
  assert.equal(f.sent(), 0);
});
