import { test } from "node:test";
import assert from "node:assert/strict";
import { CoinGeckoRates } from "../src/rates.js";

const NOW = 1_800_000_000_000;
const MINT = "So11111111111111111111111111111111111111112";
const fresh = () => ({ solana: { ngn: 100, last_updated_at: NOW / 1000 },
  "usd-coin": { ngn: 1, last_updated_at: NOW / 1000 } });
const pool = (overrides: Record<string, unknown> = {}) => ({
  attributes: { base_token_price_usd: "100", reserve_in_usd: "1000000", address: "pool-proof", ...overrides },
  relationships: { base_token: { data: { id: `solana_${MINT}` } } },
});
function client(body: unknown, headers: Record<string, string> = {}) {
  const fetcher = (async () => new Response(JSON.stringify(body), {
    headers: { date: new Date(NOW).toUTCString(), ...headers },
  })) as typeof fetch;
  return new CoinGeckoRates(undefined, { fetcher, now: () => NOW });
}

test("simple price records fresh timestamps for asset and USD reference", async () => {
  const result = await client(fresh()).simplePriceNgn("solana");
  assert.equal(result.ngn, 100);
  assert.equal(result.assetUpdatedAt, NOW / 1000);
  assert.equal(result.usdReferenceUpdatedAt, NOW / 1000);
  assert.match(result.endpoint, /include_last_updated_at=true/);
});

test("simple price rejects missing, stale, future and nonnumeric timestamps", async () => {
  for (const timestamp of [undefined, NOW / 1000 - 301, NOW / 1000 + 31, "1800000000"]) {
    const data = fresh();
    data.solana.last_updated_at = timestamp as number;
    await assert.rejects(client(data).simplePriceNgn("solana"), /timestamp/);
  }
  const staleDollar = fresh();
  staleDollar["usd-coin"].last_updated_at -= 301;
  await assert.rejects(client(staleDollar).simplePriceNgn("solana"), /timestamp/);
});

test("simple price rejects malformed and nonpositive prices", async () => {
  for (const rate of [null, "Infinity", 0, -1]) {
    const data = fresh();
    data.solana.ngn = rate as number;
    await assert.rejects(client(data).simplePriceNgn("solana"), /usable NGN/);
  }
});

test("HTTP stale cache age or date is rejected", async () => {
  await assert.rejects(client(fresh(), { age: "301" }).simplePriceNgn("solana"), /cache age/);
  await assert.rejects(client(fresh(), { date: new Date(NOW - 301_000).toUTCString() }).simplePriceNgn("solana"), /date/);
  await assert.rejects(client(fresh(), { age: "NaN" }).simplePriceNgn("solana"), /cache age/);
});

test("onchain price chooses deepest valid exact-mint pool and retains raw response", async () => {
  const raw = { data: [pool({ reserve_in_usd: "100", base_token_price_usd: "99" }), pool()] };
  const result = await client(raw).onchainPriceNgn(MINT, 2);
  assert.equal(result.ngn, 200);
  assert.equal(result.reserveUsd, 1_000_000);
  assert.deepEqual(result.raw, raw);
});

test("onchain rejects suffix collisions and wrong network identity", async () => {
  for (const id of [`solana_fake${MINT}`, `ethereum_${MINT}`]) {
    const wrong = pool();
    wrong.relationships.base_token.data.id = id;
    await assert.rejects(client({ data: [wrong] }).onchainPriceNgn(MINT, 1), /no priced/);
  }
});

test("onchain rejects nonfinite reserves and prices, missing pools, and NGN overflow", async () => {
  for (const attributes of [
    { reserve_in_usd: "NaN" }, { reserve_in_usd: "Infinity" }, { reserve_in_usd: "0" },
    { base_token_price_usd: "Infinity" }, { address: "" },
  ]) await assert.rejects(client({ data: [pool(attributes)] }).onchainPriceNgn(MINT, 1), /no priced/);
  await assert.rejects(client({ data: {} }).onchainPriceNgn(MINT, 1), /pool array/);
  await assert.rejects(client({ data: [pool({ base_token_price_usd: "1e308" })] }).onchainPriceNgn(MINT, 100), /converted/);
  await assert.rejects(client({ data: [pool()] }).onchainPriceNgn(MINT, Infinity), /conversion/);
});

test("onchain fallback does not carry CoinGecko credentials to GeckoTerminal", async () => {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetcher = (async (url, options) => {
    calls.push({ url: String(url), headers: options?.headers as Record<string, string> });
    return calls.length === 1 ? new Response("rate limited", { status: 429 }) :
      new Response(JSON.stringify({ data: [pool()] }));
  }) as typeof fetch;
  const rates = new CoinGeckoRates("test-only-key", { fetcher, now: () => NOW });
  const result = await rates.onchainPriceNgn(MINT, 1);
  assert.match(result.endpoint, /api.geckoterminal.com/);
  assert.equal(calls[0].headers["x-cg-pro-api-key"], "test-only-key");
  assert.equal(calls[1].headers["x-cg-pro-api-key"], undefined);
});
