import { UNIT } from "./constants";

const ngnFmt = new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
});

const ngnRateFmt = new Intl.NumberFormat("en-NG", {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});

/** notional_ngn is stored scaled; divide by the mint's display scale. */
export function fmtNgn(scaled: number | bigint, scale: number = UNIT): string {
  return ngnFmt.format(Number(scaled) / scale);
}

/** A plain NGN rate (NGN per whole token), not scaled. */
export function fmtRate(rate: number): string {
  return `₦${ngnRateFmt.format(rate)}`;
}

/** quote_rate_scaled / settlement_rate_scaled are rate x 1e6. Returns NGN per token. */
export function rateFromScaled(scaled: number | bigint): number {
  return Number(scaled) / UNIT;
}

/** token_amount is stored scaled; divide by the mint's display scale. */
export function fmtToken(
  scaled: number | bigint,
  symbol: string,
  scale: number = UNIT,
  maxDp = 6,
): string {
  const v = Number(scaled) / scale;
  const s = v.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDp,
  });
  return `${s} ${symbol}`;
}

/** Raw scaled integer as a grouped number, for maths displays. */
export function fmtRaw(scaled: number | bigint): string {
  return Number(scaled).toLocaleString("en-US");
}

export function fmtBps(bps: number): string {
  return `${(bps / 100).toFixed(2).replace(/\.?0+$/, "")}%`;
}

export function fmtDateTime(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  });
}

export function fmtTimeAgo(unixSeconds: number, now = Date.now() / 1000): string {
  const diff = Math.max(0, Math.floor(now - unixSeconds));
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

/** The cover window, true to the moment: open with time left, or ended. */
export function fmtWindow(endUnix: number, now: number, short = false): string {
  if (now >= endUnix) return `window ended ${fmtDateTime(endUnix)}`;
  return short
    ? `window ends ${fmtDateTime(endUnix)}`
    : `window open, ${fmtCountdown(endUnix, now)} (ends ${fmtDateTime(endUnix)})`;
}

export function fmtCountdown(unixSeconds: number, now = Date.now() / 1000): string {
  const diff = unixSeconds - now;
  if (diff <= 0) return "window closed";
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h left`;
  if (h > 0) return `${h}h ${m}m left`;
  return `${m}m left`;
}
