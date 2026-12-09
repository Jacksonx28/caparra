"use client";

import Link from "next/link";
import { explorerAddress, explorerTx, shortAddr, tokenMeta } from "@/lib/constants";
import {
  fmtCountdown,
  fmtDateTime,
  fmtNgn,
  fmtRate,
  fmtRaw,
  fmtToken,
  rateFromScaled,
} from "@/lib/format";
import { useChain } from "@/lib/hooks";
import { computePayout } from "@/lib/maths";
import { SETTLEMENT_SNAPSHOTS } from "@/lib/seed";
import type { QuoteJson } from "@/lib/types";
import { cn } from "@/lib/utils";

export function StateChip({ quote }: { quote: QuoteJson }) {
  const label = quote.paymentRegistered && quote.state === "open"
    ? "paid"
    : quote.state;
  const styles: Record<string, string> = {
    open: "bg-sky-50 text-sky-700",
    paid: "bg-violet-50 text-violet-700",
    settled: "bg-emerald-50 text-emerald-700",
    closed: "bg-neutral-100 text-neutral-600",
    held: "bg-amber-50 text-amber-700",
  };
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium capitalize", styles[label] ?? styles.closed)}>
      {label}
    </span>
  );
}

export function ReceiptsList() {
  const { data, error } = useChain();
  if (!data) {
    return (
      <div className="space-y-3" aria-label="Loading receipts">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-2xl bg-neutral-100" />
        ))}
        {error && <p className="text-sm text-red-600">Receipts are not loading right now.</p>}
      </div>
    );
  }
  if (data.quotes.length === 0) {
    return (
      <div className="rounded-2xl border border-neutral-200 bg-white p-6 text-center">
        <p className="text-neutral-700">No quotes onchain yet.</p>
        <Link href="/" className="mt-2 inline-block text-emerald-700 underline-offset-2 hover:underline">
          Create the first payment link
        </Link>
      </div>
    );
  }
  return (
    <ul className="space-y-3">
      {data.quotes.map((q) => {
        const meta = tokenMeta(q.mint);
        const settled = q.state === "settled" || q.state === "closed";
        const payout = settled && q.settlementRateScaled > 0
          ? computePayout(q.tokenAmount, q.quoteRateScaled, q.bandBps, q.settlementRateScaled).payout
          : 0;
        return (
          <li key={q.pubkey}>
            <Link
              href={`/receipts/${q.pubkey}`}
              className="block rounded-2xl border border-neutral-200 bg-white p-4 transition hover:border-emerald-600"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-semibold tabular-nums text-neutral-900">
                    {fmtNgn(q.notionalNgn, q.displayScale)}
                    <span className="ml-2 text-sm font-normal text-neutral-500">
                      {fmtToken(q.tokenAmount, meta.symbol, q.displayScale)}
                    </span>
                  </p>
                  <p className="mt-0.5 text-sm text-neutral-500">
                    Quoted at {fmtRate(rateFromScaled(q.quoteRateScaled))} per {meta.symbol} · band{" "}
                    {(q.bandBps / 100).toFixed(2)}% · window ends {fmtDateTime(q.windowEnd)}
                  </p>
                </div>
                <StateChip quote={q} />
              </div>
              <p className="mt-2 text-sm text-neutral-600">
                {q.state === "settled" && payout > 0
                  ? `The pool paid a top-up of ${fmtToken(payout, meta.symbol, q.displayScale)}.`
                  : q.state === "settled" || q.state === "closed"
                    ? q.paymentRegistered
                      ? "Settled with no top-up owed."
                      : "Closed with no payment registered."
                    : q.paymentRegistered
                      ? `Paid in full. ${fmtCountdown(q.windowEnd)}.`
                      : `Waiting for payment. ${fmtCountdown(q.windowEnd)}.`}
              </p>
              {meta.rehearsalMint && (
                <p className="mt-1 text-xs text-amber-700">Rehearsal record on a test mint, 9 Dec 2026.</p>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <dt className="text-sm text-neutral-500">{label}</dt>
      <dd className="text-right text-sm font-medium tabular-nums text-neutral-900">{children}</dd>
    </div>
  );
}

export function ReceiptDetail({ initialQuote }: { initialQuote: QuoteJson }) {
  const { data } = useChain();
  const q = data?.quotes.find((x) => x.pubkey === initialQuote.pubkey) ?? initialQuote;
  const meta = tokenMeta(q.mint);
  const quoteRate = rateFromScaled(q.quoteRateScaled);
  const hasSettlement = q.settlementRateScaled > 0;
  const settleRate = hasSettlement ? rateFromScaled(q.settlementRateScaled) : null;
  const maths = hasSettlement
    ? computePayout(q.tokenAmount, q.quoteRateScaled, q.bandBps, q.settlementRateScaled)
    : null;
  const snapshot = SETTLEMENT_SNAPSHOTS[q.pubkey];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tabular-nums text-balance text-neutral-900">
              {fmtNgn(q.notionalNgn, q.displayScale)} in {meta.symbol}
            </h1>
            <p className="mt-1 text-sm text-neutral-500">
              Merchant {shortAddr(q.merchant, 6)} · quote {q.pubkey.slice(0, 8)}… · window ended{" "}
              {fmtDateTime(q.windowEnd)}
            </p>
          </div>
          <StateChip quote={q} />
        </div>
        {meta.rehearsalMint && (
          <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
            This is a rehearsal record from 9 Dec 2026, run on a throwaway test mint so the full
            lifecycle could be proven with real transactions before the demo.
          </p>
        )}
        <p className="mt-3 text-sm text-pretty text-neutral-600">
          The merchant was paid in full at checkout. This receipt is the public record of the
          guarantee that stood behind the price: both rate snapshots, the maths done in the open,
          and the transactions.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <section aria-label="Quote snapshot" className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-semibold text-neutral-900">
            <i className="fa-solid fa-camera text-emerald-700" aria-hidden /> Quote snapshot
          </h2>
          <dl className="mt-2 divide-y divide-neutral-100">
            <Row label="Quoted rate">{fmtRate(quoteRate)} per {meta.symbol}</Row>
            <Row label="Amount paid">{fmtToken(q.tokenAmount, meta.symbol, q.displayScale)}</Row>
            <Row label="Band">{(q.bandBps / 100).toFixed(2)}%</Row>
            <Row label="Floor rate">{fmtRate(quoteRate * (1 - q.bandBps / 10000))}</Row>
            <Row label="Premium into the pool">{fmtToken(q.premiumAmount, meta.symbol, q.displayScale)} ({(q.premiumBps / 100).toFixed(2)}%)</Row>
            <Row label="Snapshot hash">
              <span className="break-all font-mono text-xs">{q.quoteSnapshotHash.slice(0, 16)}…</span>
            </Row>
          </dl>
          <p className="mt-2 text-xs text-neutral-500">Rate source: CoinGecko, read when the quote was written.</p>
        </section>

        <section aria-label="Settlement snapshot" className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-semibold text-neutral-900">
            <i className="fa-solid fa-scale-balanced text-emerald-700" aria-hidden /> Settlement snapshot
          </h2>
          {hasSettlement ? (
            <>
              <dl className="mt-2 divide-y divide-neutral-100">
                <Row label="Settlement rate">{fmtRate(settleRate!)} per {meta.symbol}</Row>
                {snapshot && (
                  <>
                    <Row label="CoinGecko read">{fmtRate(snapshot.simplePriceNgn)}</Row>
                    <Row label="Onchain price read">{fmtRate(snapshot.onchainPriceNgn)}</Row>
                    <Row label="Divergence check">
                      {snapshot.divergencePct.toFixed(3)}% apart, inside the 1% rule
                    </Row>
                  </>
                )}
                <Row label="Snapshot hash">
                  <span className="break-all font-mono text-xs">{q.settlementSnapshotHash.slice(0, 16)}…</span>
                </Row>
              </dl>
              {snapshot && <p className="mt-2 text-xs text-neutral-500">{snapshot.sourceNote}</p>}
              {!snapshot && (
                <p className="mt-2 text-xs text-neutral-500">
                  The keeper checks two CoinGecko reads against each other and only settles when
                  they agree within 1%. The combined snapshot is hashed onchain.
                </p>
              )}
            </>
          ) : (
            <p className="mt-2 text-sm text-pretty text-neutral-600">
              {q.state === "closed"
                ? "This quote closed with no settlement rate recorded: no payment was registered before the window ended."
                : `Not settled yet. ${fmtCountdown(q.windowEnd)}. When the window closes the keeper reads the rate twice and settles here.`}
            </p>
          )}
        </section>
      </div>

      {maths && (
        <section aria-label="Payout maths" className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-semibold text-neutral-900">
            <i className="fa-solid fa-calculator text-emerald-700" aria-hidden /> The maths, in the open
          </h2>
          <dl className="mt-2 divide-y divide-neutral-100">
            <Row label="Floor rate (quote rate less the band)">
              {fmtRate(rateFromScaled(maths.floorRateScaled))}
            </Row>
            <Row label="Covered settlement rate (slip capped at 10%)">
              {fmtRate(rateFromScaled(maths.coveredRateScaled))}
            </Row>
            <Row label="Shortfall per token">
              {fmtRate(rateFromScaled(maths.floorRateScaled - maths.coveredRateScaled))}
            </Row>
            <Row label="Top-up paid by the pool">
              <span className={maths.payout > 0 ? "text-emerald-700" : undefined}>
                {fmtToken(maths.payout, meta.symbol, q.displayScale)}
              </span>
            </Row>
          </dl>
          <p className="mt-2 text-sm text-pretty text-neutral-600">
            Recomputed here from the onchain figures with the program&apos;s own formula: amount
            paid ({fmtRaw(q.tokenAmount)} units) times the shortfall ({fmtRaw(maths.floorRateScaled - maths.coveredRateScaled)}),
            divided by the covered rate ({fmtRaw(maths.coveredRateScaled)}), and never more than
            the cover the pool reserved for this quote.
          </p>
        </section>
      )}

      <section aria-label="Transactions" className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
        <h2 className="flex items-center gap-2 font-semibold text-neutral-900">
          <i className="fa-solid fa-receipt text-emerald-700" aria-hidden /> On the record
        </h2>
        <ul className="mt-2 space-y-2 text-sm">
          <li className="flex flex-wrap gap-x-3">
            <span className="text-neutral-500">Quote account</span>
            <a href={explorerAddress(q.pubkey)} target="_blank" rel="noreferrer" className="text-emerald-700 underline-offset-2 hover:underline">
              {shortAddr(q.pubkey, 8)} on the explorer
            </a>
          </li>
          {q.paymentTx && (
            <li className="flex flex-wrap gap-x-3">
              <span className="text-neutral-500">Buyer payment</span>
              <a href={explorerTx(q.paymentTx)} target="_blank" rel="noreferrer" className="text-emerald-700 underline-offset-2 hover:underline">
                transaction on the explorer
              </a>
            </li>
          )}
          {snapshot && (
            <li className="flex flex-wrap gap-x-3">
              <span className="text-neutral-500">Settlement</span>
              <a href={explorerTx(snapshot.tx)} target="_blank" rel="noreferrer" className="text-emerald-700 underline-offset-2 hover:underline">
                transaction on the explorer
              </a>
            </li>
          )}
        </ul>
      </section>
    </div>
  );
}
