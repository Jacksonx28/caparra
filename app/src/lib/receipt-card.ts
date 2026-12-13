import { NETWORK, tokenMeta } from "./constants";
import { fmtDateTime, fmtNgn, fmtRate, fmtToken, rateFromScaled } from "./format";
import { computePayout } from "./maths";
import type { QuoteJson } from "./types";

const WIDTH = 1080;
const HEIGHT = 1350;
const CREAM = "#faf6ee";
const PINE = "#14201c";
const OCHRE = "#c98a1b";
const MUTED = "#56635c";
const LINE = "#d7ccba";
const DISPLAY_FONT = "Caparra Receipt Display";
const BODY_FONT = "Caparra Receipt Body";
const NAIRA_FONT = "Caparra Receipt Naira";

const FONT_FILES = [
  { family: DISPLAY_FONT, file: "receipt-display-bold.woff2", weight: "700" },
  { family: BODY_FONT, file: "receipt-body-regular.woff2", weight: "400" },
  { family: BODY_FONT, file: "receipt-body-bold.woff2", weight: "700" },
  { family: NAIRA_FONT, file: "receipt-naira-regular.woff2", weight: "400", unicodeRange: "U+20A6" },
  { family: NAIRA_FONT, file: "receipt-naira-bold.woff2", weight: "700", unicodeRange: "U+20A6" },
] as const;

const fontLoads = new Map<string, Promise<void>>();
let artworkLoad: Promise<HTMLImageElement> | undefined;

function loadFont(definition: (typeof FONT_FILES)[number]): Promise<void> {
  const existing = fontLoads.get(definition.file);
  if (existing) return existing;

  const face = new FontFace(
    definition.family,
    `url("/receipts/${definition.file}") format("woff2")`,
    {
      style: "normal",
      weight: definition.weight,
      ...("unicodeRange" in definition ? { unicodeRange: definition.unicodeRange } : {}),
    },
  );
  const loading = face.load().then((loaded) => {
    document.fonts.add(loaded);
  }).catch((error: unknown) => {
    // A failed network request must not poison later export attempts.
    fontLoads.delete(definition.file);
    throw error;
  });
  fontLoads.set(definition.file, loading);
  return loading;
}

function loadArtwork(): Promise<HTMLImageElement> {
  if (!artworkLoad) {
    artworkLoad = new Promise<HTMLImageElement>((resolve, reject) => {
      const artwork = new Image();
      artwork.decoding = "async";
      artwork.onload = () => {
        const decoded = typeof artwork.decode === "function" ? artwork.decode() : Promise.resolve();
        decoded.then(() => {
          if (!artwork.naturalWidth || !artwork.naturalHeight) {
            reject(new Error("Receipt artwork has no image dimensions"));
            return;
          }
          resolve(artwork);
        }, reject);
      };
      artwork.onerror = () => reject(new Error("Could not load receipt artwork"));
      artwork.src = "/receipts/caparra-gold.webp";
    }).catch((error: unknown) => {
      artworkLoad = undefined;
      throw error;
    });
  }
  return artworkLoad;
}

/** Load only receipt-specific assets; these font aliases never change page typography. */
export async function preloadReceiptCardAssets(): Promise<HTMLImageElement> {
  if (typeof document === "undefined" || typeof FontFace === "undefined") {
    throw new Error("Receipt export needs a browser with local font support");
  }
  const [, artwork] = await Promise.all([
    Promise.all(FONT_FILES.map(loadFont)),
    loadArtwork(),
  ]);
  return artwork;
}

export interface ReceiptCardSummary {
  title: string;
  detail: string;
  stateLabel: string;
  windowLabel: "Window ends" | "Window ended";
}

/** Presentation only: derives wording without changing payment or settlement state. */
export function receiptSummary(
  quote: QuoteJson,
  now = Date.now() / 1000,
): ReceiptCardSummary {
  const finalState = quote.state === "settled" || quote.state === "closed" || quote.state === "held";
  const ended = finalState || now >= quote.windowEnd;
  const paymentRecorded = quote.paymentRegistered || quote.state === "paid";
  const common = {
    stateLabel: quote.state === "open" && quote.paymentRegistered ? "PAID" : quote.state.toUpperCase(),
    windowLabel: ended ? "Window ended" as const : "Window ends" as const,
  };
  const summary = (title: string, detail: string): ReceiptCardSummary => ({ ...common, title, detail });

  if (quote.state === "held") {
    return summary("Settlement on hold", "The keeper’s rate checks disagree.");
  }
  if (quote.state === "closed" && !paymentRecorded) {
    return summary("Closed without payment", "No cover was used.");
  }
  if (quote.state === "open" || quote.state === "paid") {
    if (!paymentRecorded) {
      return ended
        ? summary("Window ended", "No buyer payment was registered.")
        : summary("Awaiting payment", "No buyer payment registered yet.");
    }
    return ended
      ? summary("Awaiting settlement", "The keeper checks the final rate next.")
      : summary("Payment recorded", `Guarantee runs until ${fmtDateTime(quote.windowEnd)}.`);
  }

  if (quote.settlementRateScaled <= 0) {
    return summary("No settlement recorded", "See the public receipt for transaction details.");
  }
  const maths = computePayout(
    quote.tokenAmount,
    quote.quoteRateScaled,
    quote.bandBps,
    quote.settlementRateScaled,
  );
  const meta = tokenMeta(quote.mint);
  if (quote.state === "settled" && maths.payout > 0) {
    return summary(
      "The pool topped up",
      `${fmtToken(maths.payout, meta.symbol, quote.displayScale)} paid by the pool.`,
    );
  }
  if (paymentRecorded && quote.settlementRateScaled >= maths.floorRateScaled) {
    return summary("Within the band.", "No pool top-up needed.");
  }
  if (paymentRecorded && maths.breached && maths.payout === 0) {
    return summary(
      "Below the band.",
      `Calculated pool top-up: ${fmtToken(maths.payout, meta.symbol, quote.displayScale)}.`,
    );
  }
  return summary("Settlement recorded", "See the public receipt for the pool outcome.");
}

interface TextStyle {
  size: number;
  family?: "body" | "display";
  weight?: 400 | 700;
  color?: string;
  tracking?: number;
  lineHeight?: number;
  align?: "left" | "right";
  maxWidth?: number;
  minSize?: number;
}

/** Match the chosen HTML line boxes, tracking and alignment in the canvas export. */
function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  top: number,
  style: TextStyle,
) {
  ctx.save();
  const family = style.family === "display" ? DISPLAY_FONT : BODY_FONT;
  const weight = style.weight ?? (style.family === "display" ? 700 : 400);
  const nativeTracking = Reflect.has(ctx, "letterSpacing");
  let size = style.size;
  let tracking = style.tracking ?? 0;
  const setFont = () => {
    ctx.font = `${weight} ${size}px "${family}", "${NAIRA_FONT}", sans-serif`;
    if (nativeTracking) ctx.letterSpacing = `${tracking}px`;
  };
  const measuredWidth = () => ctx.measureText(value).width +
    (nativeTracking ? 0 : tracking * Math.max(0, Array.from(value).length - 1));
  setFont();
  if (style.maxWidth) {
    const minSize = style.minSize ?? 24;
    while (size > minSize && measuredWidth() > style.maxWidth) {
      size -= 1;
      tracking = (style.tracking ?? 0) * size / style.size;
      setFont();
    }
  }

  const metrics = ctx.measureText("Mg");
  const ascent = metrics.fontBoundingBoxAscent ?? size * 0.8;
  const descent = metrics.fontBoundingBoxDescent ?? size * 0.2;
  const lineHeight = size * (style.lineHeight ?? 1.3);
  const baseline = top + (lineHeight - ascent - descent) / 2 + ascent;
  ctx.fillStyle = style.color ?? PINE;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  const width = measuredWidth();
  // Keep every digit visible even for unusually large values; never truncate a financial figure.
  const squeeze = style.maxWidth && width > style.maxWidth ? style.maxWidth / width : 1;
  const left = style.align === "right" ? x - width * squeeze : x;
  ctx.translate(left, baseline);
  ctx.scale(squeeze, 1);
  if (nativeTracking || !tracking) {
    ctx.fillText(value, 0, 0);
  } else {
    let offset = 0;
    for (const character of Array.from(value)) {
      ctx.fillText(character, offset, 0);
      offset += ctx.measureText(character).width + tracking;
    }
  }
  ctx.restore();
}

function rule(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, color = LINE, height = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, width, height);
}

function drawLogo(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  const scale = Math.min(width / 60, height / 58);
  ctx.translate(x + (width - 60 * scale) / 2, y + (height - 58 * scale) / 2);
  ctx.scale(scale, scale);
  ctx.translate(-16, -20);
  ctx.fillStyle = PINE;
  ctx.fill(new Path2D("M70.6 32.9 C62.5 26.6 52.4 25.2 44.9 28.6 C33.3 33.6 26.3 45.8 27.3 57.4 C28 64.2 31.8 68.9 36.3 71.6 L40 71.6 C34.8 68.6 30.8 63.4 29.9 56.8 C28.9 45.6 35.2 35 45.8 30.4 C53 27.4 62 28.4 70.4 33.4 Z"));
  ctx.fill(new Path2D("M18.1 22.4 C25 23.6 33 27 39 31.2 C48 37.4 55.6 44.6 60.6 52.4 C65.6 60 69.6 68 72 74.4 C69.4 68.4 64.6 60.4 59.6 53.2 C54.6 45.6 47 38.6 38.4 32.4 C32 28 25 24.4 18.1 22.4 Z"));
  ctx.fillStyle = OCHRE;
  ctx.fillRect(22.8, 71.6, 54.4, 3.9);
  ctx.restore();
}

function drawHero(ctx: CanvasRenderingContext2D, artwork: HTMLImageElement) {
  const x = 60, y = 188, width = 960, height = 362;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 14);
  ctx.clip();
  ctx.fillStyle = PINE;
  ctx.fillRect(x, y, width, height);
  const scale = Math.max(width / artwork.naturalWidth, height / artwork.naturalHeight);
  const cropWidth = width / scale;
  const cropHeight = height / scale;
  ctx.drawImage(
    artwork,
    (artwork.naturalWidth - cropWidth) / 2,
    (artwork.naturalHeight - cropHeight) / 2,
    cropWidth,
    cropHeight,
    x,
    y,
    width,
    height,
  );
  const shade = ctx.createLinearGradient(x, y, x + 570, y);
  shade.addColorStop(0, PINE);
  shade.addColorStop(0.63, "rgba(20,32,28,0.90)");
  shade.addColorStop(1, "rgba(20,32,28,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(x, y, 570, height);
  ctx.restore();
}

function field(
  ctx: CanvasRenderingContext2D,
  label: string,
  value: string,
  x: number,
  top: number,
  small = false,
) {
  text(ctx, label, x, top, { size: 25, color: MUTED, maxWidth: 430 });
  text(ctx, value, x, top + 43, {
    size: small ? 31 : 34,
    family: "display",
    lineHeight: 1.25,
    tracking: small ? -0.75 : -0.8,
    maxWidth: 430,
  });
  rule(ctx, x, top + 103, 430);
}

/** The single PNG renderer used by download, copy and native share. */
export async function drawReceiptCard(quote: QuoteJson): Promise<Blob> {
  const artwork = await preloadReceiptCardAssets();
  const meta = tokenMeta(quote.mint);
  const quoteRate = rateFromScaled(quote.quoteRateScaled);
  const summary = receiptSummary(quote);
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot draw a receipt card");

  ctx.fillStyle = CREAM;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  drawLogo(ctx, 60, 60, 65, 63);
  text(ctx, "Caparra", 145, 63, { size: 46, family: "display", tracking: -1.9, lineHeight: 1.18 });
  text(ctx, "RECEIPT", 1020, 62, { size: 26, weight: 700, tracking: 2.5, align: "right" });
  text(ctx, `${NETWORK.toUpperCase()} · DESIGN PREVIEW`, 1020, 102, {
    size: 24, color: MUTED, align: "right", lineHeight: 1.25, maxWidth: 392,
  });
  rule(ctx, 60, 155, 960);

  drawHero(ctx, artwork);
  text(ctx, "QUOTED VALUE", 98, 224, { size: 25, color: "#e1e8df", tracking: 2.5 });
  text(ctx, fmtNgn(quote.notionalNgn, quote.displayScale), 94, 277, {
    size: 96, minSize: 36, family: "display", color: CREAM, tracking: -5, lineHeight: 1.12, maxWidth: 530,
  });
  const assetLabel = `${meta.symbol} receipt`;
  text(ctx, assetLabel, 98, 403, { size: 30, color: CREAM, maxWidth: 185, minSize: 24 });
  // The standard SOL label keeps the approved spacing; longer symbols get room before the state.
  const stateX = meta.symbol.length <= 3 ? 309 : 344;
  rule(ctx, stateX - 23, 409, 1, "#78917f", 25);
  text(ctx, summary.stateLabel, stateX, 406, { size: 25, weight: 700, color: "#e2e9de", tracking: 2, maxWidth: 260 });
  text(ctx, `Quote ${quote.pubkey.slice(0, 8)}…`, 98, 481, { size: 24, color: "#d2dccf", maxWidth: 500 });

  text(ctx, "THE OUTCOME", 60, 593, { size: 24, weight: 700, color: "#526955", tracking: 2 });
  text(ctx, summary.title, 60, 636, { size: 46, family: "display", tracking: -1.7, lineHeight: 1.2, maxWidth: 960 });
  text(ctx, summary.detail, 60, 700, { size: 30, color: MUTED, lineHeight: 1.35, maxWidth: 960, minSize: 24 });
  rule(ctx, 60, 761, 960);

  field(ctx, "Quoted rate", `${fmtRate(quoteRate)} / ${meta.symbol}`, 60, 793, true);
  field(ctx, "Floor rate", fmtRate(quoteRate * (1 - quote.bandBps / 10000)), 590, 793);
  field(ctx, "Amount shown", fmtToken(quote.tokenAmount, meta.symbol, quote.displayScale), 60, 915);
  field(ctx, "Pool premium", `${fmtToken(quote.premiumAmount, meta.symbol, quote.displayScale)} (${(quote.premiumBps / 100).toFixed(2)}%)`, 590, 915, true);
  field(ctx, "Protection band", `${(quote.bandBps / 100).toFixed(2)}%`, 60, 1037);
  field(ctx, "Settlement rate", quote.settlementRateScaled > 0
    ? `${fmtRate(rateFromScaled(quote.settlementRateScaled))} / ${meta.symbol}`
    : "Not recorded", 590, 1037, true);

  text(ctx, summary.windowLabel, 60, 1171, { size: 25, color: MUTED });
  text(ctx, fmtDateTime(quote.windowEnd).replace(", ", " · "), 1020, 1171, {
    size: 26, align: "right", maxWidth: 520,
  });
  rule(ctx, 60, 1226, 960, OCHRE, 2);
  drawLogo(ctx, 60, 1253, 38, 37);
  text(ctx, "caparra.vercel.app", 117, 1257, { size: 27, family: "display", tracking: -0.6, lineHeight: 1.2 });
  text(ctx, "Rates by CoinGecko", 1020, 1258, { size: 25, color: MUTED, align: "right", lineHeight: 1.2 });

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not draw the receipt card")), "image/png"),
  );
}
