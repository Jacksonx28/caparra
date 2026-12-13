import { fmtNgn, fmtRate, fmtToken, rateFromScaled } from "./format";
import { computePayout } from "./maths";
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
      detail: `${fmtNgn(q.notionalNgn, q.displayScale)} at ${fmtToken(q.tokenAmount, meta.symbol, meta.tokenScale)} with a ${(q.bandBps / 100).toFixed(2)}% band. Premium of ${fmtToken(q.premiumAmount, meta.symbol, meta.tokenScale)} moved into the pool.`,
      quotePda: q.pubkey,
      rehearsal: false,
    });
    if (q.paymentRegistered) {
      events.push({
        id: `live-pay-${q.pubkey}`,
        ts: issuedTs + 60,
        kind: "payment",
        title: "Buyer paid the merchant in full",
        detail: `${fmtToken(q.tokenAmount, meta.symbol, meta.tokenScale)} paid directly to the merchant and registered against the quote.`,
        quotePda: q.pubkey,
        tx: q.paymentTx ?? undefined,
        rehearsal: false,
      });
    }
    if (q.state === "settled" || q.state === "closed") {
      // the same reading as the receipts: unpaid quotes expire, paid ones
      // settle, and only a settlement under the floor pays a top-up
      const rated = q.settlementRateScaled > 0;
      const payout = rated
        ? computePayout(q.tokenAmount, q.quoteRateScaled, q.bandBps, q.settlementRateScaled).payout
        : 0;
      const rate = fmtRate(rateFromScaled(q.settlementRateScaled));
      const base = { id: `live-settle-${q.pubkey}`, ts: q.windowEnd, quotePda: q.pubkey, rehearsal: false };
      if (!q.paymentRegistered) {
        events.push({
          ...base,
          kind: "expiry",
          title: "Unpaid quote expired",
          detail: "The quote reached the end of its window with no payment registered. The keeper closed it and released its cover.",
        });
      } else if (payout > 0) {
        events.push({
          ...base,
          kind: "payout",
          title: "Pool paid the top-up",
          detail: `The rate settled at ${rate}, under the floor, and the pool sent the merchant ${fmtToken(payout, meta.symbol, meta.tokenScale)} automatically.`,
        });
      } else {
        events.push({
          ...base,
          kind: "settlement",
          title: "Keeper settled the quote",
          detail: rated
            ? `The window closed with the rate at ${rate}, inside the band, so no top-up was owed.`
            : "The window closed and the keeper settled the quote with no top-up owed.",
        });
      }
    }
  }
  return events.sort((a, b) => b.ts - a.ts);
}
