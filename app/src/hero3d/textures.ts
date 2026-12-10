// Canvas-drawn textures for the hero diorama, so the scene ships no images.
// Each surface gets a colour map and, where it has relief, a normal map
// derived from a height field drawn the same way: paper fibre, wood grain,
// painted planks, canvas weave, wax-print cloth, embossed coins, water.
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

type Ctx = CanvasRenderingContext2D;

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  return { c, g };
}

function tex(c: HTMLCanvasElement, repeat = false, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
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

/**
 * A tangent-space normal map from a grey height field (white is high).
 * Wraps at the edges, so tiling height fields give tiling normals.
 */
export function normalFromHeight(src: HTMLCanvasElement, strength = 2, repeat = true) {
  const w = src.width, h = src.height;
  const data = src.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const H = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) H[i] = data[i * 4] / 255;
  const { c, g } = canvas(w, h);
  const out = g.createImageData(w, h);
  const o = out.data;
  for (let y = 0; y < h; y++) {
    const ym = ((y - 1 + h) % h) * w, yp = ((y + 1) % h) * w, yr = y * w;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w, xp = (x + 1) % w;
      const dx = (H[yr + xp] - H[yr + xm]) * strength;
      const dy = (H[yp + x] - H[ym + x]) * strength;
      // canvas y runs down, texture v runs up: flip dy
      let nx = -dx, ny = dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const k = (yr + x) * 4;
      o[k] = (nx * 0.5 + 0.5) * 255;
      o[k + 1] = (ny * 0.5 + 0.5) * 255;
      o[k + 2] = (nz * 0.5 + 0.5) * 255;
      o[k + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  return tex(c, repeat, false);
}

// ---------- paper ----------

/** Paper fibre: a tileable colour map and its relief. */
export function paper(base = CREAM, seed = 7, size = 512, mottle = 1) {
  const col = canvas(size, size), hgt = canvas(size, size);
  const r = rng(seed);
  col.g.fillStyle = base;
  col.g.fillRect(0, 0, size, size);
  hgt.g.fillStyle = "#808080";
  hgt.g.fillRect(0, 0, size, size);
  // soft mottling, drawn with wrap-around so the tile has no seams
  for (let i = 0; i < 40; i++) {
    const x = r() * size, y = r() * size, rad = 30 + r() * 90;
    const a = (0.025 + r() * 0.03) * mottle;
    const light = r() > 0.5;
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      const grd = col.g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
      grd.addColorStop(0, light ? `rgba(255,255,255,${a})` : `rgba(150,110,50,${a})`);
      grd.addColorStop(1, "rgba(0,0,0,0)");
      col.g.fillStyle = grd;
      col.g.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
    }
  }
  for (let i = 0; i < size * 18; i++) {
    const x = r() * size, y = r() * size, v = r();
    col.g.fillStyle = v > 0.5 ? `rgba(255,255,255,${0.04 + r() * 0.06})` : `rgba(120,90,40,${0.025 + r() * 0.04})`;
    col.g.fillRect(x, y, 1 + r() * 1.5, 1 + r() * 1.5);
    const c = v > 0.5 ? 255 : 0;
    hgt.g.fillStyle = `rgba(${c},${c},${c},${0.08 + r() * 0.1})`;
    hgt.g.fillRect(x, y, 1 + r() * 2, 1 + r() * 2);
  }
  for (let i = 0; i < size * 0.7; i++) {
    const x = r() * size, y = r() * size, a = r() * Math.PI, l = 6 + r() * 26;
    const pairs: [Ctx, string][] = [[col.g, `rgba(140,105,50,${0.04 + r() * 0.05})`], [hgt.g, `rgba(255,255,255,${0.2 + r() * 0.2})`]];
    const bend = (r() - 0.5) * 6;
    for (const [g, s] of pairs) {
      g.strokeStyle = s;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + bend, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
  }
  return { map: tex(col.c, true), normal: normalFromHeight(hgt.c, 1.6), canvas: col.c };
}

/** Graph paper for the wall under the rate line: hour columns, rate rows. */
export function graphPaper() {
  const size = 512;
  const base = paper("#fbf3df", 17, size);
  const { c, g } = canvas(size, size);
  g.drawImage(base.canvas, 0, 0);
  for (let i = 0; i <= 8; i++) {
    const major = i % 4 === 0;
    g.fillStyle = major ? "rgba(31,107,69,0.30)" : "rgba(31,107,69,0.13)";
    g.fillRect(i * 64 - (major ? 1.5 : 1), 0, major ? 3 : 2, size);
    g.fillRect(0, i * 64 - (major ? 1.5 : 1), size, major ? 3 : 2);
  }
  return { map: tex(c, true), normal: base.normal };
}

// ---------- wood ----------

/** Sawn wood: long grain with knots. Tileable along the grain (v). */
export function wood(tone: [number, number, number] = [138, 92, 50], seed = 3) {
  const W = 256, Hh = 512;
  const col = canvas(W, Hh), hgt = canvas(W, Hh);
  const r = rng(seed);
  const img = col.g.createImageData(W, Hh), hm = hgt.g.createImageData(W, Hh);
  const knots = Array.from({ length: 3 }, () => [r() * W, r() * Hh, 8 + r() * 14]);
  const phase = Array.from({ length: 6 }, () => r() * Math.PI * 2);
  for (let y = 0; y < Hh; y++) {
    for (let x = 0; x < W; x++) {
      let d = x + 5 * Math.sin((y / Hh) * Math.PI * 2 * 2 + phase[0]) + 2.5 * Math.sin((y / Hh) * Math.PI * 2 * 5 + phase[1]);
      for (const [kx, ky, kr] of knots) {
        const dd = Math.hypot(x - kx, (y - ky) * 0.35);
        if (dd < kr * 3) d += (kr * 3 - dd) * 0.35 * Math.sign(x - kx);
      }
      const ring = 0.5 + 0.5 * Math.sin(d * 0.8 + Math.sin(d * 0.07 + phase[2]) * 2.2);
      const fine = 0.5 + 0.5 * Math.sin(x * 2.9 + Math.sin(y * 0.05 + phase[3]) * 3);
      const streak = 0.5 + 0.5 * Math.sin(x * 0.37 + phase[4] + Math.sin(y * 0.013 + phase[5]) * 1.5);
      const v = 0.82 + 0.09 * ring + 0.05 * fine + 0.06 * (streak - 0.5);
      const k = (y * W + x) * 4;
      img.data[k] = tone[0] * v;
      img.data[k + 1] = tone[1] * v;
      img.data[k + 2] = tone[2] * v;
      img.data[k + 3] = 255;
      const hv = 128 + 34 * (ring - 0.5) + 20 * (fine - 0.5);
      hm.data[k] = hm.data[k + 1] = hm.data[k + 2] = hv;
      hm.data[k + 3] = 255;
    }
  }
  col.g.putImageData(img, 0, 0);
  hgt.g.putImageData(hm, 0, 0);
  return { map: tex(col.c, true), normal: normalFromHeight(hgt.c, 1.2) };
}

/** Painted planks for the stall counter: pine paint worn back to wood at the edges. */
export function planks() {
  const S = 512;
  const col = canvas(S, S), hgt = canvas(S, S), rgh = canvas(S, S);
  const r = rng(31);
  const rows = 6, h = S / rows;
  hgt.g.fillStyle = "#909090";
  hgt.g.fillRect(0, 0, S, S);
  rgh.g.fillStyle = "#6e6e6e"; // paint: fairly smooth
  rgh.g.fillRect(0, 0, S, S);
  for (let i = 0; i < rows; i++) {
    const shade = 0.9 + r() * 0.16;
    col.g.fillStyle = PINE;
    col.g.fillRect(0, i * h, S, h);
    col.g.fillStyle = `rgba(255,255,255,${(shade - 1) * 0.6 + 0.04})`;
    col.g.fillRect(0, i * h, S, h);
    // brush strokes in the paint
    for (let k = 0; k < 26; k++) {
      const y = i * h + 6 + r() * (h - 12);
      const a1 = (r() - 0.5) * 6, a2 = (r() - 0.5) * 6, lw = 1 + r() * 2;
      col.g.strokeStyle = `rgba(10,40,25,${0.05 + r() * 0.08})`;
      hgt.g.strokeStyle = `rgba(255,255,255,${0.08 + r() * 0.1})`;
      for (const g of [col.g, hgt.g]) {
        g.lineWidth = lw;
        g.beginPath();
        g.moveTo(0, y);
        g.bezierCurveTo(170, y + a1, 340, y + a2, S, y);
        g.stroke();
      }
    }
    // chipped paint at the edges shows wood, which is rougher and lower
    for (let k = 0; k < 28; k++) {
      const y = i * h + (r() < 0.5 ? r() * 8 : h - r() * 8);
      const x = r() * S, w = 3 + r() * 22, hh = 1 + r() * 3;
      col.g.fillStyle = `rgba(150,112,70,${0.45 + r() * 0.3})`;
      col.g.fillRect(x, y, w, hh);
      hgt.g.fillStyle = "rgba(40,40,40,0.8)";
      hgt.g.fillRect(x, y, w, hh);
      rgh.g.fillStyle = "#e0e0e0";
      rgh.g.fillRect(x, y, w, hh);
    }
    // the gap between boards
    col.g.fillStyle = "rgba(8,30,18,0.7)";
    col.g.fillRect(0, i * h, S, 3);
    hgt.g.fillStyle = "#000";
    hgt.g.fillRect(0, i * h - 1, S, 5);
  }
  return { map: tex(col.c, true), normal: normalFromHeight(hgt.c, 3), roughness: tex(rgh.c, true, false) };
}

// ---------- cloth ----------

/** Plain canvas weave, as relief only: tiles small. */
export function weave(size = 128, cell = 8) {
  const { c, g } = canvas(size, size);
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const cx = (x % cell) / cell, cy = (y % cell) / cell;
    const over = ((Math.floor(x / cell) + Math.floor(y / cell)) & 1) === 0;
    const a = over ? Math.sin(cx * Math.PI) : Math.sin(cy * Math.PI);
    const v = 90 + 140 * a * (0.85 + 0.15 * Math.sin(y * 0.9 + x * 0.3));
    const k = (y * size + x) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = v;
    img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return normalFromHeight(c, 1.4);
}

/** Striped awning cloth with a scalloped hem (alpha cut out). */
export function awning() {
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
    g.fillStyle = i % 2 ? "#f3e6c6" : "#22704a";
    g.fillRect(i * sw, 0, sw, 512);
  }
  // sun-faded top, dirt towards the hem
  const fade = g.createLinearGradient(0, 0, 0, 512);
  fade.addColorStop(0, "rgba(255,250,230,0.16)");
  fade.addColorStop(0.7, "rgba(255,250,230,0)");
  fade.addColorStop(1, "rgba(60,40,10,0.12)");
  g.fillStyle = fade;
  g.fillRect(0, 0, 1024, 512);
  const r = rng(11);
  for (let i = 0; i < 6000; i++) {
    g.fillStyle = `rgba(0,0,0,${r() * 0.05})`;
    g.fillRect(r() * 1024, r() * 512, 2, 2);
  }
  // hem stitching
  g.strokeStyle = "rgba(255,245,220,0.55)";
  g.setLineDash([7, 6]);
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, 34);
  g.lineTo(1024, 34);
  g.stroke();
  g.setLineDash([]);
  g.fillStyle = OCHRE;
  g.fillRect(0, 0, 1024, 26);
  g.restore();
  return tex(c);
}

/** Wax-print cloth for the bolts on the counter: three West African patterns. */
export function waxPrint(kind: 0 | 1 | 2, base: string, ink: string, accent: string) {
  const S = 256;
  const { c, g } = canvas(S, S);
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  if (kind === 0) {
    // concentric circles
    for (const [x, y] of [[64, 64], [192, 64], [0, 192], [128, 192], [256, 192], [0, -64], [128, -64], [256, -64], [64, 320], [192, 320]]) {
      for (let rr = 54, k = 0; rr > 6; rr -= 12, k++) {
        g.strokeStyle = k % 2 ? accent : ink;
        g.lineWidth = 6;
        g.beginPath();
        g.arc(x, y, rr, 0, Math.PI * 2);
        g.stroke();
      }
    }
  } else if (kind === 1) {
    // leaves on diagonals
    for (let y = -64; y < S + 64; y += 64) for (let x = -64; x < S + 64; x += 64) {
      g.save();
      g.translate(x + (Math.abs(y / 64) % 2) * 32, y);
      g.rotate(Math.PI / 4);
      g.fillStyle = ink;
      g.beginPath();
      g.ellipse(0, 0, 26, 11, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = accent;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(-22, 0);
      g.lineTo(22, 0);
      g.stroke();
      g.restore();
    }
  } else {
    // tie-dye (adire) squares
    for (let y = 0; y < S; y += 64) for (let x = 0; x < S; x += 64) {
      const grd = g.createRadialGradient(x + 32, y + 32, 4, x + 32, y + 32, 34);
      grd.addColorStop(0, base);
      grd.addColorStop(0.55, base);
      grd.addColorStop(0.62, ink);
      grd.addColorStop(1, ink);
      g.fillStyle = grd;
      g.fillRect(x, y, 64, 64);
      g.fillStyle = accent;
      g.beginPath();
      g.arc(x + 32, y + 32, 5, 0, Math.PI * 2);
      g.fill();
    }
  }
  const r = rng(kind + 41);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = `rgba(255,255,255,${r() * 0.06})`;
    g.fillRect(r() * S, r() * S, 1.5, 1.5);
  }
  return tex(c, true);
}

/** The end of a rolled bolt: the cloth's layers as a tight spiral. */
export function boltEnd(colour: string) {
  const S = 128;
  const { c, g } = canvas(S, S);
  g.fillStyle = colour;
  g.fillRect(0, 0, S, S);
  g.strokeStyle = "rgba(0,0,0,0.28)";
  g.lineWidth = 1.4;
  g.beginPath();
  for (let a = 0; a < Math.PI * 2 * 9; a += 0.05) {
    const rr = 6 + (a / (Math.PI * 2)) * 6.2;
    const x = S / 2 + Math.cos(a) * rr, y = S / 2 + Math.sin(a) * rr;
    if (a === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();
  g.fillStyle = "#5a4630";
  g.beginPath();
  g.arc(S / 2, S / 2, 6, 0, Math.PI * 2);
  g.fill();
  return tex(c);
}

/** Basket weave: colour and relief. */
export function basket() {
  const S = 128;
  const col = canvas(S, S), hgt = canvas(S, S);
  for (let y = 0; y < S; y += 16) for (let x = 0; x < S; x += 16) {
    const horiz = ((x + y) / 16) % 2 === 0;
    const grd = horiz ? col.g.createLinearGradient(x, y, x, y + 16) : col.g.createLinearGradient(x, y, x + 16, y);
    grd.addColorStop(0, "#7d5426");
    grd.addColorStop(0.5, "#c99a5a");
    grd.addColorStop(1, "#7d5426");
    col.g.fillStyle = grd;
    col.g.fillRect(x, y, 16, 16);
    const hg = horiz ? hgt.g.createLinearGradient(x, y, x, y + 16) : hgt.g.createLinearGradient(x, y, x + 16, y);
    hg.addColorStop(0, "#202020");
    hg.addColorStop(0.5, "#ffffff");
    hg.addColorStop(1, "#202020");
    hgt.g.fillStyle = hg;
    hgt.g.fillRect(x, y, 16, 16);
  }
  return { map: tex(col.c, true), normal: normalFromHeight(hgt.c, 2.5) };
}

// ---------- coins ----------

/** One face of a SOL coin: enamel with three slanted bars, raised in relief. */
export function coinFace(f: Fonts) {
  const S = 256;
  const col = canvas(S, S), hgt = canvas(S, S);
  col.g.fillStyle = "#d9b24a";
  col.g.fillRect(0, 0, S, S);
  col.g.fillStyle = "#1a1f2a";
  col.g.beginPath();
  col.g.arc(128, 128, 100, 0, Math.PI * 2);
  col.g.fill();
  // height: the rim and the bars stand proud of the enamel
  hgt.g.fillStyle = "#c8c8c8";
  hgt.g.fillRect(0, 0, S, S);
  hgt.g.fillStyle = "#505050";
  hgt.g.beginPath();
  hgt.g.arc(128, 128, 100, 0, Math.PI * 2);
  hgt.g.fill();
  hgt.g.strokeStyle = "#ffffff";
  hgt.g.lineWidth = 6;
  hgt.g.beginPath();
  hgt.g.arc(128, 128, 112, 0, Math.PI * 2);
  hgt.g.stroke();
  const bars = ["#5be3b0", "#9fd9c0", "#c7a6ff"];
  for (let i = 0; i < 3; i++) {
    const pairs: [Ctx, string][] = [[col.g, bars[i]], [hgt.g, "#f0f0f0"]];
    for (const [g, fill] of pairs) {
      g.save();
      g.translate(128, 80 + i * 38);
      g.transform(1, 0, i === 1 ? 0.35 : -0.35, 1, 0, 0);
      g.fillStyle = fill;
      g.fillRect(-50, -10, 100, 20);
      g.restore();
    }
  }
  const pairs: [Ctx, string][] = [[col.g, "#e9dfc6"], [hgt.g, "#e0e0e0"]];
  for (const [g, fill] of pairs) {
    g.fillStyle = fill;
    g.font = `700 24px ${f.mono}`;
    g.textAlign = "center";
    g.fillText("SOL", 128, 214);
  }
  return { map: tex(col.c), normal: normalFromHeight(hgt.c, 3, false) };
}

/** The milled edge of a coin, as relief: fine vertical grooves. */
export function milledEdge() {
  const { c, g } = canvas(256, 8);
  for (let x = 0; x < 256; x++) {
    const v = 128 + 120 * Math.sin((x / 256) * Math.PI * 2 * 64);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(x, 0, 1, 8);
  }
  return normalFromHeight(c, 2.5);
}

// ---------- water ----------

/** Tileable ripples for the pool's surface, as a normal map. */
export function ripples() {
  const S = 256;
  const { c, g } = canvas(S, S);
  const img = g.createImageData(S, S);
  const r = rng(3);
  const waves = Array.from({ length: 9 }, () => ({
    kx: Math.round((r() - 0.5) * 10),
    ky: Math.round((r() - 0.5) * 10) || 1,
    ph: r() * Math.PI * 2,
    a: 0.4 + r() * 0.6,
  }));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let h = 0;
    for (const w of waves) h += w.a * Math.sin(((w.kx * x + w.ky * y) / S) * Math.PI * 2 + w.ph);
    const v = 128 + h * 22;
    const k = (y * S + x) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = v;
    img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return normalFromHeight(c, 1.2);
}

/** A soft ring, for the ripple a coin makes in the pool. */
export function ringSprite() {
  const { c, g } = canvas(128, 128);
  const grd = g.createRadialGradient(64, 64, 38, 64, 64, 62);
  grd.addColorStop(0, "rgba(255,255,255,0)");
  grd.addColorStop(0.55, "rgba(255,255,255,0.9)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return tex(c, false, false);
}

// ---------- printed things ----------

function roundRect(g: Ctx, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** The merchant's price tag: a card with a punched hole. */
export function priceTag(f: Fonts, price: string) {
  const { c, g } = canvas(640, 400);
  const base = paper(PAPER, 23, 256).canvas;
  g.save();
  roundRect(g, 8, 8, 624, 384, 36);
  g.clip();
  g.drawImage(base, 0, 0, 640, 400);
  g.restore();
  g.strokeStyle = "rgba(22,36,29,0.18)";
  g.lineWidth = 4;
  roundRect(g, 8, 8, 624, 384, 36);
  g.stroke();
  g.globalCompositeOperation = "destination-out";
  g.beginPath();
  g.arc(320, 58, 16, 0, Math.PI * 2);
  g.fill();
  g.globalCompositeOperation = "source-over";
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

/** The buyer's phone: a Solana Pay screen for the quote. */
export function phoneScreen(f: Fonts, price: string, sol: string) {
  const { c, g } = canvas(360, 740);
  g.fillStyle = "#f7f1e2";
  g.fillRect(0, 0, 360, 740);
  g.fillStyle = "rgba(22,36,29,0.55)";
  g.font = `600 20px ${f.mono}`;
  g.textAlign = "left";
  g.fillText("9:41", 28, 40);
  g.fillStyle = INK;
  g.textAlign = "center";
  g.font = `600 26px ${f.body}`;
  g.fillText("Pay the merchant", 180, 96);
  g.font = `700 64px ${f.display}`;
  g.fillText(price, 180, 168);
  g.font = `500 26px ${f.mono}`;
  g.fillStyle = PINE;
  g.fillText(sol, 180, 210);
  const r = rng(5);
  const x0 = 60, y0 = 246, n = 25, s = 240 / n;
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
  roundRect(g, 40, 566, 280, 84, 42);
  g.fill();
  g.fillStyle = "#fff";
  g.font = `600 30px ${f.body}`;
  g.fillText("Pay in full", 180, 619);
  return tex(c);
}

/** The receipt that prints at the end: the whole story in a few lines. */
export function receipt(f: Fonts, rows: [string, string][], total: [string, string]) {
  const W = 420, H = 640;
  const { c, g } = canvas(W, H);
  g.drawImage(paper("#fffdf6", 29, 256).canvas, 0, 0, W, H);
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

/** A small card with one or two lines and a soft shadow: the scene's labels. */
export function label(f: Fonts, text: string, o: LabelOpts = {}) {
  const size = o.size ?? 44;
  const pad = size * 0.55;
  const sh = Math.round(size * 0.45); // room for the shadow
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = `600 ${size}px ${f.body}`;
  const w1 = probe.measureText(text).width;
  probe.font = `500 ${size * 0.62}px ${f.mono}`;
  const w2 = o.sub ? probe.measureText(o.sub).width : 0;
  const CW = Math.ceil(Math.max(w1, w2) + pad * 2);
  const CH = Math.ceil(size * (o.sub ? 2.15 : 1.5) + pad * 0.6);
  const { c, g } = canvas(CW + sh * 2, CH + sh * 2);
  const tones = {
    ink: [INK, "#fbefd3", "rgba(251,239,211,0.72)"],
    pine: [PINE, "#fff8e8", "rgba(255,248,232,0.8)"],
    ochre: [OCHRE, "#1d1405", "rgba(29,20,5,0.72)"],
    paper: [PAPER, INK, "rgba(22,36,29,0.66)"],
  } as const;
  const tone = o.tone ?? "paper";
  const [bg, fg, fg2] = tones[tone];
  const rr = Math.min(CH / 2, size * 0.5);
  g.save();
  g.shadowColor = "rgba(40,28,8,0.28)";
  g.shadowBlur = sh * 0.8;
  g.shadowOffsetY = sh * 0.3;
  g.fillStyle = bg;
  roundRect(g, sh, sh, CW, CH, rr);
  g.fill();
  g.restore();
  if (tone === "paper") {
    g.strokeStyle = "rgba(22,36,29,0.14)";
    g.lineWidth = 2;
    roundRect(g, sh, sh, CW, CH, rr);
    g.stroke();
  }
  g.fillStyle = fg;
  g.textBaseline = "middle";
  g.font = `600 ${size}px ${f.body}`;
  g.fillText(text, sh + pad, sh + (o.sub ? CH * 0.36 : CH / 2));
  if (o.sub) {
    g.fillStyle = fg2;
    g.font = `500 ${size * 0.62}px ${f.mono}`;
    g.fillText(o.sub, sh + pad, sh + CH * 0.72);
  }
  return { texture: tex(c), aspect: c.width / c.height, frac: CH / c.height };
}

// ---------- the pool, the gap, contact shade ----------

/**
 * A calabash: tan gourd skin with a carved band below the rim. The bowl is
 * a lathe, so u runs around it and v up its profile; the band sits between
 * v0 and v1 (lathe v counts profile points, so the caller knows where).
 */
export function calabash(v0: number, v1: number) {
  const W = 1024, Hh = 512;
  const col = canvas(W, Hh), hgt = canvas(W, Hh);
  const r = rng(61);
  col.g.fillStyle = "#c4904c";
  col.g.fillRect(0, 0, W, Hh);
  hgt.g.fillStyle = "#909090";
  hgt.g.fillRect(0, 0, W, Hh);
  // skin: long soft streaks running up the gourd, darker patches, fine speckle
  for (let i = 0; i < 160; i++) {
    const x = r() * W, w = 6 + r() * 30, a = 0.04 + r() * 0.08;
    const dark = r() > 0.4;
    for (const ox of [-W, 0, W]) {
      const grd = col.g.createLinearGradient(x + ox - w, 0, x + ox + w, 0);
      const c = dark ? `rgba(110,64,22,${a})` : `rgba(240,200,140,${a})`;
      grd.addColorStop(0, "rgba(0,0,0,0)");
      grd.addColorStop(0.5, c);
      grd.addColorStop(1, "rgba(0,0,0,0)");
      col.g.fillStyle = grd;
      col.g.fillRect(x + ox - w, 0, w * 2, Hh);
    }
  }
  for (let i = 0; i < 28; i++) {
    const x = r() * W, y = r() * Hh, rad = 20 + r() * 70;
    for (const ox of [-W, 0, W]) {
      const grd = col.g.createRadialGradient(x + ox, y, 0, x + ox, y, rad);
      grd.addColorStop(0, `rgba(96,52,16,${0.08 + r() * 0.1})`);
      grd.addColorStop(1, "rgba(0,0,0,0)");
      col.g.fillStyle = grd;
      col.g.fillRect(x + ox - rad, y - rad, rad * 2, rad * 2);
    }
  }
  for (let i = 0; i < 9000; i++) {
    const x = r() * W, y = r() * Hh;
    col.g.fillStyle = `rgba(70,40,10,${r() * 0.12})`;
    col.g.fillRect(x, y, 1.5, 1.5);
    hgt.g.fillStyle = `rgba(255,255,255,${r() * 0.15})`;
    hgt.g.fillRect(x, y, 2, 2);
  }
  // the carved band: two grooves and a row of filled triangles between them
  const yTop = (1 - v1) * Hh, yBot = (1 - v0) * Hh, bh = yBot - yTop;
  const pairs: [Ctx, string, string][] = [
    [col.g, "#4a2a0e", "#6b3d14"],
    [hgt.g, "#303030", "#4a4a4a"],
  ];
  for (const [g, groove, fill] of pairs) {
    g.fillStyle = groove;
    g.fillRect(0, yTop, W, Math.max(3, bh * 0.08));
    g.fillRect(0, yBot - Math.max(3, bh * 0.08), W, Math.max(3, bh * 0.08));
    const n = 24, tw = W / n;
    g.fillStyle = fill;
    for (let i = 0; i < n; i++) {
      const x = i * tw;
      g.beginPath();
      g.moveTo(x + tw * 0.08, yBot - bh * 0.16);
      g.lineTo(x + tw * 0.5, yTop + bh * 0.16);
      g.lineTo(x + tw * 0.92, yBot - bh * 0.16);
      g.closePath();
      g.fill();
      g.beginPath();
      g.arc(x, yTop + bh * 0.3, Math.max(2, bh * 0.07), 0, Math.PI * 2);
      g.fill();
    }
  }
  return { map: tex(col.c, true), normal: normalFromHeight(hgt.c, 2.2) };
}

/** Ochre diagonal hatching on ochre-washed card: the slip under the floor. */
export function hatch() {
  const S = 256;
  const { c, g } = canvas(S, S);
  g.drawImage(paper("#f6e2b4", 43, S).canvas, 0, 0);
  g.strokeStyle = "rgba(168,111,16,0.8)";
  g.lineWidth = 7;
  for (let k = -S; k <= S * 2; k += 32) {
    g.beginPath();
    g.moveTo(k, 0);
    g.lineTo(k - S, S);
    g.stroke();
  }
  return tex(c, true);
}

/** A soft dark blot for contact shade under things that sit on the floor. */
export function blob() {
  const { c, g } = canvas(128, 128);
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(46,30,10,0.75)");
  grd.addColorStop(0.45, "rgba(46,30,10,0.38)");
  grd.addColorStop(1, "rgba(46,30,10,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return tex(c);
}
