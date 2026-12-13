"use client";

import { useState, type CSSProperties } from "react";
import Link from "next/link";
import { explorerAddress, explorerTx, shortAddr, tokenMeta } from "@/lib/constants";
import {
  fmtBps,
  fmtCountdown,
  fmtDateTime,
  fmtNgn,
  fmtRate,
  fmtRaw,
  fmtToken,
  fmtWindow,
  rateFromScaled,
} from "@/lib/format";
import { useChain, useNow } from "@/lib/hooks";
import { computePayout } from "@/lib/maths";
import { SETTLEMENT_SNAPSHOTS } from "@/lib/seed";
import type { QuoteJson } from "@/lib/types";
import { cn } from "@/lib/utils";
import { FilterChips, PAGE_SIZE, Pager } from "./ListControls";
import Reveal from "./Reveal";
import ShareReceipt from "./ShareReceipt";

export function StateChip({ quote }: { quote: QuoteJson }) {
  const label = quote.paymentRegistered && quote.state === "open"
    ? "paid"
    : quote.state;
  const styles: Record<string, string> = {
    open: "border border-line bg-paper text-ink-soft",
    paid: "bg-pine-wash text-pine-deep",
    settled: "bg-pine text-paper",
    closed: "bg-line-soft text-ink-soft",
    held: "bg-ochre-wash text-ochre-deep",
  };
  return (
    <span className={cn("rounded-full px-2.5 py-0.5 text-sm font-medium capitalize", styles[label] ?? styles.closed)}>
      {label}
    </span>
  );
}

/** "window open, 2d 19h left (ends …)" until the window ends, then "window ended …". */
function WindowWords({ quote, now, short = false }: { quote: QuoteJson; now: number | null; short?: boolean }) {
  // settled, closed and held quotes are past their window whatever the device clock says
  const over = quote.state === "settled" || quote.state === "closed" || quote.state === "held";
  if (over) return <>window ended {fmtDateTime(quote.windowEnd)}</>;
  if (now === null) return <>window until {fmtDateTime(quote.windowEnd)}</>;
  return <>{fmtWindow(quote.windowEnd, now, short)}</>;
}

/** where an unsettled quote stands, in one line */
function openLine(q: QuoteJson, now: number | null): string {
  const ended = now !== null && now >= q.windowEnd;
  if (q.paymentRegistered) {
    if (ended) return "Paid in full. The window has ended; the keeper settles it next.";
    return now === null ? "Paid in full." : `Paid in full. ${fmtCountdown(q.windowEnd, now)} on the cover.`;
  }
  if (ended) return "No payment arrived before the window ended.";
  return now === null ? "Waiting for payment." : `Waiting for payment. ${fmtCountdown(q.windowEnd, now)}.`;
}

/** the filter bucket a quote sits in, matching its chip label */
function quoteBucket(q: QuoteJson): string {
  if (q.state === "open") return q.paymentRegistered ? "paid" : "open";
  return q.state; // settled, closed, held
}

const RECEIPT_FILTERS: { id: string; label: string }[] = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "paid", label: "Paid" },
  { id: "settled", label: "Settled" },
  { id: "closed", label: "Closed" },
  { id: "held", label: "On hold" },
];

export function ReceiptsList() {
  const { data, error } = useChain();
  const now = useNow();
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(0);
  if (!data) {
    return (
      <div className="space-y-3" aria-label="Loading receipts">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-2xl bg-line-soft" />
        ))}
        {error && <p className="text-sm text-danger">Receipts are not loading right now.</p>}
      </div>
    );
  }
  if (data.quotes.length === 0) {
    return (
      <div className="rounded-3xl border border-line bg-paper p-6 text-center">
        <p className="text-ink">No quotes onchain yet.</p>
        <Link href="/create" className="mt-2 inline-block text-pine underline-offset-2 hover:underline">
          Create the first payment link
        </Link>
      </div>
    );
  }
  const options = RECEIPT_FILTERS.map((f) => ({
    ...f,
    count: f.id === "all" ? data.quotes.length : data.quotes.filter((q) => quoteBucket(q) === f.id).length,
  })).filter((f) => f.id === "all" || f.count > 0);
  const filtered = filter === "all" ? data.quotes : data.quotes.filter((q) => quoteBucket(q) === filter);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  return (
    <div>
      <FilterChips
        label="Filter receipts"
        options={options}
        value={filter}
        onChange={(id) => {
          setFilter(id);
          setPage(0);
        }}
      />
      <Reveal className="mt-4">
      <ul className="space-y-3">
      {visible.map((q, i) => {
        const meta = tokenMeta(q.mint);
        const settled = q.state === "settled" || q.state === "closed";
        const payout = settled && q.settlementRateScaled > 0
          ? computePayout(q.tokenAmount, q.quoteRateScaled, q.bandBps, q.settlementRateScaled).payout
          : 0;
        return (
          <li
            key={q.pubkey}
            data-reveal=""
            style={{ "--rv-delay": `${Math.min(i, 6) * 70}ms` } as CSSProperties}
          >
            <Link
              href={`/receipts/${q.pubkey}`}
              className="block rounded-3xl border border-line bg-paper p-4 transition hover:border-pine"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-semibold tabular-nums text-ink">
                    {fmtNgn(q.notionalNgn, q.displayScale)}
                    <span className="ml-2 text-sm font-normal text-ink-faint">
                      {fmtToken(q.tokenAmount, meta.symbol, meta.tokenScale)}
                    </span>
                  </p>
                  <p className="mt-0.5 text-sm text-ink-faint">
                    Quoted at {fmtRate(rateFromScaled(q.quoteRateScaled))} per {meta.symbol} · band{" "}
                    {(q.bandBps / 100).toFixed(2)}% · <WindowWords quote={q} now={now} short />
                  </p>
                </div>
                <StateChip quote={q} />
              </div>
              <p className="mt-2 text-sm text-ink-soft">
                {q.state === "settled" && payout > 0
                  ? `The pool paid a top-up of ${fmtToken(payout, meta.symbol, meta.tokenScale)}.`
                  : q.state === "settled" || q.state === "closed"
                    ? q.paymentRegistered
                      ? "Settled with no top-up owed."
                      : "Closed with no payment registered."
                    : openLine(q, now)}
              </p>
              {meta.rehearsalMint && (
                <p className="mt-1 text-sm text-ochre-deep">Rehearsal record on a test mint.</p>
              )}
            </Link>
          </li>
        );
      })}
      </ul>
      </Reveal>
      {filtered.length === 0 && (
        <p className="mt-4 rounded-3xl border border-line bg-paper p-6 text-center text-ink-soft">
          No receipts in this state yet.
        </p>
      )}
      <Pager
        label="Receipts pages"
        page={safePage}
        pageCount={pageCount}
        total={filtered.length}
        onPage={setPage}
      />
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <dt className="text-sm text-ink-faint">{label}</dt>
      <dd className="text-right text-sm font-medium tabular-nums text-ink">{children}</dd>
    </div>
  );
}

export function ReceiptDetail({ initialQuote, initialNow }: { initialQuote: QuoteJson; initialNow?: number }) {
  const { data } = useChain();
  const now = useNow(initialNow ?? null);
  const q = data?.quotes.find((x) => x.pubkey === initialQuote.pubkey) ?? initialQuote;
  const meta = tokenMeta(q.mint);
  const quoteRate = rateFromScaled(q.quoteRateScaled);
  const hasSettlement = q.settlementRateScaled > 0;
  const settleRate = hasSettlement ? rateFromScaled(q.settlementRateScaled) : null;
  const maths = hasSettlement
    ? computePayout(q.tokenAmount, q.quoteRateScaled, q.bandBps, q.settlementRateScaled)
    : null;
  const snapshot = SETTLEMENT_SNAPSHOTS[q.pubkey];
  const slip = settleRate !== null ? ((quoteRate - settleRate) / quoteRate) * 100 : null;
  // the whole receipt in one plain sentence
  const inShort =
    q.state === "held"
      ? "The keeper's two rate reads disagreed, so the top-up is on hold until they agree. Nothing is paid on a contested rate."
      : maths && maths.payout > 0
        ? `The rate fell ${slip!.toFixed(1)}% before the window closed, past the ${fmtBps(q.bandBps)} band. The pool sent the merchant ${fmtToken(maths.payout, meta.symbol, meta.tokenScale)} automatically, so the sale kept its protected naira value.`
        : maths
          ? `The rate ${slip! > 0 ? `fell only ${slip!.toFixed(1)}%` : "held or rose"} before the window closed, inside the ${fmtBps(q.bandBps)} band, so no top-up was needed.`
          : q.paymentRegistered
            ? now !== null && now >= q.windowEnd
              ? `Paid in full. The guarantee window ended ${fmtDateTime(q.windowEnd)}; the keeper checks the rate and settles it here next.`
              : `Paid in full. The guarantee runs until ${fmtDateTime(q.windowEnd)}, then the keeper checks the rate and settles it.`
            : q.state === "open"
              ? now !== null && now >= q.windowEnd
                ? `No payment arrived before the window ended ${fmtDateTime(q.windowEnd)}, so no cover was used.`
                : `Waiting for the buyer to pay. The quote's cover runs until ${fmtDateTime(q.windowEnd)}.`
              : "This quote closed without a payment, so no cover was used.";

  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-line bg-paper p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-semibold tabular-nums text-balance text-ink">
              {fmtNgn(q.notionalNgn, q.displayScale)} in {meta.symbol}
            </h1>
            <p className="mt-1 text-sm text-ink-faint">
              Merchant {shortAddr(q.merchant, 6)} · quote {q.pubkey.slice(0, 8)}… ·{" "}
              <WindowWords quote={q} now={now} />
            </p>
          </div>
          <StateChip quote={q} />
        </div>
        {meta.rehearsalMint && (
          <p className="mt-3 rounded-xl bg-ochre-wash px-3 py-2 text-sm text-ochre-deep">
            This is a rehearsal record, run on a throwaway test mint so the full
            lifecycle could be proven with real transactions before the demo.
          </p>
        )}
        <div className="mt-4 rounded-2xl border border-line bg-cream p-4">
          <h2 className="font-mono text-xs uppercase text-pine">In short</h2>
          <p className="mt-1 text-pretty text-ink sm:text-lg">{inShort}</p>
        </div>
        <ShareReceipt quote={q} inShort={inShort} />
        <p className="mt-3 text-sm text-pretty text-ink-soft">
          The merchant was paid in full at checkout. This receipt is the public record of the
          guarantee that stood behind the price: both rate snapshots, the maths done in the open,
          and the transactions.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <section aria-label="Quote snapshot" className="rounded-3xl border border-line bg-paper p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
            <i className="fa-solid fa-camera text-pine" aria-hidden /> Quote snapshot
          </h2>
          <dl className="mt-2 divide-y divide-line-soft">
            <Row label="Quoted rate">{fmtRate(quoteRate)} per {meta.symbol}</Row>
            <Row label="Amount paid">{fmtToken(q.tokenAmount, meta.symbol, meta.tokenScale)}</Row>
            <Row label="Band">{(q.bandBps / 100).toFixed(2)}%</Row>
            <Row label="Floor rate">{fmtRate(quoteRate * (1 - q.bandBps / 10000))}</Row>
            <Row label="Premium into the pool">{fmtToken(q.premiumAmount, meta.symbol, meta.tokenScale)} ({(q.premiumBps / 100).toFixed(2)}%)</Row>
            <Row label="Snapshot hash">
              <span className="break-all font-mono text-xs">{q.quoteSnapshotHash.slice(0, 16)}…</span>
            </Row>
          </dl>
          <p className="mt-2 text-sm text-ink-soft">Rate source: CoinGecko, read when the quote was written.</p>
        </section>

        <section aria-label="Settlement snapshot" className="rounded-3xl border border-line bg-paper p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
            <i className="fa-solid fa-scale-balanced text-pine" aria-hidden /> Settlement snapshot
          </h2>
          {hasSettlement ? (
            <>
              <dl className="mt-2 divide-y divide-line-soft">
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
              {snapshot && <p className="mt-2 text-sm text-ink-soft">{snapshot.sourceNote}</p>}
              {!snapshot && (
                <p className="mt-2 text-sm text-ink-soft">
                  The keeper checks two CoinGecko reads against each other and only settles when
                  they agree within 1%. The combined snapshot is hashed onchain.
                </p>
              )}
            </>
          ) : (
            <p className="mt-2 text-sm text-pretty text-ink-soft">
              {q.state === "closed"
                ? "This quote closed with no settlement rate recorded: no payment was registered before the window ended."
                : now !== null && now >= q.windowEnd
                  ? "Not settled yet. The window has ended: the keeper reads the rate twice and settles here shortly."
                  : `Not settled yet.${now !== null ? ` ${fmtCountdown(q.windowEnd, now)}.` : ""} When the window closes the keeper reads the rate twice and settles here.`}
            </p>
          )}
        </section>
      </div>

      {maths && (
        <section aria-label="Payout maths" className="rounded-3xl border border-line bg-paper p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
            <i className="fa-solid fa-calculator text-pine" aria-hidden /> The maths, in the open
          </h2>
          <dl className="mt-2 divide-y divide-line-soft">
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
              <span className={maths.payout > 0 ? "text-pine" : undefined}>
                {fmtToken(maths.payout, meta.symbol, meta.tokenScale)}
              </span>
            </Row>
          </dl>
          <p className="mt-2 text-sm text-pretty text-ink-soft">
            Recomputed here from the onchain figures with the program&apos;s own formula: amount
            paid ({fmtRaw(q.tokenAmount)} units) times the shortfall ({fmtRaw(maths.floorRateScaled - maths.coveredRateScaled)}),
            divided by the covered rate ({fmtRaw(maths.coveredRateScaled)}), and never more than
            the cover the pool reserved for this quote.
          </p>
        </section>
      )}

      <section aria-label="Transactions" className="rounded-3xl border border-line bg-paper p-4 sm:p-5">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
          <i className="fa-solid fa-receipt text-pine" aria-hidden /> On the record
        </h2>
        <ul className="mt-2 space-y-2 text-sm">
          <li className="flex flex-wrap gap-x-3">
            <span className="text-ink-faint">Quote account</span>
            <a href={explorerAddress(q.pubkey)} target="_blank" rel="noreferrer" className="text-pine underline-offset-2 hover:underline">
              {shortAddr(q.pubkey, 8)} on the explorer
            </a>
          </li>
          {q.paymentTx && (
            <li className="flex flex-wrap gap-x-3">
              <span className="text-ink-faint">Buyer payment</span>
              <a href={explorerTx(q.paymentTx)} target="_blank" rel="noreferrer" className="text-pine underline-offset-2 hover:underline">
                transaction on the explorer
              </a>
            </li>
          )}
          {snapshot && (
            <li className="flex flex-wrap gap-x-3">
              <span className="text-ink-faint">Settlement</span>
              <a href={explorerTx(snapshot.tx)} target="_blank" rel="noreferrer" className="text-pine underline-offset-2 hover:underline">
                transaction on the explorer
              </a>
            </li>
          )}
        </ul>
      </section>
    </div>
  );
}
