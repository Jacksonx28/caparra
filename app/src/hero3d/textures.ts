// Canvas-drawn textures for the hero diorama, so the scene ships no images:
// paper grain, the stall's painted planks and striped awning, the price tag,
// the SOL coin face, the phone's pay screen, the receipt and the small
// labels that stand in the scene.
import * as THREE from "three";

export interface Fonts {
  display: string;
  body: string;
  mono: string;
}

export const INK = "#16241d";
export const PINE = "#1f6b45";
export const PINE_DEEP = "#14462f";
export const OCHRE = "#dc9a22";
export const OCHRE_DEEP = "#a86f10";
export const CREAM = "#fbefd3";
export const PAPER = "#fff8e8";

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  return { c, g };
}

function tex(c: HTMLCanvasElement, repeat = false, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// seeded random, so every load draws the same grain
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Paper with fibres: a tileable grain for the table and the paper parts. */
export function paperTexture(base = CREAM, seed = 7) {
  const { c, g } = canvas(512, 512);
  const r = rng(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    const v = r();
    g.fillStyle = v > 0.5 ? `rgba(255,255,255,${0.05 + r() * 0.07})` : `rgba(120,90,40,${0.03 + r() * 0.05})`;
    g.fillRect(r() * 512, r() * 512, 1 + r() * 2, 1 + r() * 2);
  }
  g.lineWidth = 1;
  for (let i = 0; i < 260; i++) {
    const x = r() * 512, y = r() * 512, a = r() * Math.PI, l = 6 + r() * 22;
    g.strokeStyle = `rgba(140,105,50,${0.04 + r() * 0.05})`;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (r() - 0.5) * 6, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  return tex(c, true);
}

/** Painted planks for the stall counter: pine paint worn back to wood at the edges. */
export function plankTexture() {
  const { c, g } = canvas(512, 512);
  const r = rng(31);
  const rows = 6, h = 512 / rows;
  for (let i = 0; i < rows; i++) {
    const shade = 0.9 + r() * 0.16;
    g.fillStyle = PINE;
    g.fillRect(0, i * h, 512, h);
    g.fillStyle = `rgba(255,255,255,${(shade - 1) * 0.6 + 0.04})`;
    g.fillRect(0, i * h, 512, h);
    // worn paint
    for (let k = 0; k < 70; k++) {
      g.fillStyle = `rgba(196,150,90,${0.12 + r() * 0.25})`;
      const y = i * h + (r() < 0.5 ? r() * 8 : h - r() * 8);
      g.fillRect(r() * 512, y, 4 + r() * 30, 1 + r() * 3);
    }
    for (let k = 0; k < 18; k++) {
      g.strokeStyle = `rgba(10,40,25,${0.08 + r() * 0.1})`;
      g.beginPath();
      const y = i * h + 6 + r() * (h - 12);
      g.moveTo(0, y);
      g.bezierCurveTo(170, y + (r() - 0.5) * 6, 340, y + (r() - 0.5) * 6, 512, y);
      g.stroke();
    }
    g.fillStyle = "rgba(8,30,18,0.55)";
    g.fillRect(0, i * h, 512, 3);
  }
  return tex(c, true);
}

/** Striped awning cloth with a scalloped hem (alpha cut out). */
export function awningTexture() {
  const { c, g } = canvas(1024, 512);
  const stripes = 10, sw = 1024 / stripes;
  const hem = 420;
  g.save();
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(1024, 0);
  g.lineTo(1024, hem);
  for (let i = stripes; i > 0; i--) {
    const x0 = i * sw, x1 = (i - 1) * sw;
    g.quadraticCurveTo((x0 + x1) / 2, hem + 140, x1, hem);
  }
  g.closePath();
  g.clip();
  for (let i = 0; i < stripes; i++) {
    g.fillStyle = i % 2 ? CREAM : PINE;
    g.fillRect(i * sw, 0, sw, 512);
  }
  const r = rng(11);
  for (let i = 0; i < 4000; i++) {
    g.fillStyle = `rgba(0,0,0,${r() * 0.05})`;
    g.fillRect(r() * 1024, r() * 512, 2, 2);
  }
  g.fillStyle = OCHRE;
  g.fillRect(0, 0, 1024, 26);
  g.restore();
  return tex(c);
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** The merchant's hand-written price tag. */
export function priceTagTexture(f: Fonts, price: string) {
  const { c, g } = canvas(640, 400);
  g.fillStyle = PAPER;
  roundRect(g, 8, 8, 624, 384, 36);
  g.fill();
  g.strokeStyle = "rgba(22,36,29,0.18)";
  g.lineWidth = 4;
  g.stroke();
  // punched hole
  g.fillStyle = "rgba(22,36,29,0.85)";
  g.beginPath();
  g.arc(320, 58, 16, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = INK;
  g.textAlign = "center";
  g.font = `600 44px ${f.body}`;
  g.fillStyle = "rgba(22,36,29,0.6)";
  g.fillText("Price", 320, 140);
  g.fillStyle = INK;
  g.font = `700 132px ${f.display}`;
  g.fillText(price, 320, 270);
  g.fillStyle = OCHRE;
  g.fillRect(150, 312, 340, 16);
  return tex(c);
}

/** One face of a SOL coin: dark enamel, three slanted bars, a milled rim. */
export function coinTexture(f: Fonts) {
  const { c, g } = canvas(256, 256);
  g.fillStyle = "#d9b24a";
  g.beginPath();
  g.arc(128, 128, 128, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#1a1f2a";
  g.beginPath();
  g.arc(128, 128, 104, 0, Math.PI * 2);
  g.fill();
  const bars = ["#5be3b0", "#9fd9c0", "#c7a6ff"];
  for (let i = 0; i < 3; i++) {
    g.save();
    g.translate(128, 78 + i * 40);
    g.transform(1, 0, i === 1 ? 0.35 : -0.35, 1, 0, 0);
    g.fillStyle = bars[i];
    g.fillRect(-52, -10, 104, 20);
    g.restore();
  }
  g.fillStyle = "#e9dfc6";
  g.font = `700 26px ${f.mono}`;
  g.textAlign = "center";
  g.fillText("SOL", 128, 222);
  return tex(c);
}

/** The buyer's phone: a Solana Pay screen for the quote. */
export function phoneTexture(f: Fonts, price: string, sol: string) {
  const { c, g } = canvas(360, 740);
  g.fillStyle = "#f7f1e2";
  g.fillRect(0, 0, 360, 740);
  g.fillStyle = INK;
  g.textAlign = "center";
  g.font = `600 26px ${f.body}`;
  g.fillText("Pay the merchant", 180, 86);
  g.font = `700 64px ${f.display}`;
  g.fillText(price, 180, 160);
  g.font = `500 26px ${f.mono}`;
  g.fillStyle = PINE;
  g.fillText(sol, 180, 202);
  // QR
  const r = rng(5);
  const x0 = 60, y0 = 240, n = 25, s = 240 / n;
  g.fillStyle = "#fff";
  g.fillRect(x0 - 10, y0 - 10, 260, 260);
  g.fillStyle = INK;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (r() > 0.52) g.fillRect(x0 + i * s, y0 + j * s, s, s);
  for (const [a, b] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
    g.fillStyle = INK;
    g.fillRect(x0 + a * s, y0 + b * s, 7 * s, 7 * s);
    g.fillStyle = "#fff";
    g.fillRect(x0 + (a + 1) * s, y0 + (b + 1) * s, 5 * s, 5 * s);
    g.fillStyle = INK;
    g.fillRect(x0 + (a + 2) * s, y0 + (b + 2) * s, 3 * s, 3 * s);
  }
  g.fillStyle = PINE;
  roundRect(g, 40, 560, 280, 84, 42);
  g.fill();
  g.fillStyle = "#fff";
  g.font = `600 30px ${f.body}`;
  g.fillText("Pay in full", 180, 613);
  return tex(c);
}

/** The receipt that prints at the end: the whole story in five lines. */
export function receiptTexture(f: Fonts, rows: [string, string][], total: [string, string]) {
  const W = 420, H = 640;
  const { c, g } = canvas(W, H);
  g.fillStyle = "#fffdf6";
  g.fillRect(0, 0, W, H);
  // torn bottom edge
  g.globalCompositeOperation = "destination-out";
  for (let x = 0; x < W; x += 20) {
    g.beginPath();
    g.moveTo(x, H);
    g.lineTo(x + 10, H - 14);
    g.lineTo(x + 20, H);
    g.fill();
  }
  g.globalCompositeOperation = "source-over";
  g.fillStyle = INK;
  g.textAlign = "center";
  g.font = `700 40px ${f.display}`;
  g.fillText("Caparra", W / 2, 70);
  g.font = `500 20px ${f.mono}`;
  g.fillStyle = "rgba(22,36,29,0.6)";
  g.fillText("public receipt", W / 2, 102);
  g.strokeStyle = "rgba(22,36,29,0.3)";
  g.setLineDash([6, 6]);
  g.beginPath();
  g.moveTo(30, 128);
  g.lineTo(W - 30, 128);
  g.stroke();
  g.setLineDash([]);
  let y = 172;
  g.font = `500 22px ${f.mono}`;
  for (const [k, v] of rows) {
    g.textAlign = "left";
    g.fillStyle = "rgba(22,36,29,0.65)";
    g.fillText(k, 30, y);
    g.textAlign = "right";
    g.fillStyle = INK;
    g.fillText(v, W - 30, y);
    y += 50;
  }
  g.fillStyle = OCHRE;
  g.fillRect(30, y - 18, W - 60, 6);
  y += 34;
  g.font = `700 24px ${f.mono}`;
  g.textAlign = "left";
  g.fillStyle = PINE_DEEP;
  g.fillText(total[0], 30, y);
  g.textAlign = "right";
  g.fillText(total[1], W - 30, y);
  return tex(c);
}

export interface LabelOpts {
  tone?: "ink" | "pine" | "ochre" | "paper";
  size?: number; // font px on the canvas
  sub?: string;
}

/** A small rounded card with one or two lines: the labels standing in the scene. */
export function labelTexture(f: Fonts, text: string, o: LabelOpts = {}) {
  const size = o.size ?? 44;
  const pad = size * 0.55;
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = `600 ${size}px ${f.body}`;
  const w1 = probe.measureText(text).width;
  probe.font = `500 ${size * 0.62}px ${f.mono}`;
  const w2 = o.sub ? probe.measureText(o.sub).width : 0;
  const W = Math.ceil(Math.max(w1, w2) + pad * 2);
  const H = Math.ceil(size * (o.sub ? 2.15 : 1.5) + pad * 0.6);
  const { c, g } = canvas(W, H);
  const tones = {
    ink: [INK, "#fbefd3", "rgba(251,239,211,0.7)"],
    pine: [PINE, "#fff8e8", "rgba(255,248,232,0.78)"],
    ochre: [OCHRE, "#1d1405", "rgba(29,20,5,0.7)"],
    paper: [PAPER, INK, "rgba(22,36,29,0.62)"],
  } as const;
  const [bg, fg, fg2] = tones[o.tone ?? "paper"];
  g.fillStyle = bg;
  roundRect(g, 0, 0, W, H, Math.min(H / 2, size * 0.5));
  g.fill();
  if ((o.tone ?? "paper") === "paper") {
    g.strokeStyle = "rgba(22,36,29,0.16)";
    g.lineWidth = 3;
    g.stroke();
  }
  g.fillStyle = fg;
  g.textBaseline = "middle";
  g.font = `600 ${size}px ${f.body}`;
  g.fillText(text, pad, o.sub ? H * 0.36 : H / 2);
  if (o.sub) {
    g.fillStyle = fg2;
    g.font = `500 ${size * 0.62}px ${f.mono}`;
    g.fillText(o.sub, pad, H * 0.72);
  }
  const t = tex(c);
  return { texture: t, aspect: W / H };
}

/** Soft round shadow / glow sprite. */
export function softDot() {
  const { c, g } = canvas(128, 128);
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return tex(c, false, false);
}

/** Ripples for the pool's water surface (used as a bump map). */
export function rippleTexture() {
  const { c, g } = canvas(256, 256);
  g.fillStyle = "#808080";
  g.fillRect(0, 0, 256, 256);
  const r = rng(3);
  for (let i = 0; i < 40; i++) {
    const x = r() * 256, y = r() * 256, rad = 10 + r() * 50;
    g.strokeStyle = `rgba(255,255,255,${0.08 + r() * 0.12})`;
    g.lineWidth = 2 + r() * 4;
    g.beginPath();
    g.ellipse(x, y, rad, rad * 0.8, 0, 0, Math.PI * 2);
    g.stroke();
  }
  return tex(c, true, false);
}

/** Graph paper for the wall under the rate line: hour columns, rate rows. */
export function graphTexture() {
  const { c, g } = canvas(512, 512);
  g.fillStyle = "#fbf3df";
  g.fillRect(0, 0, 512, 512);
  const r = rng(17);
  for (let i = 0; i < 5000; i++) {
    g.fillStyle = `rgba(120,90,40,${r() * 0.05})`;
    g.fillRect(r() * 512, r() * 512, 2, 2);
  }
  for (let i = 0; i <= 8; i++) {
    const major = i % 4 === 0;
    g.fillStyle = major ? "rgba(31,107,69,0.28)" : "rgba(31,107,69,0.12)";
    g.fillRect(i * 64 - (major ? 1.5 : 1), 0, major ? 3 : 2, 512);
    g.fillRect(0, i * 64 - (major ? 1.5 : 1), 512, major ? 3 : 2);
  }
  return tex(c, true);
}
