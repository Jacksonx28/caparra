"use client";

import Link from "next/link";
import { explorerTx } from "@/lib/constants";
import { fmtDateTime } from "@/lib/format";
import type { LedgerEvent, LedgerEventKind } from "@/lib/seed";
import { cn } from "@/lib/utils";

const ICONS: Record<LedgerEventKind, string> = {
  pool_seeded: "fa-solid fa-vault",
  quote_issued: "fa-solid fa-file-invoice",
  payment: "fa-solid fa-money-bill-transfer",
  payment_registered: "fa-solid fa-stamp",
  settlement: "fa-solid fa-scale-balanced",
  payout: "fa-solid fa-hand-holding-dollar",
  expiry: "fa-solid fa-hourglass-end",
  keeper_snapshot: "fa-solid fa-eye",
};

export function EventRow({ event, compact = false }: { event: LedgerEvent; compact?: boolean }) {
  return (
    <li className="flex gap-3 py-3">
      <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
        <i className={ICONS[event.kind]} aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-neutral-900">
          {event.title}
          {event.rehearsal && (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-normal text-amber-700">
              rehearsal record
            </span>
          )}
        </p>
        {!compact && <p className="mt-0.5 text-sm text-pretty text-neutral-600">{event.detail}</p>}
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
          <span>{fmtDateTime(event.ts)}</span>
          {event.tx && (
            <a
              href={explorerTx(event.tx)}
              target="_blank"
              rel="noreferrer"
              className="text-emerald-700 underline-offset-2 hover:underline"
            >
              transaction <i className="fa-solid fa-arrow-up-right-from-square text-[10px]" aria-hidden />
            </a>
          )}
          {event.quotePda && (
            <Link
              href={`/receipts/${event.quotePda}`}
              className="text-emerald-700 underline-offset-2 hover:underline"
            >
              receipt
            </Link>
          )}
        </p>
      </div>
    </li>
  );
}

export function GuaranteeStrip({ events }: { events: LedgerEvent[] }) {
  const latest = events.slice(0, 8);
  return (
    <section aria-label="Latest guarantee events" className="mx-auto w-full max-w-5xl px-4 sm:px-6">
      <div className="rounded-2xl border border-neutral-200 bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-neutral-900">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-60" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-600" />
            </span>
            The guarantee, working
          </h2>
          <Link href="/pool" className="text-sm text-emerald-700 underline-offset-2 hover:underline">
            Open the live ledger
          </Link>
        </div>
        <ul className="divide-y divide-neutral-100">
          {latest.map((e) => (
            <EventRow key={e.id} event={e} compact />
          ))}
        </ul>
        <p className="text-xs text-neutral-500">
          Seeded from real devnet rehearsal runs on 9 Dec 2026 and labelled as such. New quotes appear here from the chain as they happen.
        </p>
      </div>
    </section>
  );
}

export function LedgerList({ events, className }: { events: LedgerEvent[]; className?: string }) {
  return (
    <ul className={cn("divide-y divide-neutral-100", className)}>
      {events.map((e) => (
        <EventRow key={e.id} event={e} />
      ))}
    </ul>
  );
}
