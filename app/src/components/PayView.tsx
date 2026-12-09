"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import QRCode from "qrcode";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { UNIT, explorerTx, shortAddr, tokenMeta } from "@/lib/constants";
import { fmtCountdown, fmtDateTime, fmtNgn, fmtRate, fmtToken, rateFromScaled } from "@/lib/format";
import { useChain } from "@/lib/hooks";
import type { QuoteJson } from "@/lib/types";

const WalletMultiButton = dynamic(
  () => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton),
  { ssr: false },
);

type Phase = "idle" | "paying" | "registering" | "done" | "payError" | "registerError";

export default function PayView({ initialQuote }: { initialQuote: QuoteJson }) {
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
    const amount = (quote.tokenAmount / UNIT).toFixed(6);
    return `solana:${quote.merchant}?amount=${amount}&spl-token=${quote.mint}&label=Caparra&message=${encodeURIComponent(`Caparra payment, quote ${quote.pubkey.slice(0, 8)}`)}`;
  }, [quote]);

  useEffect(() => {
    QRCode.toDataURL(solanaPayUrl, { width: 220, margin: 1 })
      .then(setQr)
      .catch(() => setQr(null));
  }, [solanaPayUrl]);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const floorRate = rateFromScaled(quote.quoteRateScaled) * (1 - quote.bandBps / 10000);
  const windowPassed = quote.windowEnd * 1000 < nowMs;
  const isOpen = quote.state === "open" && !quote.paymentRegistered && !windowPassed;

  async function register(signature: string) {
    setPhase("registering");
    setMessage("Payment landed. Recording it against the quote…");
    const res = await fetch("/api/register-payment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        quotePda: quote.pubkey,
        buyer: wallet.publicKey?.toBase58(),
        amount: quote.tokenAmount,
        signature,
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "Registration failed");
    setPhase("done");
    setMessage("Paid and registered. The keeper will settle this quote when the window closes.");
  }

  async function pay() {
    if (!wallet.publicKey || !wallet.sendTransaction) {
      setMessage("Connect a wallet first.");
      return;
    }
    setPhase("paying");
    setMessage(null);
    try {
      const buyer = wallet.publicKey;
      const mint = new PublicKey(quote.mint);
      const merchant = new PublicKey(quote.merchant);
      const buyerAta = getAssociatedTokenAddressSync(mint, buyer);
      const merchantAta = getAssociatedTokenAddressSync(mint, merchant);
      const tx = new Transaction();
      const buyerAtaInfo = await connection.getAccountInfo(buyerAta);
      if (!buyerAtaInfo) {
        tx.add(createAssociatedTokenAccountInstruction(buyer, buyerAta, buyer, mint));
      }
      tx.add(createTransferInstruction(buyerAta, merchantAta, buyer, quote.tokenAmount));
      const signature = await wallet.sendTransaction(tx, connection);
      setPaySig(signature);
      // Confirm by polling, which works with or without a websocket.
      const deadline = Date.now() + 60_000;
      let confirmed = false;
      while (Date.now() < deadline) {
        const { value } = await connection.getSignatureStatuses([signature]);
        const status = value[0];
        if (status?.err) throw new Error("The payment transaction failed onchain.");
        if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) {
          confirmed = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
      if (!confirmed) throw new Error("The payment did not confirm in time. Check the transaction before retrying.");
      await register(signature);
    } catch (err) {
      if (paySig && phase !== "done") {
        setPhase("registerError");
      } else {
        setPhase("payError");
      }
      setMessage(err instanceof Error ? err.message : "Payment failed");
    }
  }

  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6">
      <p className="text-sm text-neutral-500">Payment request</p>
      <h1 className="mt-1 text-3xl font-semibold tabular-nums text-balance text-neutral-900">
        {fmtNgn(quote.notionalNgn, quote.displayScale)}
      </h1>
      <p className="mt-2 max-w-lg text-pretty text-neutral-600">
        The merchant is paid in full at checkout:{" "}
        <strong className="tabular-nums text-neutral-900">
          {fmtToken(quote.tokenAmount, meta.symbol, quote.displayScale)}
        </strong>{" "}
        goes directly to the merchant&apos;s wallet ({shortAddr(quote.merchant, 6)}). Nothing is
        held by Caparra. If the CoinGecko rate slips below {fmtRate(floorRate)} before{" "}
        {fmtDateTime(quote.windowEnd)}, the guarantee pool tops the merchant up automatically.
      </p>

      <dl className="mt-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div className="rounded-xl bg-neutral-50 p-3">
          <dt className="text-neutral-500">Quoted rate</dt>
          <dd className="mt-0.5 font-medium tabular-nums">{fmtRate(rateFromScaled(quote.quoteRateScaled))}</dd>
        </div>
        <div className="rounded-xl bg-neutral-50 p-3">
          <dt className="text-neutral-500">Band floor</dt>
          <dd className="mt-0.5 font-medium tabular-nums">{fmtRate(floorRate)}</dd>
        </div>
        <div className="rounded-xl bg-neutral-50 p-3">
          <dt className="text-neutral-500">Window</dt>
          <dd className="mt-0.5 font-medium tabular-nums">{fmtCountdown(quote.windowEnd)}</dd>
        </div>
        <div className="rounded-xl bg-neutral-50 p-3">
          <dt className="text-neutral-500">State</dt>
          <dd className="mt-0.5 font-medium capitalize">{quote.paymentRegistered ? "paid" : quote.state}</dd>
        </div>
      </dl>

      {isOpen ? (
        <div className="mt-6 flex flex-col gap-4 sm:flex-row">
          {qr && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qr}
              alt="Solana Pay QR code for this payment"
              className="size-[180px] shrink-0 rounded-xl border border-neutral-200"
            />
          )}
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-pretty text-neutral-600">
              Scan the QR with any Solana wallet, or connect a wallet here and pay. The wallet must
              hold devnet {meta.symbol} for this demo payment.
            </p>
            <div className="[&_.wallet-adapter-button]:rounded-full [&_.wallet-adapter-button]:bg-neutral-900">
              <WalletMultiButton />
            </div>
            {wallet.publicKey && (
              <button
                type="button"
                onClick={pay}
                disabled={phase === "paying" || phase === "registering"}
                className="rounded-full bg-emerald-700 px-5 py-3 font-medium text-white disabled:opacity-50"
              >
                {phase === "paying"
                  ? "Paying…"
                  : phase === "registering"
                    ? "Recording the payment…"
                    : `Pay ${fmtToken(quote.tokenAmount, meta.symbol, quote.displayScale)}`}
              </button>
            )}
            {phase === "registerError" && paySig && (
              <button
                type="button"
                onClick={() => register(paySig).catch((err) => setMessage(err instanceof Error ? err.message : "Registration failed"))}
                className="rounded-full border border-neutral-300 px-5 py-2.5 text-sm font-medium text-neutral-800"
              >
                Retry recording the payment
              </button>
            )}
            {message && (
              <p role={phase === "payError" || phase === "registerError" ? "alert" : undefined} className="text-sm text-neutral-700">
                {message}
              </p>
            )}
            {paySig && (
              <a href={explorerTx(paySig)} target="_blank" rel="noreferrer" className="text-sm text-emerald-700 underline-offset-2 hover:underline">
                Payment transaction
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-6 rounded-xl bg-neutral-50 p-4 text-sm text-neutral-700">
          {windowPassed && quote.state === "open" && !quote.paymentRegistered ? (
            <p>
              This link&apos;s window has closed with no payment made. The keeper will expire the
              quote and release its cover. Ask the merchant for a fresh link if you still want to
              pay.
            </p>
          ) : quote.paymentRegistered ? (
            <p>
              This link has been paid in full. The keeper settles it when the window closes, and the{" "}
              <Link href={`/receipts/${quote.pubkey}`} className="text-emerald-700 underline-offset-2 hover:underline">
                public receipt
              </Link>{" "}
              carries both rates and the maths.
            </p>
          ) : (
            <p>
              This link is {quote.state}. See its{" "}
              <Link href={`/receipts/${quote.pubkey}`} className="text-emerald-700 underline-offset-2 hover:underline">
                public receipt
              </Link>
              .
            </p>
          )}
        </div>
      )}
      <p className="mt-4 text-xs text-neutral-500">
        Rates by CoinGecko. This is a devnet demo: amounts are devnet tokens, and the quote was
        issued by the Caparra service wallet acting as the demo merchant.
      </p>
    </div>
  );
}
