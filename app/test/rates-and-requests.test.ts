import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchRates, fetchChart } from "../src/lib/server/coingecko.ts";
import { guardDemoRequest, readObject, RequestError } from "../src/lib/server/request-guards.ts";

function rates() {
  const last_updated_at = Math.floor(Date.now() / 1000);
  return { solana: { ngn: 200000, last_updated_at }, "usd-coin": { ngn: 1500, last_updated_at } };
}

test("requires fresh prices for both assets and does not invent freshness", async (t) => {
  let body: unknown = rates();
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    assert.ok(init.signal instanceof AbortSignal);
    return Response.json(body);
  });
  assert.equal((await fetchRates()).sol.ngn, 200000);
  const stale = rates(); stale["usd-coin"].last_updated_at -= 601; body = stale;
  await assert.rejects(fetchRates(), /stale or invalid/);
  body = { solana: { ngn: 200000 }, "usd-coin": rates()["usd-coin"] };
  await assert.rejects(fetchRates(), /stale or invalid/);
  const invalid = rates(); invalid.solana.ngn = Infinity; body = invalid;
  await assert.rejects(fetchRates(), /stale or invalid/);
  const future = rates(); future.solana.last_updated_at += 61; body = future;
  await assert.rejects(fetchRates(), /stale or invalid/);
});

test("requires enough ordered recent history for premium pricing", async (t) => {
  let prices = Array.from({ length: 169 }, (_, i) => [Date.now() - (168 - i) * 3600_000, 100 + i]);
  t.mock.method(globalThis, "fetch", async () => Response.json({ prices }));
  assert.equal((await fetchChart("solana")).prices.length, 169);
  prices = prices.slice(-3);
  await assert.rejects(fetchChart("solana"), /incomplete or stale/);
  await assert.rejects(fetchChart("attacker/path"), /Unsupported/);
});

test("rejects malformed and oversized HTTP bodies before any signing", async () => {
  const request = (body: string) => new Request("https://caparra.vercel.app/api/issue-quote", {
    method: "POST", headers: { "Content-Type": "application/json" }, body,
  });
  assert.deepEqual(await readObject(request('{"mint":"SOL"}')), { mint: "SOL" });
  for (const body of ["null", "[]", "bad-json"]) await assert.rejects(readObject(request(body)), RequestError);
  await assert.rejects(readObject(request(JSON.stringify({ huge: "x".repeat(4096) }))), (error: unknown) => error instanceof RequestError && error.status === 413);
});

test("rejects cross-origin signing and caps public demo issuance", () => {
  const url = "https://caparra.vercel.app/api/issue-quote";
  assert.throws(() => guardDemoRequest(new Request(url, { headers: { origin: "https://attacker.example" } }), "issue"), /must come from/);
  const request = new Request(url, { headers: { origin: "https://caparra.vercel.app" } });
  for (let i = 0; i < 5; i++) guardDemoRequest(request, "issue");
  assert.throws(() => guardDemoRequest(request, "issue"), (error: unknown) => error instanceof RequestError && error.status === 429);
});
