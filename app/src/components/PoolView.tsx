"use client";

import { PROGRAM_ID, explorerAddress, shortAddr, tokenMeta } from "@/lib/constants";
import { fmtToken } from "@/lib/format";
import { buildEvents } from "@/lib/events";
import { useChain } from "@/lib/hooks";
import { LedgerList } from "./Ledger";

function AddressRow({ label, value }: { label: string; value: string }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2">
      <span className="text-sm text-neutral-500">{label}</span>
      <a
        href={explorerAddress(value)}
        target="_blank"
        rel="noreferrer"
        className="font-mono text-sm text-emerald-700 underline-offset-2 hover:underline"
      >
        {shortAddr(value, 8)}
      </a>
    </li>
  );
}

export default function PoolView() {
  const { data, error } = useChain();
  const events = buildEvents(data);
  const totalQuotes = data?.pools.reduce((s, p) => s + p.totalQuotes, 0) ?? 0;

  return (
    <div className="space-y-4">
      <section aria-label="Pool figures" className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-neutral-200 bg-white p-4">
          <p className="text-sm text-neutral-500">Quotes written</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums text-neutral-900">
            {data ? totalQuotes : "…"}
          </p>
          <p className="mt-1 text-xs text-neutral-500">Read live from the chain.</p>
        </div>
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 sm:col-span-2">
          <p className="text-sm text-neutral-500">What the pools hold and owe</p>
          {data ? (
            <ul className="mt-1 space-y-1">
              {data.pools.map((p) => {
                const meta = tokenMeta(p.mint);
                return (
                  <li key={p.pubkey} className="flex flex-wrap gap-x-2 text-sm tabular-nums text-neutral-700">
                    <strong className="text-neutral-900">{meta.symbol} pool:</strong>
                    holds {fmtToken(p.vaultBalance, meta.symbol, meta.displayScale)}, cover reserved{" "}
                    {fmtToken(p.openExposure, meta.symbol, meta.displayScale)}, paid out so far{" "}
                    {fmtToken(p.totalPaidOut, meta.symbol, meta.displayScale)}
                    {meta.rehearsalMint && <span className="text-amber-700">(rehearsal mint)</span>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-neutral-500">{error ? "Pool figures are not loading right now." : "Reading the chain…"}</p>
          )}
        </div>
      </section>

      <section aria-label="Live guarantee ledger" className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-neutral-900">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-60" />
            <span className="relative inline-flex size-2 rounded-full bg-emerald-600" />
          </span>
          Live guarantee ledger
        </h2>
        <p className="mt-1 text-sm text-pretty text-neutral-600">
          Every checkout, breach, payout and keeper snapshot, as it happens. The board is seeded
          from the real devnet rehearsal runs of 9 Dec 2026, labelled as rehearsal records, and new
          quotes stream in from the chain itself.
        </p>
        <LedgerList events={events} />
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section aria-label="How the keeper is trusted" className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-semibold text-neutral-900">
            <i className="fa-solid fa-eye text-emerald-700" aria-hidden /> Who watches the rate
          </h2>
          <div className="mt-2 space-y-2 text-sm text-pretty text-neutral-600">
            <p>
              One keeper service watches the quotes. In this first version the keeper is a trusted
              rate reader, and that is stated plainly rather than dressed up: what keeps it honest
              is that everything it does is published.
            </p>
            <p>
              At window close the keeper reads the CoinGecko price and the CoinGecko onchain price.
              If the two disagree by more than 1%, it does not pay. The quote is held, both reads
              are published, and it retries inside a 24 hour grace period. A payout only ever
              follows two agreeing reads.
            </p>
            <p>
              The program itself does the payout maths onchain and caps every quote at the cover
              the pool reserved for it, so a wrong rate can never pay out more than the quote was
              underwritten for. Every settlement records both rates and a hash of the combined
              snapshot on the quote&apos;s public receipt.
            </p>
          </div>
        </section>

        <section aria-label="Program addresses" className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-semibold text-neutral-900">
            <i className="fa-solid fa-link text-emerald-700" aria-hidden /> Onchain addresses
          </h2>
          <ul className="divide-y divide-neutral-100">
            <AddressRow label="Program" value={PROGRAM_ID} />
            {data?.pools.map((p) => {
              const meta = tokenMeta(p.mint);
              return (
                <div key={p.pubkey}>
                  <AddressRow label={`${meta.symbol} pool`} value={p.pubkey} />
                  <AddressRow label={`${meta.symbol} vault`} value={p.vault} />
                  <AddressRow label={`${meta.symbol} keeper`} value={p.keeper} />
                </div>
              );
            })}
          </ul>
          <p className="mt-2 text-xs text-neutral-500">
            Solana devnet. The pools are seeded with devnet funds for the demo, and demo quotes are
            labelled as such on their receipts.
          </p>
        </section>
      </div>
    </div>
  );
}
