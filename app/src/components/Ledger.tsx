"use client";

import { useState, type CSSProperties } from "react";
import Link from "next/link";
import { explorerTx } from "@/lib/constants";
import { fmtDateTime } from "@/lib/format";
import type { LedgerEvent, LedgerEventKind } from "@/lib/seed";
import { cn } from "@/lib/utils";
import { FilterChips, PAGE_SIZE, Pager } from "./ListControls";
import Reveal from "./Reveal";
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

export function EventRow({
  event,
  compact = false,
  index = 0,
}: {
  event: LedgerEvent;
  compact?: boolean;
  /** position in its list, for the reveal stagger (capped in the delay) */
  index?: number;
}) {
  return (
    <li
      data-reveal=""
      style={{ "--rv-delay": `${Math.min(index, 6) * 70}ms` } as CSSProperties}
      className="flex gap-4 py-4"
    >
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
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft">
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
      <Reveal>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <SectionHead
            reveal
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
            {latest.map((e, i) => (
              <EventRow key={e.id} event={e} compact index={i} />
            ))}
          </ul>
        </div>
        <p className="mt-3 text-sm text-ink-soft">
          Seeded from real devnet rehearsal runs on 9 Dec 2026 and labelled as such. New quotes appear from the chain as they happen.
        </p>
      </Reveal>
    </section>
  );
}

const LEDGER_FILTERS: { id: string; label: string; kinds: LedgerEventKind[] }[] = [
  { id: "all", label: "All", kinds: [] },
  { id: "payouts", label: "Payouts", kinds: ["payout"] },
  { id: "settlements", label: "Settlements", kinds: ["settlement"] },
  { id: "payments", label: "Payments", kinds: ["payment", "payment_registered"] },
  { id: "quotes", label: "Quotes", kinds: ["quote_issued", "expiry", "pool_seeded"] },
  { id: "keeper", label: "Keeper", kinds: ["keeper_snapshot"] },
];

export function LedgerList({ events, className }: { events: LedgerEvent[]; className?: string }) {
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(0);
  const options = LEDGER_FILTERS.map((f) => ({
    id: f.id,
    label: f.label,
    count: f.id === "all" ? events.length : events.filter((e) => f.kinds.includes(e.kind)).length,
  })).filter((f) => f.id === "all" || f.count > 0);
  const active = LEDGER_FILTERS.find((f) => f.id === filter) ?? LEDGER_FILTERS[0];
  const filtered = filter === "all" ? events : events.filter((e) => active.kinds.includes(e.kind));
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  return (
    <div>
      <FilterChips
        label="Filter ledger events"
        options={options}
        value={filter}
        onChange={(id) => {
          setFilter(id);
          setPage(0);
        }}
      />
      <Reveal className="mt-2">
        <ul className={cn("divide-y divide-line-soft", className)}>
          {visible.map((e, i) => (
            <EventRow key={e.id} event={e} index={i} />
          ))}
        </ul>
      </Reveal>
      {filtered.length === 0 && (
        <p className="py-6 text-center text-ink-soft">Nothing in this part of the ledger yet.</p>
      )}
      <Pager
        label="Ledger pages"
        page={safePage}
        pageCount={pageCount}
        total={filtered.length}
        onPage={setPage}
      />
    </div>
  );
}
