"use client";

import { useState } from "react";
import { tokenMeta } from "@/lib/constants";
import { fmtBps, fmtDateTime, fmtNgn, fmtRate, fmtToken, rateFromScaled } from "@/lib/format";
import { computePayout } from "@/lib/maths";
import type { QuoteJson } from "@/lib/types";

const CREAM = "#faf6ee";
const PAPER = "#fffdf8";
const PINE = "#14201c";
const PINE_SOFT = "#2e4a3f";
const OCHRE = "#c98a1b";
const INK = "#1c2420";
const INK_SOFT = "#5a655f";
const LINE = "#e3d9c6";

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

async function drawCard(q: QuoteJson, inShort: string): Promise<Blob> {
  await document.fonts.ready;
  const meta = tokenMeta(q.mint);
  const quoteRate = rateFromScaled(q.quoteRateScaled);
  const hasSettlement = q.settlementRateScaled > 0;
  const maths = hasSettlement
    ? computePayout(q.tokenAmount, q.quoteRateScaled, q.bandBps, q.settlementRateScaled)
    : null;

  const W = 1080;
  const H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  // ground
  ctx.fillStyle = CREAM;
  ctx.fillRect(0, 0, W, H);

  // pine header band
  ctx.fillStyle = PINE;
  ctx.fillRect(0, 0, W, 210);

  // the actual Caparra mark (components/Logo.tsx paths, viewBox 16 20 60 58)
  ctx.save();
  ctx.translate(84, 46);
  ctx.scale(118 / 58, 118 / 58);
  ctx.translate(-16, -20);
  ctx.fillStyle = CREAM;
  ctx.fill(
    new Path2D(
      "M70.6 32.9 C62.5 26.6 52.4 25.2 44.9 28.6 C33.3 33.6 26.3 45.8 27.3 57.4 C28 64.2 31.8 68.9 36.3 71.6 L40 71.6 C34.8 68.6 30.8 63.4 29.9 56.8 C28.9 45.6 35.2 35 45.8 30.4 C53 27.4 62 28.4 70.4 33.4 Z",
    ),
  );
  ctx.fill(
    new Path2D(
      "M18.1 22.4 C25 23.6 33 27 39 31.2 C48 37.4 55.6 44.6 60.6 52.4 C65.6 60 69.6 68 72 74.4 C69.4 68.4 64.6 60.4 59.6 53.2 C54.6 45.6 47 38.6 38.4 32.4 C32 28 25 24.4 18.1 22.4 Z",
    ),
  );
  ctx.fillStyle = OCHRE;
  ctx.fillRect(22.8, 71.6, 54.4, 3.9);
  ctx.restore();

  ctx.fillStyle = CREAM;
  ctx.font = '600 64px "Bricolage Grotesque", sans-serif';
  ctx.fillText("Caparra", 248, 118);
  ctx.font = '400 30px "Hanken Grotesk", sans-serif';
  ctx.fillStyle = "#cfe0d6";
  ctx.fillText("The price you quote is the price you keep.", 250, 164);

  ctx.textAlign = "right";
  ctx.font = '500 28px "JetBrains Mono", monospace';
  ctx.fillStyle = OCHRE;
  ctx.fillText("RECEIPT", W - 84, 92);
  ctx.fillStyle = "#cfe0d6";
  ctx.font = '400 26px "JetBrains Mono", monospace';
  ctx.fillText(q.state.toUpperCase(), W - 84, 134);
  ctx.textAlign = "left";

  // amount
  let y = 330;
  ctx.fillStyle = INK;
  ctx.font = '600 92px "Bricolage Grotesque", sans-serif';
  ctx.fillText(`${fmtNgn(q.notionalNgn, q.displayScale)} in ${meta.symbol}`, 84, y);
  y += 56;
  ctx.font = '400 32px "Hanken Grotesk", sans-serif';
  ctx.fillStyle = INK_SOFT;
  ctx.fillText(`Guarantee window ended ${fmtDateTime(q.windowEnd)}`, 84, y);

  // in short card
  y += 48;
  ctx.font = '500 38px "Hanken Grotesk", sans-serif';
  const lines = wrap(ctx, inShort, W - 84 * 2 - 64);
  const cardH = 64 + lines.length * 52 + 36;
  ctx.fillStyle = PAPER;
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(84, y, W - 168, cardH, 28);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = PINE_SOFT;
  ctx.font = '500 26px "JetBrains Mono", monospace';
  ctx.fillText("IN SHORT", 116, y + 52);
  ctx.fillStyle = INK;
  ctx.font = '500 38px "Hanken Grotesk", sans-serif';
  lines.forEach((line, i) => ctx.fillText(line, 116, y + 112 + i * 52));
  y += cardH + 56;

  // snapshot rows
  const rows: [string, string][] = [
    ["Quoted rate", `${fmtRate(quoteRate)} per ${meta.symbol}`],
    ["Amount paid", fmtToken(q.tokenAmount, meta.symbol, meta.tokenScale)],
    ["Band", fmtBps(q.bandBps)],
    ["Floor rate", fmtRate(quoteRate * (1 - q.bandBps / 10000))],
    [
      "Premium into the pool",
      `${fmtToken(q.premiumAmount, meta.symbol, meta.tokenScale)} (${(q.premiumBps / 100).toFixed(2)}%)`,
    ],
  ];
  if (hasSettlement) {
    rows.push(["Settlement rate", `${fmtRate(rateFromScaled(q.settlementRateScaled))} per ${meta.symbol}`]);
    rows.push([
      "Pool top-up",
      maths && maths.payout > 0 ? fmtToken(maths.payout, meta.symbol, meta.tokenScale) : "None needed",
    ]);
  }
  for (const [label, value] of rows) {
    ctx.font = '400 34px "Hanken Grotesk", sans-serif';
    ctx.fillStyle = INK_SOFT;
    ctx.fillText(label, 84, y);
    ctx.textAlign = "right";
    ctx.font = '600 34px "Hanken Grotesk", sans-serif';
    ctx.fillStyle = INK;
    ctx.fillText(value, W - 84, y);
    ctx.textAlign = "left";
    y += 30;
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(84, y);
    ctx.lineTo(W - 84, y);
    ctx.stroke();
    y += 52;
  }

  // footer
  ctx.fillStyle = PINE;
  ctx.fillRect(0, H - 130, W, 130);
  ctx.fillStyle = CREAM;
  ctx.font = '600 34px "Hanken Grotesk", sans-serif';
  ctx.fillText("caparra.vercel.app", 84, H - 52);
  ctx.textAlign = "right";
  ctx.font = '400 26px "JetBrains Mono", monospace';
  ctx.fillStyle = "#cfe0d6";
  ctx.fillText(`quote ${q.pubkey.slice(0, 8)}… · rates by CoinGecko`, W - 84, H - 52);
  ctx.textAlign = "left";

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not draw the card"))), "image/png"),
  );
}

export default function ShareReceipt({ quote, inShort }: { quote: QuoteJson; inShort: string }) {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function withCard(fn: (blob: Blob) => Promise<string>) {
    setBusy(true);
    setNote(null);
    try {
      const blob = await drawCard(quote, inShort);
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
