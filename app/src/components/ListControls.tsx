"use client";

// Filter chips and a pager for the long lists (receipts, ledger), so neither
// page is one endless scroll on a phone. Ten rows a page.

import { cn } from "@/lib/utils";

export const PAGE_SIZE = 10;

export interface FilterOption {
  id: string;
  label: string;
  count: number;
}

export function FilterChips({
  options,
  value,
  onChange,
  label,
}: {
  options: FilterOption[];
  value: string;
  onChange: (id: string) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const active = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.id)}
            className={cn(
              "inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition",
              active
                ? "bg-pine text-paper"
                : "border border-line bg-paper text-ink-soft hover:border-pine hover:text-ink",
            )}
          >
            {o.label}
            <span className={cn("tabular-nums", active ? "text-paper/70" : "text-ink-faint")}>
              {o.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function Pager({
  page,
  pageCount,
  total,
  onPage,
  label,
}: {
  /** zero-based */
  page: number;
  pageCount: number;
  total: number;
  onPage: (page: number) => void;
  label: string;
}) {
  if (total === 0) return null;
  const from = page * PAGE_SIZE + 1;
  const to = Math.min(total, (page + 1) * PAGE_SIZE);
  const btn =
    "inline-flex min-h-10 min-w-10 items-center justify-center rounded-full px-3 text-sm font-medium transition";
  return (
    <nav aria-label={label} className="mt-5 flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm tabular-nums text-ink-soft">
        Showing {from}–{to} of {total}
      </p>
      {pageCount > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={page === 0}
            onClick={() => onPage(page - 1)}
            className={cn(btn, "border border-line bg-paper text-ink-soft hover:border-pine hover:text-ink disabled:opacity-40 disabled:hover:border-line")}
            aria-label="Previous page"
          >
            <i className="fa-solid fa-chevron-left text-xs" aria-hidden />
          </button>
          {Array.from({ length: pageCount }, (_, i) => (
            <button
              key={i}
              type="button"
              aria-current={i === page ? "page" : undefined}
              onClick={() => onPage(i)}
              className={cn(
                btn,
                "tabular-nums",
                i === page
                  ? "bg-pine text-paper"
                  : "border border-line bg-paper text-ink-soft hover:border-pine hover:text-ink",
              )}
            >
              {i + 1}
            </button>
          ))}
          <button
            type="button"
            disabled={page >= pageCount - 1}
            onClick={() => onPage(page + 1)}
            className={cn(btn, "border border-line bg-paper text-ink-soft hover:border-pine hover:text-ink disabled:opacity-40 disabled:hover:border-line")}
            aria-label="Next page"
          >
            <i className="fa-solid fa-chevron-right text-xs" aria-hidden />
          </button>
        </div>
      )}
    </nav>
  );
}
