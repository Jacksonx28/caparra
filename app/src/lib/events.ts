import { fmtNgn, fmtToken, rateFromScaled } from "./format";
import { tokenMeta } from "./constants";
import { SEED_EVENTS, type LedgerEvent } from "./seed";
import type { ChainJson } from "./types";

/**
 * The guarantee ledger: seeded rehearsal events from the 9 Dec devnet runs,
 * merged with events derived live from QuoteRecord state. Anything created
 * through this site after the rehearsal runs appears here from the chain
 * itself, with no hand entry.
 */
export function buildEvents(chain: ChainJson | null): LedgerEvent[] {
  const events: LedgerEvent[] = [...SEED_EVENTS];
  if (!chain) return events.sort((a, b) => b.ts - a.ts);
  const seededQuotes = new Set(
    SEED_EVENTS.map((e) => e.quotePda).filter(Boolean) as string[],
  );
  for (const q of chain.quotes) {
    if (seededQuotes.has(q.pubkey)) continue;
    const meta = tokenMeta(q.mint);
    const issuedTs = Number(q.quoteId) > 1_000_000_000 ? Number(q.quoteId) : q.windowEnd - 3600;
    events.push({
      id: `live-issue-${q.pubkey}`,
      ts: issuedTs,
      kind: "quote_issued",
      title: "Quote issued",
      detail: `${fmtNgn(q.notionalNgn, q.displayScale)} at ${fmtToken(q.tokenAmount, meta.symbol, q.displayScale)} with a ${(q.bandBps / 100).toFixed(2)}% band. Premium of ${fmtToken(q.premiumAmount, meta.symbol, q.displayScale)} moved into the pool.`,
      quotePda: q.pubkey,
      rehearsal: false,
    });
    if (q.paymentRegistered) {
      events.push({
        id: `live-pay-${q.pubkey}`,
        ts: issuedTs + 60,
        kind: "payment",
        title: "Buyer paid the merchant in full",
        detail: `${fmtToken(q.tokenAmount, meta.symbol, q.displayScale)} paid directly to the merchant and registered against the quote.`,
        quotePda: q.pubkey,
        tx: q.paymentTx ?? undefined,
        rehearsal: false,
      });
    }
    if (q.state === "settled" || q.state === "closed") {
      const settleRate = rateFromScaled(q.settlementRateScaled);
      events.push({
        id: `live-settle-${q.pubkey}`,
        ts: q.windowEnd,
        kind: q.state === "settled" ? "payout" : "settlement",
        title: q.state === "settled" ? "Pool paid the top-up" : "Keeper settled the quote",
        detail:
          q.state === "settled"
            ? `The rate settled at ₦${settleRate.toLocaleString("en-NG")} and the pool topped the merchant up automatically.`
            : `The window closed with the rate at ₦${settleRate.toLocaleString("en-NG")}; no top-up was owed.`,
        quotePda: q.pubkey,
        rehearsal: false,
      });
    }
  }
  return events.sort((a, b) => b.ts - a.ts);
}
