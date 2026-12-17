"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import QRCode from "qrcode";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import DisconnectWallet from "./DisconnectWallet";
import { PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  createSyncNativeInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { UNIT, explorerTx, shortAddr, tokenMeta } from "@/lib/constants";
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
    const amount = (quote.tokenAmount / UNIT).toFixed(6);
    return `solana:${quote.merchant}?amount=${amount}&spl-token=${quote.mint}&label=Caparra&message=${encodeURIComponent(`Caparra payment, quote ${quote.pubkey.slice(0, 8)}`)}`;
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
      // SOL quotes settle in wrapped SOL, but buyers hold native SOL. Wrap
      // whatever shortfall there is inside the same transaction so paying
      // feels like paying in plain SOL.
      const isWsol = mint.equals(new PublicKey("So11111111111111111111111111111111111111112"));
      if (isWsol) {
        let wrapped = 0;
        if (buyerAtaInfo) {
          const bal = await connection.getTokenAccountBalance(buyerAta);
          wrapped = Number(bal.value.amount);
        }
        const shortfall = quote.tokenAmount - wrapped;
        if (shortfall > 0) {
          tx.add(
            SystemProgram.transfer({ fromPubkey: buyer, toPubkey: buyerAta, lamports: shortfall }),
            createSyncNativeInstruction(buyerAta),
          );
        }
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
      if (!confirmed) throw new Error("The payment did not confirm on devnet in time. Make sure your wallet is switched to devnet mode, check the transaction, then try again.");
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
    <div className="rounded-3xl border border-line bg-paper p-4 sm:p-6">
      <p className="text-sm text-ink-soft">Payment request</p>
      <h1 className="mt-1 font-display text-4xl font-semibold tabular-nums text-balance text-ink sm:text-5xl">
        {fmtNgn(quote.notionalNgn, quote.displayScale)}
      </h1>
      <p className="mt-2 text-lg text-ink">
        You pay{" "}
        <strong className="tabular-nums">
          {fmtToken(quote.tokenAmount, meta.symbol, quote.displayScale)}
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
                Check the amount, {fmtToken(quote.tokenAmount, meta.symbol, quote.displayScale)}, and
                approve. The merchant is paid at once.
              </li>
            </ol>
            <p className="text-sm text-ink-soft">
              This is a devnet demo: the wallet must hold devnet {meta.symbol}, which has no real value.
            </p>
            <div className="flex flex-wrap items-center gap-2 [&_.wallet-adapter-button]:rounded-full [&_.wallet-adapter-button]:bg-ink">
              <WalletMultiButton />
              <DisconnectWallet />
            </div>
            {wallet.publicKey && (
              <button
                type="button"
                onClick={pay}
                disabled={phase === "paying" || phase === "registering"}
                className="min-h-12 rounded-full bg-pine px-5 py-3 font-semibold text-paper hover:bg-pine-deep disabled:opacity-50"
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
