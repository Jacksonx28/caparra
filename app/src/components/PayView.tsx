"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import QRCode from "qrcode";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { SendTransactionError, Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import { explorerTx, shortAddr, tokenMeta } from "@/lib/constants";
import { tokenDecimalAmount } from "@/lib/token-units";
import { fmtCountdown, fmtDateTime, fmtNgn, fmtRate, fmtToken, rateFromScaled } from "@/lib/format";
import { useChain, useNow } from "@/lib/hooks";
import type { QuoteJson } from "@/lib/types";

const WalletMultiButton = dynamic(
  () => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton),
  { ssr: false },
);

type Phase = "idle" | "paying" | "registering" | "done" | "payError" | "registerError";

export default function PayView({ initialQuote, initialNow }: { initialQuote: QuoteJson; initialNow?: number }) {
  const { data: chain } = useChain();
  const quote =
    chain?.quotes.find((q) => q.pubkey === initialQuote.pubkey) ?? initialQuote;
  const meta = tokenMeta(quote.mint);
  const { connection } = useConnection();
  const wallet = useWallet();
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [paySig, setPaySig] = useState<string | null>(quote.paymentTx);
  const [qr, setQr] = useState<string | null>(null);

  const solanaPayUrl = useMemo(() => {
    const amount = tokenDecimalAmount(quote.tokenAmount, tokenMeta(quote.mint).decimals);
    return `solana:${quote.merchant}?amount=${amount}&spl-token=${quote.mint}&reference=${quote.pubkey}&label=Caparra&message=${encodeURIComponent(`Caparra payment, quote ${quote.pubkey.slice(0, 8)}`)}`;
  }, [quote]);

  useEffect(() => {
    QRCode.toDataURL(solanaPayUrl, { width: 220, margin: 1 })
      .then(setQr)
      .catch(() => setQr(null));
  }, [solanaPayUrl]);

  const now = useNow(initialNow ?? null);
  const floorRate = rateFromScaled(quote.quoteRateScaled) * (1 - quote.bandBps / 10000);
  const windowPassed = now !== null && quote.windowEnd <= now;
  const isOpen = quote.state === "open" && !quote.paymentRegistered && !windowPassed;

  // QR/Blink payments happen outside this wallet component. Discover them by
  // their unique quote reference; the server validates the actual transfer.
  useEffect(() => {
    if (!isOpen || phase !== "idle") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function observePayment() {
      try {
        const res = await fetch("/api/register-payment", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ quotePda: quote.pubkey }),
        });
        const result = await res.json();
        if (!stopped && res.status === 200 && !result.pending) {
          setPaySig(result.paymentSignature ?? result.signature);
          try { sessionStorage.setItem(`caparra:payment:${quote.pubkey}`, result.paymentSignature ?? result.signature); } catch { /* Storage may be unavailable. */ }
          setPhase("done");
          setMessage("Paid and registered. The keeper will settle this quote when the window closes.");
          return;
        }
      } catch { /* A later poll or the keeper can recover a transient RPC failure. */ }
      if (!stopped) timer = setTimeout(observePayment, 10_000);
    }
    timer = setTimeout(observePayment, 2_000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [isOpen, phase, quote.pubkey]);

  function rememberPayment(signature: string) {
    try { sessionStorage.setItem(`caparra:payment:${quote.pubkey}`, signature); } catch { /* Storage may be unavailable. */ }
    setPaySig(signature);
  }

  async function register(signature: string) {
    setPhase("registering");
    setMessage("Payment landed. Recording it against the quote…");
    const res = await fetch("/api/register-payment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        quotePda: quote.pubkey,
        amount: quote.tokenAmount,
        signature,
      }),
    });
    const json = await res.json();
    if (!res.ok || json.pending) throw new Error(json.error ?? "Payment confirmation is pending. Retry recording the same payment.");
    setPhase("done");
    setMessage("Paid and registered. The keeper will settle this quote when the window closes.");
  }

  async function pay() {
    let pending = paySig;
    try { pending ??= sessionStorage.getItem(`caparra:payment:${quote.pubkey}`); } catch { /* Storage may be unavailable. */ }
    if (pending) {
      rememberPayment(pending);
      await register(pending).catch((err) => {
        setPhase("registerError");
        setMessage(err instanceof Error ? err.message : "Registration failed");
      });
      return;
    }
    if (!wallet.publicKey || !wallet.sendTransaction) {
      setMessage("Connect a wallet first.");
      return;
    }
    setPhase("paying");
    setMessage(null);
    let submittedSignature: string | null = null;
    try {
      // The same server builder used by Blinks reads the quote freshly,
      // rejects a closed/paid window and handles SOL wrapping and reference.
      const response = await fetch(`/api/actions/pay/${quote.pubkey}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: wallet.publicKey.toBase58() }),
      });
      const built = await response.json();
      if (!response.ok) throw new Error(built.message ?? "Could not prepare this payment.");
      const tx = Transaction.from(Uint8Array.from(atob(built.transaction), (c) => c.charCodeAt(0)));
      let signature: string;
      if (wallet.signTransaction) {
        // Persist the signature before broadcasting, so a lost send response
        // cannot turn a successful payment into a second payment on retry.
        const signed = await wallet.signTransaction(tx);
        if (!signed.signature) throw new Error("The wallet did not sign this payment.");
        signature = bs58.encode(signed.signature);
        submittedSignature = signature;
        rememberPayment(signature);
        try {
          await connection.sendRawTransaction(signed.serialize(), { skipPreflight: false, preflightCommitment: "confirmed" });
        } catch (error) {
          // A definite first-send simulation rejection was never broadcast.
          // Keep the signature for transport failures and AlreadyProcessed,
          // both of which require reconciliation instead of another payment.
          if (error instanceof SendTransactionError &&
            error.transactionError.message.startsWith("Transaction simulation failed:") &&
            !/already.*processed/i.test(error.transactionError.message)) {
            submittedSignature = null;
            setPaySig(null);
            try { sessionStorage.removeItem(`caparra:payment:${quote.pubkey}`); } catch { /* Storage may be unavailable. */ }
          }
          throw error;
        }
      } else {
        signature = await wallet.sendTransaction(tx, connection);
        submittedSignature = signature;
        rememberPayment(signature);
      }
      // Confirm by polling, which works with or without a websocket.
      const deadline = Date.now() + 60_000;
      let confirmed = false;
      while (Date.now() < deadline) {
        const { value } = await connection.getSignatureStatuses([signature]);
        const status = value[0];
        if (status?.err) {
          submittedSignature = null;
          setPaySig(null);
          try { sessionStorage.removeItem(`caparra:payment:${quote.pubkey}`); } catch { /* Storage may be unavailable. */ }
          throw new Error("The payment transaction failed onchain. No payment was made; you can try again.");
        }
        if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) {
          confirmed = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
      if (!confirmed) throw new Error("Payment confirmation is still pending. Check the transaction and retry recording this payment; do not send a second payment.");
      await register(signature);
    } catch (err) {
      if (submittedSignature) {
        setPhase("registerError");
      } else {
        setPhase("payError");
      }
      setMessage(err instanceof Error ? err.message : "Payment failed");
    }
  }

  return (
    <div className="rounded-3xl border border-line bg-paper p-4 sm:p-6">
      <p className="text-sm text-ink-soft">Payment request</p>
      <h1 className="mt-1 font-display text-4xl font-semibold tabular-nums text-balance text-ink sm:text-5xl">
        {fmtNgn(quote.notionalNgn, quote.displayScale)}
      </h1>
      <p className="mt-2 text-lg text-ink">
        You pay{" "}
        <strong className="tabular-nums">
          {fmtToken(quote.tokenAmount, meta.symbol, meta.tokenScale)}
        </strong>
        , straight to the merchant.
      </p>
      <p className="mt-2 max-w-lg text-pretty text-ink-soft">
        The money goes directly to the merchant&apos;s wallet ({shortAddr(quote.merchant, 6)});
        Caparra never holds it. The merchant&apos;s naira price is protected: if the CoinGecko rate
        slips below {fmtRate(floorRate)} before {fmtDateTime(quote.windowEnd)}, the guarantee pool
        tops the merchant up. That costs you nothing.
      </p>

      <dl className="mt-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div className="rounded-xl bg-cream p-3">
          <dt className="text-ink-soft">Rate used</dt>
          <dd className="mt-0.5 font-medium tabular-nums">{fmtRate(rateFromScaled(quote.quoteRateScaled))}</dd>
        </div>
        <div className="rounded-xl bg-cream p-3">
          <dt className="text-ink-soft">Protected down to</dt>
          <dd className="mt-0.5 font-medium tabular-nums">{fmtRate(floorRate)}</dd>
        </div>
        <div className="rounded-xl bg-cream p-3">
          <dt className="text-ink-soft">Cover ends</dt>
          <dd className="mt-0.5 font-medium tabular-nums">
            {now === null ? fmtDateTime(quote.windowEnd) : windowPassed ? `Ended ${fmtDateTime(quote.windowEnd)}` : fmtCountdown(quote.windowEnd, now)}
          </dd>
        </div>
        <div className="rounded-xl bg-cream p-3">
          <dt className="text-ink-soft">Status</dt>
          <dd className="mt-0.5 font-medium">
            {quote.paymentRegistered ? "Paid" : quote.state === "open" ? (windowPassed ? "Expired" : "Waiting for payment") : quote.state[0].toUpperCase() + quote.state.slice(1)}
          </dd>
        </div>
      </dl>

      {isOpen ? (
        <div className="mt-6 flex flex-col gap-4 sm:flex-row">
          {qr && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qr}
              alt="Solana Pay QR code for this payment"
              className="size-[180px] shrink-0 rounded-xl border border-line"
            />
          )}
          <div className="flex flex-col items-start gap-3">
            <h2 className="font-display text-xl font-semibold text-ink">How to pay</h2>
            <ol className="list-decimal space-y-1 pl-5 text-pretty text-ink-soft">
              <li>Open a Solana wallet app, such as Phantom, Solflare or Backpack.</li>
              <li>
                Scan this code, or on this phone tap{" "}
                <a href={solanaPayUrl} className="font-semibold text-pine underline underline-offset-2">
                  open in my wallet app
                </a>
                . You can also connect a wallet below.
              </li>
              <li>
                Check the amount, {fmtToken(quote.tokenAmount, meta.symbol, meta.tokenScale)}, and
                approve. The merchant is paid at once.
              </li>
            </ol>
            <p className="text-sm text-ink-soft">
              This is a devnet demo: the wallet must hold devnet {meta.symbol}, which has no real value.
            </p>
            <div className="[&_.wallet-adapter-button]:rounded-full [&_.wallet-adapter-button]:bg-ink">
              <WalletMultiButton />
            </div>
            {wallet.publicKey && (
              <button
                type="button"
                onClick={pay}
                disabled={phase === "paying" || phase === "registering" || Boolean(paySig)}
                className="min-h-12 rounded-full bg-pine px-5 py-3 font-semibold text-paper hover:bg-pine-deep disabled:opacity-50"
              >
                {phase === "paying"
                  ? "Paying…"
                  : phase === "registering"
                    ? "Recording the payment…"
                    : `Pay ${fmtToken(quote.tokenAmount, meta.symbol, meta.tokenScale)}`}
              </button>
            )}
            {phase === "registerError" && paySig && (
              <button
                type="button"
                onClick={() => register(paySig).catch((err) => { setPhase("registerError"); setMessage(err instanceof Error ? err.message : "Registration failed"); })}
                className="min-h-11 rounded-full border border-line px-5 py-2.5 text-sm font-medium text-ink"
              >
                Retry recording the payment
              </button>
            )}
            <p
              role={phase === "payError" || phase === "registerError" ? "alert" : "status"}
              className={message ? "text-sm text-ink" : "sr-only"}
            >
              {message}
            </p>
            {paySig && (
              <a href={explorerTx(paySig)} target="_blank" rel="noreferrer" className="text-sm text-pine underline-offset-2 hover:underline">
                Payment transaction
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-6 rounded-xl bg-cream p-4 text-sm text-ink">
          {windowPassed && quote.state === "open" && !quote.paymentRegistered ? (
            <p>
              This link&apos;s window has closed with no payment made. The keeper will expire the
              quote and release its cover. Ask the merchant for a fresh link if you still want to
              pay.
            </p>
          ) : quote.paymentRegistered ? (
            <p>
              This link has been paid in full. The keeper settles it when the window closes, and the{" "}
              <Link href={`/receipts/${quote.pubkey}`} className="text-pine underline-offset-2 hover:underline">
                public receipt
              </Link>{" "}
              carries both rates and the maths.
            </p>
          ) : (
            <p>
              This link is {quote.state}. See its{" "}
              <Link href={`/receipts/${quote.pubkey}`} className="text-pine underline-offset-2 hover:underline">
                public receipt
              </Link>
              .
            </p>
          )}
        </div>
      )}
      <p className="mt-4 text-sm text-ink-soft">
        Rates by CoinGecko. This is a devnet demo: amounts are devnet tokens, and the quote was
        issued by the Caparra service wallet acting as the demo merchant.
      </p>
    </div>
  );
}
