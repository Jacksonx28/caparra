"use client";

import { useEffect, useState } from "react";
import { drawReceiptCard, preloadReceiptCardAssets } from "@/lib/receipt-card";
import type { QuoteJson } from "@/lib/types";

export default function ShareReceipt({ quote }: { quote: QuoteJson; inShort: string }) {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Warm only the export assets; a failed preload is retried when a button is used.
    void preloadReceiptCardAssets().catch(() => {});
  }, []);

  async function withCard(fn: (blob: Blob) => Promise<string>) {
    setBusy(true);
    setNote(null);
    try {
      const blob = await drawReceiptCard(quote);
      setNote(await fn(blob));
    } catch {
      setNote("That did not work in this browser. A screenshot still tells the story.");
    } finally {
      setBusy(false);
    }
  }

  const download = () =>
    withCard(async (blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `caparra-receipt-${quote.pubkey.slice(0, 8)}.png`;
      a.click();
      URL.revokeObjectURL(url);
      return "Saved. Send it anywhere.";
    });

  const copy = () =>
    withCard(async (blob) => {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      return "Copied. Paste it into any chat.";
    });

  const share = () =>
    withCard(async (blob) => {
      const file = new File([blob], `caparra-receipt-${quote.pubkey.slice(0, 8)}.png`, {
        type: "image/png",
      });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "Caparra receipt" });
        return "Shared.";
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      a.click();
      URL.revokeObjectURL(url);
      return "Saved. Send it anywhere.";
    });

  const btn =
    "inline-flex min-h-11 items-center gap-2 rounded-full border border-ink/25 px-5 text-sm font-semibold text-ink hover:border-ink/45 disabled:opacity-50";
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <button type="button" onClick={share} disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-pine px-5 text-sm font-semibold text-paper hover:bg-pine-deep disabled:opacity-50">
        <i className="fa-solid fa-share-nodes" aria-hidden /> Share this receipt
      </button>
      <button type="button" onClick={download} disabled={busy} className={btn}>
        <i className="fa-solid fa-download" aria-hidden /> Download card
      </button>
      <button type="button" onClick={copy} disabled={busy} className={btn}>
        <i className="fa-regular fa-copy" aria-hidden /> Copy image
      </button>
      {note && <span className="text-sm text-ink-soft">{note}</span>}
    </div>
  );
}
