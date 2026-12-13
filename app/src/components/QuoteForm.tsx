"use client";

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { CREATABLE_MINTS, TOKENS, explorerTx } from "@/lib/constants";
import { fmtBps, fmtRate, fmtToken } from "@/lib/format";
import { useChart, useRates } from "@/lib/hooks";
import { derivePremium, medianWorstDrop72h, premiumAmount } from "@/lib/maths";
import { tokenDecimalAmount } from "@/lib/token-units";
import { cn } from "@/lib/utils";

interface IssuedQuote {
  quotePda: string;
  signature: string | null;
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
  const doneRef = useRef<HTMLHeadingElement>(null);
  const requestRef = useRef<{ params: string; quoteId: string } | null>(null);
  const uid = useId();
  const ids = { amount: `${uid}-amount`, band: `${uid}-band`, window: `${uid}-window` };

  const rate = rates ? (meta.symbol === "SOL" ? rates.sol.ngn : rates.usdc.ngn) : undefined;
  const derivation = useMemo(
    () =>
      derivePremium(
        meta.symbol as "SOL" | "USDC",
        chart ? medianWorstDrop72h(chart.prices) : 0,
      ),
    [meta.symbol, chart],
  );
  const entered = Math.floor(Number(amount));
  const notional = Number.isSafeInteger(entered) && entered > 0 && entered <= 100_000_000 ? entered : 0;
  const tokenAmount =
    rate && Number.isFinite(rate) && rate > 0 && notional > 0 ? Math.floor((notional * meta.tokenScale) / rate) : 0;
  const premium = premiumAmount(tokenAmount, derivation.premiumBps);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const payUrl = issued ? `${origin}${issued.payPath}` : "";
  const blinkUrl = issued
    ? `https://dial.to/?action=solana-action:${encodeURIComponent(`${origin}/api/actions/pay/${issued.quotePda}`)}`
    : "";
  const solanaPayUrl = issued
    ? `solana:${issued.merchant}?amount=${tokenDecimalAmount(issued.tokenAmount, TOKENS[issued.mint].decimals)}&spl-token=${issued.mint}&reference=${issued.quotePda}&label=Caparra&message=${encodeURIComponent(`Caparra payment, quote ${issued.quotePda.slice(0, 8)}`)}`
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
      const params = JSON.stringify({ mint, notionalNgn: notional, bandBps, windowSeconds });
      if (!requestRef.current) {
        try {
          const stored = sessionStorage.getItem("caparra:pending-quote");
          if (stored) requestRef.current = JSON.parse(stored);
        } catch { /* The server still validates every request ID. */ }
      }
      if (requestRef.current?.params !== params) {
        const random = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
        requestRef.current = { params, quoteId: (BigInt(Date.now()) * BigInt(1_000_000) + BigInt(random)).toString() };
      }
      try { sessionStorage.setItem("caparra:pending-quote", JSON.stringify(requestRef.current)); } catch { /* Storage may be unavailable. */ }
      const res = await fetch("/api/issue-quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mint, notionalNgn: notional, bandBps, windowSeconds, quoteId: requestRef.current.quoteId }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (res.status === 400 || res.status === 409) {
          requestRef.current = null;
          try { sessionStorage.removeItem("caparra:pending-quote"); } catch { /* Storage may be unavailable. */ }
        }
        throw new Error(json.error ?? "Could not create the link");
      }
      requestRef.current = null;
      try { sessionStorage.removeItem("caparra:pending-quote"); } catch { /* Storage may be unavailable. */ }
      setIssued(json as IssuedQuote);
      // take keyboard and screen-reader users straight to the result
      requestAnimationFrame(() => doneRef.current?.focus());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the link");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Create a payment link" className="min-w-0">
      <div
        data-reveal=""
        style={{ "--rv-delay": "90ms" } as CSSProperties}
        className="rounded-3xl border border-line bg-paper p-4 sm:p-6"
      >
        <h2 className="font-display text-2xl font-semibold text-balance text-ink">
          Write the quote
        </h2>
        <p className="mt-1 text-sm text-pretty text-ink-soft">
          The merchant is paid in full at checkout. The pool only tops up later if the rate slips
          past the band. The protected quantity is the NGN value, not an exact USDC amount.
        </p>

        <form onSubmit={submit} className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={ids.amount} className="text-sm font-medium text-ink">
              Price in naira
            </label>
            <span className="mt-1 flex min-h-12 items-center rounded-xl border border-line bg-paper px-3 focus-within:border-pine focus-within:ring-2 focus-within:ring-pine/20">
              <span className="text-ink-soft" aria-hidden>₦</span>
              <input
                id={ids.amount}
                inputMode="numeric"
                autoComplete="off"
                enterKeyHint="done"
                value={amount ? Number(amount).toLocaleString("en-NG") : ""}
                onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, "").slice(0, 12))}
                aria-describedby={`${ids.amount}-help`}
                className="w-full px-2 py-2.5 text-lg tabular-nums outline-none focus-visible:outline-none"
              />
            </span>
            <p id={`${ids.amount}-help`} className="mt-1 text-sm text-ink-soft">
              The price on your tag. This is the naira value the guarantee protects.
            </p>
          </div>

          <fieldset>
            <legend className="text-sm font-medium text-ink">The buyer pays in</legend>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {CREATABLE_MINTS.map((m) => (
                <label
                  key={m}
                  className={cn(
                    "flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-pine",
                    mint === m ? "border-pine bg-pine text-paper" : "border-line bg-paper text-ink-soft hover:text-ink",
                  )}
                >
                  <input
                    type="radio"
                    name={`${uid}-token`}
                    value={m}
                    checked={mint === m}
                    onChange={() => setMint(m)}
                    className="sr-only"
                  />
                  {TOKENS[m].symbol}
                  <span className="font-normal opacity-80">{TOKENS[m].symbol === "USDC" ? "dollar coin" : "Solana"}</span>
                </label>
              ))}
            </div>
            <p className="mt-1 text-sm text-ink-soft">
              SOL moves with the market. USDC is a digital dollar, so it moves much less.
            </p>
          </fieldset>

          <div>
            <label htmlFor={ids.band} className="text-sm font-medium text-ink">
              Band: how far the rate may fall before the pool pays you
            </label>
            <select
              id={ids.band}
              value={bandBps}
              onChange={(e) => setBandBps(Number(e.target.value))}
              aria-describedby={`${ids.band}-help`}
              className="mt-1 min-h-12 w-full rounded-xl border border-line bg-paper px-3 py-2.5 focus:border-pine focus:ring-2 focus:ring-pine/20 focus-visible:outline-none"
            >
              {BANDS.map((b) => (
                <option key={b} value={b}>
                  {fmtBps(b)}
                  {b === 200 ? " (standard)" : ""}
                  {b === 10 ? " (tightest, pool steps in early)" : ""}
                </option>
              ))}
            </select>
            <p id={`${ids.band}-help`} className="mt-1 text-sm text-ink-soft">
              {notional > 0
                ? `With a ${fmtBps(bandBps)} band, if the rate falls the pool keeps this sale worth at least ₦${Math.floor(notional * (1 - bandBps / 10000)).toLocaleString("en-NG")} (for falls of up to 10%).`
                : "The smaller the band, the sooner the pool steps in."}
            </p>
          </div>

          <div>
            <label htmlFor={ids.window} className="text-sm font-medium text-ink">
              Cover window
            </label>
            <select
              id={ids.window}
              value={windowSeconds}
              onChange={(e) => setWindowSeconds(Number(e.target.value))}
              aria-describedby={`${ids.window}-help`}
              className="mt-1 min-h-12 w-full rounded-xl border border-line bg-paper px-3 py-2.5 focus:border-pine focus:ring-2 focus:ring-pine/20 focus-visible:outline-none"
            >
              {WINDOWS.map((w) => (
                <option key={w.seconds} value={w.seconds}>
                  {w.label}
                  {w.seconds === 72 * 3600 ? " (standard)" : ""}
                </option>
              ))}
            </select>
            <p id={`${ids.window}-help`} className="mt-1 text-sm text-ink-soft">
              How long the guarantee lasts after the quote is written: time to swap to naira.
            </p>
          </div>

          <div className="rounded-xl bg-cream p-4 sm:col-span-2">
            {rate ? (
              <>
                <p className="text-sm text-ink">
                  At today&apos;s rate of {fmtRate(rate)} per {meta.symbol} (live from CoinGecko), the
                  buyer pays <strong className="tabular-nums">{fmtToken(tokenAmount, meta.symbol, meta.tokenScale)}</strong>.
                  Your cover, the premium, costs{" "}
                  <strong className="tabular-nums">
                    {fmtBps(derivation.premiumBps)} ({fmtToken(premium, meta.symbol, meta.tokenScale)})
                  </strong>
                  , paid into the pool when the link is created.
                </p>
                <button
                  type="button"
                  onClick={() => setShowWorking(!showWorking)}
                  aria-expanded={showWorking}
                  className="mt-1 text-sm text-pine underline-offset-2 hover:underline"
                >
                  {showWorking ? "Hide" : "See"} how the cover price is worked out
                </button>
                {showWorking && (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-soft">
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
              <p className="text-sm text-ink-soft">Reading the live CoinGecko rate…</p>
            )}
          </div>

          {error && (
            <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger sm:col-span-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !rate || notional <= 0}
            className="min-h-12 rounded-full bg-pine px-5 py-3 font-semibold text-paper hover:bg-pine-deep disabled:opacity-50 sm:col-span-2"
          >
            {busy ? "Writing the quote onchain…" : !rate ? "Waiting for the live rate…" : "Create the payment link"}
          </button>
          <p className="text-sm text-ink-soft sm:col-span-2">
            Demo honesty: on this devnet demo the Caparra service wallet signs as the merchant and
            pays the premium from its own account, so you can watch a full quote without connecting
            anything. In production the merchant signs from their own wallet.
          </p>
        </form>

        {issued && (
          <div className="mt-6 rounded-2xl border border-pine/30 bg-pine-wash p-4" role="status">
            <h3 ref={doneRef} tabIndex={-1} className="flex items-center gap-2 font-semibold text-ink outline-none">
              <i className="fa-solid fa-link text-pine" aria-hidden />
              Your payment link is live
            </h3>
            <div className="mt-3 flex flex-col gap-4 sm:flex-row">
              {qr && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={qr}
                  alt="Solana Pay QR code for this payment link"
                  className="size-[180px] shrink-0 rounded-xl border border-line bg-paper"
                />
              )}
              <div className="min-w-0 flex-1 space-y-3 text-sm">
                <p className="text-ink">
                  The buyer pays{" "}
                  <strong className="tabular-nums">{fmtToken(issued.tokenAmount, issued.symbol, TOKENS[issued.mint].tokenScale)}</strong>{" "}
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
                <p className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
                  <Link href={issued.payPath} className="text-pine underline-offset-2 hover:underline">
                    Open the buyer view
                  </Link>
                  <a href={issued.signature ? explorerTx(issued.signature) : `https://explorer.solana.com/address/${issued.quotePda}?cluster=devnet`} target="_blank" rel="noreferrer" className="text-pine underline-offset-2 hover:underline">
                    Quote transaction
                  </a>
                  <Link href={`/receipts/${issued.quotePda}`} className="text-pine underline-offset-2 hover:underline">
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
      <span className="w-24 shrink-0 text-sm font-medium text-ink-soft">{label}</span>
      <code className="min-w-0 flex-1 truncate rounded-lg bg-paper px-2 py-2 text-sm text-ink">
        {value}
      </code>
      <button
        type="button"
        onClick={onCopy}
        aria-label={`Copy ${label}`}
        className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-paper px-3 text-sm text-ink"
      >
        <i className={copied ? "fa-solid fa-check" : "fa-regular fa-copy"} aria-hidden />{" "}
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
