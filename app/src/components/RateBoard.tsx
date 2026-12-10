"use client";

import { useRates } from "@/lib/hooks";
import { fmtRate } from "@/lib/format";
import { cn } from "@/lib/utils";

function RateCard({
  label,
  rate,
  change,
}: {
  label: string;
  rate: number | undefined;
  change: number | null | undefined;
}) {
  const up = (change ?? 0) >= 0;
  return (
    <div className="flex-1 rounded-3xl border border-line bg-paper p-4">
      <p className="font-mono text-xs uppercase text-ink-faint">{label}</p>
      {rate === undefined ? (
        <div className="mt-2 h-8 w-32 animate-pulse rounded bg-line-soft" aria-label="Loading rate" />
      ) : (
        <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-ink">
          {fmtRate(rate)}
        </p>
      )}
      {change !== undefined && change !== null && (
        <p
          className={cn(
            "mt-1 flex items-center gap-1 text-sm tabular-nums",
            up ? "text-pine" : "text-ochre-deep",
          )}
        >
          <i className={cn("fa-solid text-xs", up ? "fa-arrow-trend-up" : "fa-arrow-trend-down")} aria-hidden />
          {up ? "+" : ""}
          {change.toFixed(2)}% in 24h
        </p>
      )}
    </div>
  );
}

export default function RateBoard() {
  const { data, error } = useRates();
  return (
    <section aria-label="Live rates" data-reveal="" className="min-w-0">
      <div className="flex flex-col gap-3 sm:flex-row">
        <RateCard label="SOL to naira" rate={data?.sol.ngn} change={data?.sol.change24h} />
        <RateCard label="USDC to naira" rate={data?.usdc.ngn} change={data?.usdc.change24h} />
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-sm text-ink-soft">
        <i className="fa-solid fa-circle-info" aria-hidden />
        {error
          ? "Rates are not loading right now. Quotes pause until they return, nothing is priced on stale data."
          : `Live rates from CoinGecko${data ? `, updated ${new Date(data.updatedAt * 1000).toLocaleTimeString("en-GB")}` : ""}. Data by CoinGecko.`}
      </p>
    </section>
  );
}
