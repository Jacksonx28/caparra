"use client";

import Link from "next/link";
import { explorerTx } from "@/lib/constants";
import { fmtDateTime } from "@/lib/format";
import type { LedgerEvent, LedgerEventKind } from "@/lib/seed";
import { cn } from "@/lib/utils";
import { SectionHead } from "./SectionHead";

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
    <li className="flex gap-4 py-4">
      <span className={cn("mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full", event.kind === "payout" ? "bg-ochre text-ink" : "bg-pine-wash text-pine")}>
        <i className={ICONS[event.kind]} aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
          {event.title}
          {event.rehearsal && (
            <span className="rounded-full bg-ochre-wash px-2 py-0.5 text-xs font-normal text-ochre-deep">
              rehearsal record
            </span>
          )}
        </p>
        {!compact && <p className="mt-0.5 text-sm text-pretty text-ink-soft">{event.detail}</p>}
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-faint">
          <span>{fmtDateTime(event.ts)}</span>
          {event.tx && (
            <a
              href={explorerTx(event.tx)}
              target="_blank"
              rel="noreferrer"
              className="text-pine underline-offset-2 hover:underline"
            >
              transaction <i className="fa-solid fa-arrow-up-right-from-square text-[10px]" aria-hidden />
            </a>
          )}
          {event.quotePda && (
            <Link
              href={`/receipts/${event.quotePda}`}
              className="text-pine underline-offset-2 hover:underline"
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
  const latest = events.slice(0, 6);
  return (
    <section aria-labelledby="ledger-strip" className="mx-auto w-full max-w-6xl px-4 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SectionHead
          id="ledger-strip"
          kicker="Live from the chain"
          title="The guarantee, working."
          lede="Every quote, payment, settlement and top-up lands here as it happens."
        />
        <Link href="/pool" className="rounded-full border border-ink/20 px-4 py-2.5 text-sm font-semibold hover:border-ink/40">
          Open the live ledger
        </Link>
      </div>
      <div className="mt-8 rounded-3xl border border-line bg-paper px-4 sm:px-6">
        <ul className="divide-y divide-line-soft">
          {latest.map((e) => (
            <EventRow key={e.id} event={e} compact />
          ))}
        </ul>
      </div>
      <p className="mt-3 text-xs text-ink-faint">
        Seeded from real devnet rehearsal runs on 9 Dec 2026 and labelled as such. New quotes appear from the chain as they happen.
      </p>
    </section>
  );
}

export function LedgerList({ events, className }: { events: LedgerEvent[]; className?: string }) {
  return (
    <ul className={cn("divide-y divide-line-soft", className)}>
      {events.map((e) => (
        <EventRow key={e.id} event={e} />
      ))}
    </ul>
  );
}
