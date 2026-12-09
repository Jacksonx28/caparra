"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { CREATABLE_MINTS, TOKENS, UNIT, explorerTx } from "@/lib/constants";
import { fmtBps, fmtRate, fmtToken } from "@/lib/format";
import { useChart, useRates } from "@/lib/hooks";
import { derivePremium, medianWorstDrop72h, premiumAmount } from "@/lib/maths";
import { cn } from "@/lib/utils";

interface IssuedQuote {
  quotePda: string;
  signature: string;
  rate: number;
  tokenAmount: number;
  premiumAmount: number;
  premiumBps: number;
  bandBps: number;
  windowSeconds: number;
  merchant: string;
  mint: string;
  symbol: string;
  payPath: string;
}

const BANDS = [10, 50, 100, 200, 500, 1000];
const WINDOWS = [
  { seconds: 300, label: "5 minutes, demo pace" },
  { seconds: 3600, label: "1 hour" },
  { seconds: 24 * 3600, label: "24 hours" },
  { seconds: 72 * 3600, label: "72 hours" },
];

export default function QuoteForm() {
  const { data: rates } = useRates();
  const [mint, setMint] = useState(CREATABLE_MINTS[0]);
  const meta = TOKENS[mint];
  const { data: chart } = useChart(meta.coingeckoId);
  const [amount, setAmount] = useState("50000");
  const [bandBps, setBandBps] = useState(200);
  const [windowSeconds, setWindowSeconds] = useState(72 * 3600);
  const [showWorking, setShowWorking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedQuote | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const rate = rates ? (meta.symbol === "SOL" ? rates.sol.ngn : rates.usdc.ngn) : undefined;
  const derivation = useMemo(
    () =>
      derivePremium(
        meta.symbol as "SOL" | "USDC",
        chart ? medianWorstDrop72h(chart.prices) : 0,
      ),
    [meta.symbol, chart],
  );
  const notional = Math.max(0, Math.floor(Number(amount) || 0));
  const tokenAmount =
    rate && notional > 0 ? Math.floor((notional * UNIT) / rate) : 0;
  const premium = premiumAmount(tokenAmount, derivation.premiumBps);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const payUrl = issued ? `${origin}${issued.payPath}` : "";
  const blinkUrl = issued
    ? `https://dial.to/?action=solana-action:${encodeURIComponent(`${origin}/api/actions/pay/${issued.quotePda}`)}`
    : "";
  const solanaPayUrl = issued
    ? `solana:${issued.merchant}?amount=${(issued.tokenAmount / UNIT).toFixed(6)}&spl-token=${issued.mint}&label=Caparra&message=${encodeURIComponent(`Caparra payment, quote ${issued.quotePda.slice(0, 8)}`)}`
    : "";

  useEffect(() => {
    if (!solanaPayUrl) return;
    QRCode.toDataURL(solanaPayUrl, { width: 220, margin: 1 })
      .then(setQr)
      .catch(() => setQr(null));
  }, [solanaPayUrl]);

  async function copy(text: string, which: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setIssued(null);
    try {
      const res = await fetch("/api/issue-quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mint, notionalNgn: notional, bandBps, windowSeconds }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Could not create the link");
      setIssued(json as IssuedQuote);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the link");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Create a payment link" className="mx-auto w-full max-w-5xl px-4 sm:px-6">
      <div className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6">
        <h2 className="text-xl font-semibold text-balance text-neutral-900">
          Create a payment link
        </h2>
        <p className="mt-1 text-sm text-pretty text-neutral-600">
          The merchant is paid in full at checkout. The pool only tops up later if the rate slips
          past the band. The protected quantity is the NGN value, not an exact USDC amount.
        </p>

        <form onSubmit={submit} className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-sm font-medium text-neutral-700">Amount in naira</span>
            <span className="mt-1 flex items-center rounded-xl border border-neutral-300 px-3 focus-within:border-emerald-600">
              <span className="text-neutral-500">₦</span>
              <input
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ""))}
                className="w-full px-2 py-2.5 tabular-nums outline-none"
                aria-label="Amount in naira"
              />
            </span>
          </label>

          <label className="block">
            <span className="text-sm font-medium text-neutral-700">Paid in</span>
            <span className="mt-1 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Token">
              {CREATABLE_MINTS.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mint === m}
                  onClick={() => setMint(m)}
                  className={cn(
                    "rounded-xl border px-3 py-2.5 text-sm font-medium",
                    mint === m
                      ? "border-emerald-700 bg-emerald-50 text-emerald-800"
                      : "border-neutral-300 text-neutral-600",
                  )}
                >
                  {TOKENS[m].symbol}
                </button>
              ))}
            </span>
          </label>

          <label className="block">
            <span className="text-sm font-medium text-neutral-700">
              Band: the slip you accept before the pool steps in
            </span>
            <select
              value={bandBps}
              onChange={(e) => setBandBps(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-2.5"
              aria-label="Band in percent"
            >
              {BANDS.map((b) => (
                <option key={b} value={b}>
                  {fmtBps(b)}
                  {b === 200 ? " (standard)" : ""}
                  {b === 10 ? " (tightest, pool steps in early)" : ""}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-sm font-medium text-neutral-700">Cover window</span>
            <select
              value={windowSeconds}
              onChange={(e) => setWindowSeconds(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-2.5"
              aria-label="Cover window"
            >
              {WINDOWS.map((w) => (
                <option key={w.seconds} value={w.seconds}>
                  {w.label}
                  {w.seconds === 72 * 3600 ? " (standard)" : ""}
                </option>
              ))}
            </select>
          </label>

          <div className="rounded-xl bg-neutral-50 p-3 sm:col-span-2">
            {rate ? (
              <>
                <p className="text-sm text-neutral-700">
                  At {fmtRate(rate)} per {meta.symbol} (CoinGecko, live), the buyer pays{" "}
                  <strong className="tabular-nums">{fmtToken(tokenAmount, meta.symbol)}</strong>.
                  Your cover costs{" "}
                  <strong className="tabular-nums">
                    {fmtBps(derivation.premiumBps)} ({fmtToken(premium, meta.symbol)})
                  </strong>
                  , paid into the pool when the link is created.
                </p>
                <button
                  type="button"
                  onClick={() => setShowWorking(!showWorking)}
                  aria-expanded={showWorking}
                  className="mt-1 text-sm text-emerald-700 underline-offset-2 hover:underline"
                >
                  {showWorking ? "Hide" : "See"} how the cover price is worked out
                </button>
                {showWorking && (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-600">
                    {derivation.explanation.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                    <li>
                      Measured on the 7 day CoinGecko chart and on 90 days of CoinGecko history
                      (prep research, linked from the pool page). Data by CoinGecko.
                    </li>
                  </ul>
                )}
              </>
            ) : (
              <p className="text-sm text-neutral-500">Reading the live CoinGecko rate…</p>
            )}
          </div>

          {error && (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !rate || notional <= 0}
            className="rounded-full bg-emerald-700 px-5 py-3 font-medium text-white disabled:opacity-50 sm:col-span-2"
          >
            {busy ? "Writing the quote onchain…" : "Create the payment link"}
          </button>
          <p className="text-xs text-neutral-500 sm:col-span-2">
            Demo honesty: on this devnet demo the Caparra service wallet signs as the merchant and
            pays the premium from its own account, so you can watch a full quote without connecting
            anything. In production the merchant signs from their own wallet.
          </p>
        </form>

        {issued && (
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
            <h3 className="flex items-center gap-2 font-semibold text-neutral-900">
              <i className="fa-solid fa-link text-emerald-700" aria-hidden />
              Your payment link is live
            </h3>
            <div className="mt-3 flex flex-col gap-4 sm:flex-row">
              {qr && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={qr}
                  alt="Solana Pay QR code for this payment link"
                  className="size-[180px] shrink-0 rounded-xl border border-neutral-200 bg-white"
                />
              )}
              <div className="min-w-0 flex-1 space-y-3 text-sm">
                <p className="text-neutral-700">
                  The buyer pays{" "}
                  <strong className="tabular-nums">{fmtToken(issued.tokenAmount, issued.symbol)}</strong>{" "}
                  for a {""}
                  <strong>₦{notional.toLocaleString("en-NG")}</strong> price tag, at {fmtRate(issued.rate)} per{" "}
                  {issued.symbol}. If the rate is below{" "}
                  {fmtRate(issued.rate * (1 - issued.bandBps / 10000))} when the window closes, the
                  pool tops you up automatically, up to a 10% slip. If the keeper&apos;s two CoinGecko
                  reads disagree by more than 1%, the payout waits and retries rather than paying on a
                  contested rate.
                </p>
                <div className="space-y-2">
                  <CopyRow label="Payment page" value={payUrl} copied={copied === "page"} onCopy={() => copy(payUrl, "page")} />
                  <CopyRow label="Blink" value={blinkUrl} copied={copied === "blink"} onCopy={() => copy(blinkUrl, "blink")} />
                  <CopyRow label="Solana Pay" value={solanaPayUrl} copied={copied === "pay"} onCopy={() => copy(solanaPayUrl, "pay")} />
                </div>
                <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
                  <Link href={issued.payPath} className="text-emerald-700 underline-offset-2 hover:underline">
                    Open the buyer view
                  </Link>
                  <a href={explorerTx(issued.signature)} target="_blank" rel="noreferrer" className="text-emerald-700 underline-offset-2 hover:underline">
                    Quote transaction
                  </a>
                  <Link href={`/receipts/${issued.quotePda}`} className="text-emerald-700 underline-offset-2 hover:underline">
                    Receipt
                  </Link>
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function CopyRow({
  label,
  value,
  copied,
  onCopy,
}: {
  label: string;
  value: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-24 shrink-0 text-xs font-medium text-neutral-500">{label}</span>
      <code className="min-w-0 flex-1 truncate rounded-lg bg-white px-2 py-1.5 text-xs text-neutral-700">
        {value}
      </code>
      <button
        type="button"
        onClick={onCopy}
        aria-label={`Copy ${label}`}
        className="shrink-0 rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-neutral-700"
      >
        <i className={copied ? "fa-solid fa-check" : "fa-regular fa-copy"} aria-hidden />{" "}
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
