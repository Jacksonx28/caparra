// Caparra: the hero film, rendered with three.js.
// A handmade diorama, photographed. On a cream paper sweep sits a market
// stall with a naira price tag. Beside it the real SOL/NGN week stands up
// as a lacquered green line on a paper wall, and the ochre floor of the
// merchant's band runs in front of it (the bar from the logo). The
// guarantee pool is a calabash of water. Scrolling plays one quote through
// six steps: the quote, the payment, the keeper's watch (two loupes), the
// slip, the top-up arc from the pool back to the stall (the logo's catching
// arc), and the receipt. Every figure is the worked example in
// lib/heroStory.ts.
//
// The photographic look comes from a small pipeline: a multisampled HDR
// render, ground-truth ambient occlusion (high tier), a depth-of-field
// gather whose focus follows the subject, film tone mapping, vignette and
// grain. Things move like things: the awning breathes in the wind, the tag
// and the bulb swing on their strings, the cash box gives when coins drop
// in, and coins splash into the calabash. Quality drops a tier by itself
// when frames run slow.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { HERO_STORY as S, naira, solAmt, dayShort, STORY_BAND_BPS } from "@/lib/heroStory";
import * as T from "./textures";
import { FILM_AT } from "./timeline";

/** Where each step starts on the scroll (0 to 1). Shared with the cards. */
/** where each of the six steps starts on the film's own progress (see timeline.ts) */
export const STEP_AT = FILM_AT;

export type Quality = "high" | "medium" | "low";

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a), 0, 1);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);
const outCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const inCubic = (t: number) => t * t * t;
const outBack = (t: number) => {
  const c = 1.7;
  return t >= 1 ? 1 : 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};

// ---------- world layout ----------
const KX = 0.2; // x per hour
const PRE_H = 14; // hours of history shown before the quote
const POST_H = 84; // hours after the quote the line reaches
const WIN_X = 72 * KX; // window close
const STALL = new THREE.Vector3(-5.2, 0, 1.5);
const TOP_Y = 1.235; // the counter's top surface
const TILL = new THREE.Vector3(-4.15, TOP_Y, 1.55);
const POOL = new THREE.Vector3(7.6, 0, 3.6);
const BEAM_Z = 0.62;
// the calabash: outer radius, height, wall, inner floor, lift off its ring
const BOWL_R = 1.72, BOWL_H = 0.92, BOWL_T = 0.07, BOWL_BOT = 0.07, BOWL_LIFT = 0.08;
const WATER_Y = 0.6; // water level inside the bowl, before the story
// the paper wall's gentle wave; the line rides its top edge
const wave = (x: number) => 0.035 * Math.sin(x * 1.1 + 0.6) + 0.014 * Math.sin(x * 3.3 + 1.7);

interface TierSpec {
  budget: number; // most pixels rendered per frame
  dprCap: number;
  msaa: number;
  ao: boolean;
  dof: number; // depth-of-field sample spacing; 0 turns it off
  shadow: number;
  glass: boolean; // real refraction for water and lenses
}
const TIERS: Record<Quality, TierSpec> = {
  high: { budget: 2.7e6, dprCap: 2, msaa: 4, ao: true, dof: 0.85, shadow: 2048, glass: true },
  medium: { budget: 1.5e6, dprCap: 1.5, msaa: 4, ao: false, dof: 1.35, shadow: 2048, glass: false },
  low: { budget: 0.85e6, dprCap: 1.25, msaa: 2, ao: false, dof: 0, shadow: 1024, glass: false },
};
const DOWN: Record<Quality, Quality> = { high: "medium", medium: "low", low: "low" };

/** A first guess at what the device can draw, from what it says about itself. */
export function pickQuality(): Quality {
  if (typeof navigator === "undefined") return "medium";
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return "low";
  const mem = nav.deviceMemory ?? 8;
  const cores = nav.hardwareConcurrency ?? 8;
  const small = Math.min(screen.width || 9999, screen.height || 9999) < 700;
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  if (mem <= 2 || cores <= 2) return "low";
  if (small || coarse || mem <= 4 || cores <= 4) return "medium";
  return "high";
}

export interface Region { x0: number; y0: number; x1: number; y1: number }
export interface HeroOptions {
  onFrame?: (p: number) => void;
  quality?: Quality;
  /** drop a tier when frames run slow (default on, off when quality is given) */
  adaptive?: boolean;
  dprCap?: number;
  /** most pixels per frame, overriding the tier's budget (for stills) */
  pixelBudget?: number;
  /** film grain strength, 0 to 1 (default 1) */
  grain?: number;
}
export interface Hero {
  setProgress(p: number): void;
  jump(p: number): void;
  setActive(on: boolean): void;
  resize(w: number, h: number): void;
  setRegion(r: Region | null): void;
  /** one finished frame at p, everything at rest */
  still(p: number): void;
  /** recording: ignore scroll and stop the loop until released */
  hold(on: boolean): void;
  /** recording: the frame at progress p and film time t (seconds); call in time order.
   *  draw false only steps the motion, so a worker can catch up to its first frame. */
  capture(p: number, t: number, draw?: boolean): void;
  quality(): Quality;
  info(): { calls: number; triangles: number; quality: Quality; pixels: number };
  dispose(): void;
}

// A tube whose radius follows rFn(t): the calligraphic stroke of the logo.
function taperTube(curve: THREE.Curve<THREE.Vector3>, segs: number, radial: number, rFn: (t: number) => number) {
  const frames = curve.computeFrenetFrames(segs, false);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const P = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, P);
    const r = rFn(t);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const s = Math.sin(a), c = -Math.cos(a);
      N.set(0, 0, 0).addScaledVector(frames.normals[i], c).addScaledVector(frames.binormals[i], s).normalize();
      nor.push(N.x, N.y, N.z);
      pos.push(P.x + r * N.x, P.y + r * N.y, P.z + r * N.z);
      uv.push(t * 40, j / radial);
    }
  }
  for (let i = 0; i < segs; i++)
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = (i + 1) * (radial + 1) + j;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return { geo: g, perSeg: radial * 6, segs };
}

// The studio sweep: floor running back into a curve and up a wall, so the
// diorama sits in a photographer's cove instead of on an endless plane.
function sweepGeometry() {
  // wide enough that its ends stay in the fog even in the widest framing
  const X0 = -170, X1 = 180, ZF = 40, ZC = -9, RC = 10, TOP = 60;
  const prof: [number, number][] = [];
  for (let z = ZF; z > ZC; z -= 2) prof.push([z, 0]);
  for (let i = 0; i <= 18; i++) {
    const a = (i / 18) * (Math.PI / 2);
    prof.push([ZC - RC * Math.sin(a), RC - RC * Math.cos(a)]);
  }
  for (let y = RC + 5; y <= TOP; y += 5) prof.push([ZC - RC, y]);
  const XS = 70;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let s = 0;
  for (let j = 0; j < prof.length; j++) {
    if (j > 0) s += Math.hypot(prof[j][0] - prof[j - 1][0], prof[j][1] - prof[j - 1][1]);
    for (let i = 0; i <= XS; i++) {
      const x = X0 + ((X1 - X0) * i) / XS;
      pos.push(x, prof[j][1], prof[j][0]);
      uv.push(x / 5, -s / 5);
    }
  }
  for (let j = 0; j < prof.length - 1; j++)
    for (let i = 0; i < XS; i++) {
      const a = j * (XS + 1) + i, b = a + XS + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// A warm studio for reflections and soft fill: a dim room, a big softbox up
// and to the left (where the key light comes from), a window strip, a cool
// fill on the right and a bounce overhead.
function studio(): THREE.Scene {
  const s = new THREE.Scene();
  const geo = new THREE.SphereGeometry(60, 48, 24);
  const p = geo.attributes.position;
  const top = new THREE.Color("#f4efe6").multiplyScalar(0.8);
  const mid = new THREE.Color("#dcd3c2").multiplyScalar(0.5);
  const bot = new THREE.Color("#c7b89c").multiplyScalar(0.42);
  const c = new THREE.Color();
  const col: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / 60;
    if (y > 0) c.copy(mid).lerp(top, Math.pow(y, 0.7));
    else c.copy(mid).lerp(bot, Math.pow(-y, 0.5));
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  s.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = (w: number, h: number, at: [number, number, number], hex: string, k: number) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), side: THREE.DoubleSide }),
    );
    m.position.set(...at);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel(26, 16, [-24, 30, 22], "#fff0dc", 4.5);
  panel(8, 26, [-44, 12, -4], "#fff0d8", 2.0);
  panel(20, 12, [38, 16, 18], "#e4ecff", 1.0);
  panel(34, 34, [0, 52, 0], "#fff6e6", 1.3);
  return s;
}

class Spring {
  x = 0;
  v = 0;
  k: number;
  c: number;
  constructor(k: number, c: number) {
    this.k = k;
    this.c = c;
  }
  step(dt: number, f = 0) {
    this.v += (-this.k * this.x - this.c * this.v + f) * dt;
    this.x += this.v * dt;
  }
  reset() {
    this.x = 0;
    this.v = 0;
  }
}

function fontsFromPage(): T.Fonts {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string, f: string) => cs.getPropertyValue(n).trim() || f;
  // the naira sign comes from its own faces (naira-sign.css): the body and
  // figure fonts do not have one
  return {
    display: v("--font-display", "Georgia, serif"),
    body: `"Naira Sans", ${v("--font-body", "system-ui, sans-serif")}`,
    mono: `"Naira Mono", ${v("--font-figures", "ui-monospace, monospace")}`,
  };
}

// The last pass: depth of field (a golden-angle gather that lets blurred
// foreground spill over sharp background and keeps sharp foreground from
// bleeding), then film tone mapping, lens vignette and grain.
const FINAL_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FINAL_FRAG = /* glsl */ `
#include <packing>
#include <tonemapping_pars_fragment>
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uRes;
uniform float uNear;
uniform float uFar;
uniform float uFocus;
uniform float uAperture;
uniform float uMaxBlur;
uniform float uRadScale;
uniform float uTime;
uniform float uGrain;
uniform float uVignette;
varying vec2 vUv;

float viewDist(vec2 uv) {
  return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar);
}
float blurSize(float z) {
  return clamp(uAperture * abs(1.0 - uFocus / z), 0.0, uMaxBlur);
}
float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 dof(vec2 uv) {
  vec2 px = 1.0 / uRes;
  float cz = viewDist(uv);
  float cs = blurSize(cz);
  vec3 col = texture2D(tColor, uv).rgb;
  float tot = 1.0;
  float radius = uRadScale;
  float ang = ign(gl_FragCoord.xy) * 6.2831853;
  for (int i = 0; i < 200; i++) {
    if (radius >= uMaxBlur) break;
    vec2 tc = uv + vec2(cos(ang), sin(ang)) * px * radius;
    vec3 sc = texture2D(tColor, tc).rgb;
    float sz = viewDist(tc);
    float ss = blurSize(sz);
    if (sz > cz) ss = clamp(ss, 0.0, cs * 2.0);
    float m = smoothstep(radius - 0.5, radius + 0.5, ss);
    col += mix(col / tot, sc, m);
    tot += 1.0;
    ang += 2.39996323;
    radius += uRadScale / radius;
  }
  return col / tot;
}
void main() {
  vec3 c = uRadScale > 0.0 ? dof(vUv) : texture2D(tColor, vUv).rgb;
  c = NeutralToneMapping(c);
  vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  c *= 1.0 - uVignette * smoothstep(0.32, 1.05, length(q));
  vec4 o = sRGBTransferOETF(vec4(c, 1.0));
  float n = hash(gl_FragCoord.xy + fract(uTime * 13.37) * 917.0) - 0.5;
  float l = dot(o.rgb, vec3(0.299, 0.587, 0.114));
  o.rgb += n * uGrain * (0.55 + 0.45 * (1.0 - l));
  gl_FragColor = vec4(o.rgb, 1.0);
}`;

export async function createHero(canvas: HTMLCanvasElement, opts: HeroOptions = {}): Promise<Hero> {
  const onFrame = opts.onFrame ?? (() => {});
  let tier: Quality = opts.quality ?? pickQuality();
  const adaptive = opts.adaptive ?? opts.quality === undefined;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.NoToneMapping; // the final pass tone maps
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.autoClear = false;
  renderer.info.autoReset = false;
  const ext = renderer.extensions;
  const hdr = ext.has("EXT_color_buffer_float") || ext.has("EXT_color_buffer_half_float");

  const F = fontsFromPage();
  // canvas text does not ask for fonts by itself: load the faces it draws with
  try {
    const want = [`700 64px ${F.display}`, `600 40px ${F.body}`, `500 24px ${F.mono}`, `700 24px ${F.mono}`];
    // name the naira sign too, or the faces that only carry it are skipped
    await Promise.race([Promise.all(want.map((f) => document.fonts.load(f, "₦0Aa"))), new Promise((r) => setTimeout(r, 2500))]);
  } catch {
    /* draw with fallbacks */
  }

  const scene = new THREE.Scene();
  const BG = new THREE.Color("#e2d8c3");
  scene.background = BG;
  scene.fog = new THREE.Fog(BG, 22, 105);
  const labels3 = new THREE.Scene(); // labels: drawn last, sharp, over the photograph
  const camera = new THREE.PerspectiveCamera(34, 1.6, 0.3, 160);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(studio(), 0.02);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.42;

  // ---------- light: a warm key from the upper left, soft fill, a cool rim ----------
  scene.add(new THREE.HemisphereLight("#fff1d6", "#a88f62", 0.15));
  const sun = new THREE.DirectionalLight("#fff8ee", 3.7);
  sun.position.set(-9, 16, 13);
  sun.target.position.set(5, 0, 0);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -14, right: 16, top: 12, bottom: -10, near: 1, far: 50 });
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 3.5;
  scene.add(sun, sun.target);
  const pool3 = new THREE.SpotLight("#fff4e2", 0.45, 0, 0.62, 1, 0); // a soft pool of light on the sweep
  pool3.position.set(4, 19, 17);
  pool3.target.position.set(3.5, 0, -4);
  scene.add(pool3, pool3.target);
  const rim = new THREE.DirectionalLight("#dfe8ff", 0.55);
  rim.position.set(14, 9, -14);
  scene.add(rim);

  // ---------- textures and materials ----------
  const rep = (t: THREE.Texture, x: number, y: number) => {
    const c = t.clone();
    c.repeat.set(x, y);
    c.needsUpdate = true;
    return c;
  };
  // the same, turned a quarter so the grain runs along a long piece
  const repR = (t: THREE.Texture, x: number, y: number) => {
    const c = rep(t, x, y);
    c.rotation = Math.PI / 2;
    c.center.set(0.5, 0.5);
    return c;
  };
  const n2 = (k: number) => new THREE.Vector2(k, k);
  const pap = T.paper(T.CREAM, 7, 512, 0.25); // the sweep: fibre, almost no mottling, so it never shows a repeat
  const card = T.paper("#fff9ec", 9, 256);
  const graph = T.graphPaper();
  const woodPost = T.wood([150, 102, 58], 3);
  const woodLight = T.wood([214, 178, 128], 8);
  const woodDark = T.wood([118, 76, 40], 12);
  const plank = T.planks();
  const weaveN = T.weave();
  const coinT = T.coinFace(F);
  const milled = T.milledEdge();
  const rip = T.ripples();
  rip.repeat.set(2.5, 2.5);
  const bask = T.basket();
  // the bowl's profile points decide where its carved band sits (see below)
  const NO = 14;
  const bandV0 = 9 / (NO * 2 + 3), bandV1 = 13 / (NO * 2 + 3);
  const cal = T.calabash(bandV0, bandV1);

  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  const phys = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(o);
  const M = {
    sweep: std({ color: "#f3f0ea", map: pap.map, normalMap: pap.normal, normalScale: n2(0.3), roughness: 0.95 }),
    card: std({ map: card.map, normalMap: card.normal, normalScale: n2(0.4), roughness: 0.9, side: THREE.DoubleSide }),
    graph: std({ map: graph.map, normalMap: graph.normal, normalScale: n2(0.45), roughness: 0.92, side: THREE.DoubleSide }),
    lacquer: phys({ color: T.PINE, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.28 }),
    ochre: phys({ color: T.OCHRE, roughness: 0.52, clearcoat: 0.35, clearcoatRoughness: 0.4, normalMap: repR(woodDark.normal, 6, 0.3), normalScale: n2(0.3) }),
    ochreDeep: std({ color: T.OCHRE_DEEP, roughness: 0.6 }),
    enamel: phys({ color: T.INK, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.12 }),
    ink: std({ color: T.INK, roughness: 0.6 }),
    planks: std({ map: plank.map, normalMap: plank.normal, roughnessMap: plank.roughness, roughness: 1 }),
    post: std({ map: woodPost.map, normalMap: woodPost.normal, normalScale: n2(0.5), roughness: 0.78 }),
    crate: std({ map: woodLight.map, normalMap: woodLight.normal, normalScale: n2(0.35), roughness: 0.82 }),
    rail: std({ map: repR(woodDark.map, 8, 0.2), normalMap: repR(woodDark.normal, 8, 0.2), roughness: 0.7 }),
    board: std({ map: rep(woodLight.map, 1, 0.6), normalMap: rep(woodLight.normal, 1, 0.6), normalScale: n2(0.35), roughness: 0.74 }),
    brass: std({ color: "#c9a04a", roughness: 0.3, metalness: 1 }),
    coinEdge: std({ color: "#d4ac4c", roughness: 0.28, metalness: 1, normalMap: rep(milled, 2, 1), normalScale: n2(0.8) }),
    coinFace: std({ map: coinT.map, normalMap: coinT.normal, roughness: 0.3, metalness: 0.55 }),
    calabash: phys({ map: cal.map, normalMap: cal.normal, roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.5 }),
    basket: std({ map: rep(bask.map, 6, 1.5), normalMap: rep(bask.normal, 6, 1.5), roughness: 0.88, side: THREE.DoubleSide }),
    tomato: phys({ color: "#c33b26", roughness: 0.28, clearcoat: 0.7, clearcoatRoughness: 0.2 }),
    leaf: std({ color: "#3f7a32", roughness: 0.6 }),
    rope: std({ color: "#3a2c1c", roughness: 0.9 }),
    water: phys({ color: "#2e7d55", roughness: 0.05, metalness: 0, ior: 1.33, normalMap: rip, normalScale: n2(0.28) }),
    glass: phys({ color: "#ffffff", roughness: 0.02, metalness: 0, ior: 1.5, thickness: 0.15 }),
    bulb: std({ color: "#fff1d0", emissive: "#ffd28a", emissiveIntensity: 6, roughness: 0.2 }),
  };
  // water and lens glass: real refraction on the high tier, a cheaper stand-in otherwise
  function setGlass(on: boolean) {
    const w = M.water, g = M.glass;
    w.transmission = on ? 0.62 : 0;
    w.transparent = !on;
    w.opacity = on ? 1 : 0.8;
    w.color.set(on ? "#4b9a70" : "#3d8a63");
    w.thickness = on ? 0.2 : 0;
    w.attenuationColor.set("#1f6b45");
    w.attenuationDistance = on ? 1.4 : Infinity;
    g.transmission = on ? 1 : 0;
    g.transparent = !on;
    g.opacity = on ? 1 : 0.2;
    g.depthWrite = on;
    w.needsUpdate = g.needsUpdate = true;
  }

  const root = new THREE.Group();
  scene.add(root);
  const shadowy = (o: THREE.Object3D, cast = true, receive = true) => {
    o.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        c.castShadow = cast;
        c.receiveShadow = receive;
      }
    });
    return o;
  };

  // ---------- the studio sweep ----------
  const sweep = new THREE.Mesh(sweepGeometry(), M.sweep);
  sweep.receiveShadow = true;
  root.add(sweep);

  // contact shade under things standing on the floor
  const blobMat = new THREE.MeshBasicMaterial({ map: T.blob(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const blobGeo = new THREE.PlaneGeometry(1, 1);
  blobGeo.rotateX(-Math.PI / 2);
  const blob = (x: number, z: number, sx: number, sz: number, y = 0.003) => {
    const b = new THREE.Mesh(blobGeo, blobMat);
    b.position.set(x, y, z);
    b.scale.set(sx, 1, sz);
    b.renderOrder = -1;
    root.add(b);
  };

  // ---------- the rate line (real data) on its paper wall ----------
  const qi = S.quoteIndex;
  const i0 = Math.max(0, qi - PRE_H), i1 = Math.min(S.prices.length - 1, qi + POST_H);
  const slice = S.prices.slice(i0, i1 + 1);
  let lo = Infinity, hi = -Infinity;
  for (const [, r] of slice) {
    lo = Math.min(lo, r);
    hi = Math.max(hi, r);
  }
  const yOf = (r: number) => 0.9 + ((r - lo) / (hi - lo)) * 4.4;
  const xOf = (i: number) => (i - qi) * KX;
  const pts = slice.map(([, r], k) => new THREE.Vector3(xOf(i0 + k), yOf(r), wave(xOf(i0 + k))));
  const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal", 0.5);
  const quoteT = (qi - i0) / (i1 - i0); // curve parameter at the quote
  const winT = (qi + 72 - i0) / (i1 - i0);
  const rib = taperTube(curve, 520, 12, (t) => 0.08 * Math.min(1, t * 14, (1 - t) * 10 + 0.15));
  const ribbon = new THREE.Mesh(rib.geo, M.lacquer);
  ribbon.castShadow = true;
  root.add(ribbon);
  const wallPos: number[] = [], wallUv: number[] = [], wallIdx: number[] = [];
  const WS = 360, WV = 6;
  const P = new THREE.Vector3();
  for (let k = 0; k <= WS; k++) {
    curve.getPointAt(k / WS, P);
    for (let j = 0; j <= WV; j++) {
      const y = ((P.y - 0.05) * j) / WV;
      // the sheet bows a little more at the top than at its foot
      const z = wave(P.x) * (0.55 + 0.45 * (j / WV)) - 0.01;
      wallPos.push(P.x, y, z);
      wallUv.push(P.x / (KX * 48), y / 4.8);
    }
    if (k < WS)
      for (let j = 0; j < WV; j++) {
        const a = k * (WV + 1) + j, b = a + WV + 1;
        wallIdx.push(a, b, a + 1, a + 1, b, b + 1);
      }
  }
  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute("position", new THREE.Float32BufferAttribute(wallPos, 3));
  wallGeo.setAttribute("uv", new THREE.Float32BufferAttribute(wallUv, 2));
  wallGeo.setIndex(wallIdx);
  wallGeo.computeVertexNormals();
  const wall = new THREE.Mesh(wallGeo, M.graph);
  wall.castShadow = true;
  wall.receiveShadow = true;
  root.add(wall);
  // two wooden rails hold the sheet's foot
  const x0w = xOf(i0), x1w = xOf(i1), railLen = x1w - x0w;
  const rails = [-0.075, 0.075].map((z) => {
    const g = new RoundedBoxGeometry(railLen, 0.08, 0.05, 2, 0.015);
    g.translate(railLen / 2, 0.04, 0);
    const r = new THREE.Mesh(g, M.rail);
    r.position.set(x0w, 0, z + wave(0) * 0.3);
    shadowy(r);
    root.add(r);
    return r;
  });
  const growRibbon = (t: number) => {
    const c = clamp(t, 0, 1);
    ribbon.geometry.setDrawRange(0, Math.floor(c * rib.segs) * rib.perSeg);
    wall.geometry.setDrawRange(0, Math.floor(c * WS) * WV * 6);
    curve.getPointAt(Math.max(0.001, c), P);
    const k = Math.max(0.001, (P.x - x0w) / railLen);
    for (const r of rails) r.scale.x = k;
  };

  // day marks painted on the floor
  const ticks = new THREE.Group();
  for (let d = 0; d <= 3; d++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 1.3), d === 0 || d === 3 ? M.ink : M.ochreDeep);
    m.position.set(d * 24 * KX, 0.002, 1.55);
    m.receiveShadow = true;
    ticks.add(m);
  }
  root.add(ticks);

  // ---------- labels ----------
  function label(text: string, o: T.LabelOpts & { h?: number } = {}) {
    const { texture, aspect } = T.label(F, text, o);
    const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, opacity: 0, toneMapped: false });
    const s = new THREE.Sprite(mat);
    const h = o.h ?? 0.42;
    s.scale.set(h * aspect, h, 1);
    s.userData.base = s.scale.clone();
    s.visible = false;
    labels3.add(s);
    return s;
  }
  const show = (s: THREE.Sprite, v: number) => {
    (s.material as THREE.SpriteMaterial).opacity = v;
    s.visible = v > 0.01;
    const k = 0.9 + 0.1 * outBack(v);
    s.scale.set(s.userData.base.x * k, s.userData.base.y * k, 1);
  };

  const dayLabels = [0, 1, 2, 3].map((d) => {
    const t = S.quoteT + d * 24 * 3600 * 1000;
    const s = label(d === 3 ? `${dayShort(t)} · window closes` : dayShort(t), { size: 40, h: 0.34, tone: d === 3 ? "ink" : "paper" });
    s.position.set(d * 24 * KX, 0.3, 2.45);
    return s;
  });

  // ---------- the stall ----------
  const stall = new THREE.Group();
  stall.position.copy(STALL);
  const counter = new THREE.Mesh(new RoundedBoxGeometry(3.3, 1.15, 1.1, 3, 0.04), [M.planks, M.planks, M.post, M.post, M.planks, M.planks]);
  counter.position.set(0, 0.575, 0);
  const top = new THREE.Mesh(new RoundedBoxGeometry(3.55, 0.09, 1.3, 2, 0.03), M.board);
  top.position.set(0, 1.19, 0.02);
  stall.add(counter, top);
  for (const [x, z] of [[-1.62, -0.55], [1.62, -0.55], [-1.62, 0.95], [1.62, 0.95]]) {
    const h = z < 0 ? 3.4 : 2.75;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, h, 12), M.post);
    post.position.set(x, h / 2, z);
    stall.add(post);
  }
  // the awning: striped cloth from the back posts over the front, breathing in the wind
  const awGeo = new THREE.PlaneGeometry(3.7, 1.95, 24, 12);
  const awBase = Float32Array.from(awGeo.attributes.position.array as ArrayLike<number>);
  const awning = new THREE.Mesh(
    awGeo,
    phys({ map: T.awning(), normalMap: rep(weaveN, 18, 9), normalScale: n2(0.5), side: THREE.DoubleSide, alphaTest: 0.5, roughness: 0.85, sheen: 0.5, sheenRoughness: 0.7, sheenColor: new THREE.Color("#fff1d8") }),
  );
  awning.position.set(0, 3.05, 0.25);
  awning.rotation.x = -Math.PI / 2 + 0.42;
  stall.add(awning);
  function windAwning(t: number) {
    const pos = awGeo.attributes.position as THREE.BufferAttribute;
    const gust = 0.6 + 0.4 * Math.sin(t * 0.37) * Math.sin(t * 0.23 + 1);
    for (let i = 0; i < pos.count; i++) {
      const x = awBase[i * 3], y = awBase[i * 3 + 1];
      const v = (y + 0.975) / 1.95; // 0 at the hem, 1 at the back
      const hem = (1 - v) * (1 - v);
      const sag = -0.12 * Math.sin(v * Math.PI) + 0.03 * Math.sin(x * 5);
      const flap = hem * gust * (0.045 * Math.sin(t * 1.9 + x * 1.4 - y * 1.2) + 0.018 * Math.sin(t * 3.7 + x * 3.1 + y * 2.3));
      pos.setZ(i, sag + flap);
    }
    pos.needsUpdate = true;
    awGeo.computeVertexNormals();
  }
  // bolts of wax-print cloth on the counter, the stall's goods
  const bolts: [0 | 1 | 2, string, string, string][] = [
    [0, "#c2562f", "#2b160e", "#f2c14e"],
    [1, "#2a4f8a", "#f3e6c6", "#dc9a22"],
    [2, "#f3e6c6", "#2a4f8a", "#c2562f"],
    [0, "#7a2f4d", "#f3e6c6", "#5bb28a"],
    [1, "#1f6b45", "#f2c14e", "#fff8e8"],
  ];
  bolts.forEach(([kind, base, ink, accent], i) => {
    const side = phys({ map: rep(T.waxPrint(kind, base, ink, accent), 3, 2), normalMap: rep(weaveN, 10, 10), normalScale: n2(0.35), roughness: 0.85, sheen: 0.6, sheenRoughness: 0.6, sheenColor: new THREE.Color("#fff3dc") });
    const end = std({ map: T.boltEnd(base), roughness: 0.9 });
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.9, 28), [side, end, end]);
    b.rotation.z = Math.PI / 2;
    b.rotation.y = 0.15 * (i - 2);
    b.position.set(-1.3 + (i % 3) * 0.06, 1.39 + Math.floor(i / 3) * 0.3, -0.35 + (i % 3) * 0.32 - Math.floor(i / 3) * 0.16);
    stall.add(b);
  });
  shadowy(stall);
  awning.receiveShadow = true;
  root.add(stall);
  blob(STALL.x, STALL.z + 0.2, 4.8, 2.6);

  // the price tag on a string from the awning's hem
  const tagPivot = new THREE.Group();
  tagPivot.position.set(STALL.x - 0.6, 2.62, STALL.z + 1.22);
  const string = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.42, 5), M.rope);
  string.position.y = -0.21;
  const tag = new THREE.Mesh(
    new THREE.PlaneGeometry(1.04, 0.65),
    std({ map: T.priceTag(F, naira(50_000)), normalMap: card.normal, normalScale: n2(0.4), alphaTest: 0.5, roughness: 0.85, side: THREE.DoubleSide }),
  );
  tag.position.y = -0.62;
  tagPivot.add(string, tag);
  shadowy(tagPivot, true, false);
  root.add(tagPivot);

  // a bare bulb under the awning, the stall's own light
  const bulbPivot = new THREE.Group();
  bulbPivot.position.set(STALL.x + 0.55, 2.98, STALL.z + 0.55);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 6), M.rope);
  cord.position.y = -0.21;
  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 14), M.enamel);
  socket.position.y = -0.46;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.085, 20, 14), M.bulb);
  bulb.scale.set(1, 1.25, 1);
  bulb.position.y = -0.58;
  const bulbLight = new THREE.PointLight("#ffb767", 3.2, 7, 2);
  bulbLight.position.y = -0.6;
  bulbPivot.add(cord, socket, bulb, bulbLight);
  root.add(bulbPivot);

  // the merchant's wallet: an enamel cash box on the counter
  const till = new THREE.Group();
  till.position.copy(TILL);
  const tillBody = new THREE.Mesh(new RoundedBoxGeometry(0.85, 0.42, 0.6, 3, 0.06), M.enamel);
  tillBody.position.y = 0.21;
  const seam = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.012, 0.61), M.ink);
  seam.position.y = 0.33;
  const tillSlot = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.025, 0.14, 2, 0.008), M.brass);
  tillSlot.position.set(0, 0.425, 0);
  const slotDark = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.01, 0.035), M.ink);
  slotDark.position.set(0, 0.438, 0);
  const keyhole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.02, 16), M.brass);
  keyhole.rotation.x = Math.PI / 2;
  keyhole.position.set(0, 0.22, 0.305);
  till.add(tillBody, seam, tillSlot, slotDark, keyhole);
  shadowy(till);
  root.add(till);
  const tillLabel = label("Merchant", { tone: "ink", size: 40, h: 0.36, sub: "wallet" });
  tillLabel.position.set(TILL.x + 0.1, TILL.y + 1.0, TILL.z + 0.1);
  const paidLabel = label("Paid in full", { tone: "pine", sub: `${solAmt(S.sol)} · ${naira(50_000)}`, h: 0.5 });
  paidLabel.position.set(TILL.x + 0.2, TILL.y + 1.15, TILL.z + 0.2);
  const keptLabel = label(`Holds ${naira(S.heldNgn)}`, { tone: "pine", sub: `+${solAmt(S.payoutSol)} from the pool`, h: 0.5 });
  keptLabel.position.set(TILL.x + 1.5, TILL.y + 1.05, TILL.z + 0.3);

  // ---------- the quote: a pin on the line, the floor beam in front ----------
  const yQ = yOf(S.quoteRate), yF = yOf(S.floorRate), yS = yOf(S.settleRate);
  const pin = new THREE.Group();
  const pinHead = new THREE.Mesh(new THREE.SphereGeometry(0.17, 28, 18), phys({ color: T.OCHRE, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 }));
  pinHead.scale.set(1, 0.85, 1);
  const pinStem = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.004, 0.9, 8), M.brass);
  pinStem.position.y = -0.45;
  pin.add(pinHead, pinStem);
  shadowy(pin);
  root.add(pin);
  const quoteLabel = label(`${naira(S.quoteRate)} per SOL`, { tone: "paper", sub: "CoinGecko rate, written onchain", h: 0.5 });
  quoteLabel.position.set(0.2, yQ + 1.15, 0.2);

  const beamLen = WIN_X;
  const beamGeo = new RoundedBoxGeometry(beamLen, 0.2, 0.44, 3, 0.05);
  beamGeo.translate(beamLen / 2, 0, 0);
  const beam = new THREE.Mesh(beamGeo, M.ochre);
  beam.position.set(0, yF, BEAM_Z);
  shadowy(beam);
  root.add(beam);
  const legs = new THREE.Group();
  for (const x of [0.4, beamLen - 0.4]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, yF, 12), M.ochreDeep);
    leg.position.set(x, yF / 2, BEAM_Z);
    legs.add(leg);
    blob(x, BEAM_Z, 0.45, 0.45);
  }
  shadowy(legs);
  root.add(legs);
  const floorLabel = label(`Floor ${naira(S.floorRate)}`, { tone: "ochre", sub: `${STORY_BAND_BPS / 100}% band · 72 hours`, h: 0.5 });
  floorLabel.position.set(3.4, yF - 0.62, BEAM_Z + 0.4);

  // ---------- the pool: a calabash of water on a woven ring ----------
  const pool = new THREE.Group();
  pool.position.copy(POOL);
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= NO; i++) {
    const th = (i / NO) * (Math.PI / 2);
    prof.push(new THREE.Vector2(Math.max(0.001, BOWL_R * Math.sin(th)), BOWL_H * (1 - Math.cos(th))));
  }
  prof.push(new THREE.Vector2(BOWL_R - BOWL_T * 0.2, BOWL_H + 0.025), new THREE.Vector2(BOWL_R - BOWL_T * 0.8, BOWL_H + 0.025));
  const RI = BOWL_R - BOWL_T;
  for (let i = NO; i >= 0; i--) {
    const th = (i / NO) * (Math.PI / 2);
    prof.push(new THREE.Vector2(Math.max(0.001, RI * Math.sin(th)), BOWL_BOT + (BOWL_H - BOWL_BOT) * (1 - Math.cos(th))));
  }
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(prof, 96), M.calabash);
  bowl.position.y = BOWL_LIFT;
  const ringStand = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.08, 14, 48), M.basket);
  ringStand.rotation.x = Math.PI / 2;
  ringStand.position.y = 0.08;
  const innerR = (y: number) => RI * Math.sin(Math.acos(clamp(1 - (y - BOWL_BOT) / (BOWL_H - BOWL_BOT), -1, 1)));
  const innerY = (r: number) => BOWL_BOT + (BOWL_H - BOWL_BOT) * (1 - Math.cos(Math.asin(clamp(r / RI, 0, 1))));
  const water = new THREE.Mesh(new THREE.CircleGeometry(1, 72), M.water);
  water.rotation.x = -Math.PI / 2;
  water.receiveShadow = true;
  pool.add(bowl, ringStand, water);
  shadowy(bowl);
  shadowy(ringStand);
  root.add(pool);
  blob(POOL.x, POOL.z, 3.9, 3.9);
  const setWater = (yLocal: number) => {
    water.position.y = BOWL_LIFT + yLocal;
    const r = innerR(yLocal) - 0.004;
    water.scale.set(r, r, 1);
  };
  setWater(WATER_Y);
  const waterWorldY = () => POOL.y + water.position.y;
  const poolLabel = label("Guarantee pool", { tone: "pine", sub: "premiums in, top-ups out", h: 0.48 });
  poolLabel.position.set(POOL.x, 1.75, POOL.z + 0.4);
  const premLabel = label(`+${solAmt(S.premiumSol)} premium`, { tone: "paper", h: 0.36, size: 40 });
  premLabel.position.set(POOL.x + 0.9, 2.25, POOL.z + 0.4);

  // splash rings on the water
  const ringTex = T.ringSprite();
  const ringGeo = new THREE.PlaneGeometry(1, 1);
  ringGeo.rotateX(-Math.PI / 2);
  const rings = Array.from({ length: 8 }, () => {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ map: ringTex, color: "#fffaf0", transparent: true, depthWrite: false, opacity: 0 }));
    m.visible = false;
    m.userData = { t0: -99, x: 0, z: 0, k: 1 };
    root.add(m);
    return m;
  });
  let ringNext = 0;
  const splash = (x: number, z: number, k: number, at: number) => {
    for (const d of [0, 0.22]) {
      const r = rings[ringNext++ % rings.length];
      r.userData = { t0: at + d, x, z, k: k * (d ? 0.7 : 1) };
    }
  };

  // ---------- coins ----------
  const coinGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.05, 44);
  const coinMats = [M.coinEdge, M.coinFace, M.coinFace];
  const makeCoin = () => {
    const c = new THREE.Mesh(coinGeo, coinMats);
    c.castShadow = true;
    c.visible = false;
    root.add(c);
    return c;
  };
  // coins already resting in the bowl: what earlier premiums paid in
  const resting = new THREE.InstancedMesh(coinGeo, coinMats, 9);
  {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), at = new THREE.Vector3();
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, r = 0.25 + (i % 4) * 0.24;
      at.set(POOL.x + Math.cos(a) * r, POOL.y + BOWL_LIFT + innerY(r) + 0.03 + (i % 3 === 2 ? 0.05 : 0), POOL.z + Math.sin(a) * r);
      e.set(Math.sin(a) * r * 0.45, a, -Math.cos(a) * r * 0.45);
      m.compose(at, q.setFromEuler(e), sc);
      resting.setMatrixAt(i, m);
    }
    resting.castShadow = true;
    resting.receiveShadow = true;
    root.add(resting);
  }
  const payCoins = Array.from({ length: 6 }, makeCoin);
  const premiumCoin = makeCoin();
  const topUpCoins = Array.from({ length: 3 }, makeCoin);

  // the buyer's phone, set down on a little stand on a crate in front of the stall
  const PHONE_AT = new THREE.Vector3(STALL.x - 0.85, 0, STALL.z + 2.0);
  const phoneCrate = new THREE.Mesh(new RoundedBoxGeometry(0.95, 0.82, 0.75, 2, 0.03), M.crate);
  phoneCrate.position.set(PHONE_AT.x, 0.41, PHONE_AT.z);
  phoneCrate.rotation.y = 0.18;
  shadowy(phoneCrate);
  root.add(phoneCrate);
  blob(PHONE_AT.x, PHONE_AT.z, 1.4, 1.2);
  const phone = new THREE.Group();
  const stand = new THREE.Group();
  const standBase = new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.05, 0.4, 2, 0.015), M.board);
  standBase.position.y = 0.025;
  const standBack = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.78, 0.04, 2, 0.015), M.board);
  standBack.position.set(0, 0.38, -0.15);
  standBack.rotation.x = -0.3;
  const standLip = new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.07, 0.06, 2, 0.015), M.board);
  standLip.position.set(0, 0.07, 0.1);
  stand.add(standBase, standBack, standLip);
  const handset = new THREE.Group();
  const phoneBody = new THREE.Mesh(new RoundedBoxGeometry(0.8, 1.6, 0.09, 4, 0.08), M.enamel);
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.7, 1.44),
    std({ color: "#000000", emissive: "#ffffff", emissiveMap: T.phoneScreen(F, naira(50_000), solAmt(S.sol)), emissiveIntensity: 1.15, roughness: 0.12 }),
  );
  screen.position.z = 0.047;
  handset.add(phoneBody, screen);
  handset.scale.setScalar(0.82);
  handset.position.set(0, 0.72, 0.02);
  handset.rotation.x = -0.28;
  phone.add(stand, handset);
  shadowy(phone);
  screen.castShadow = false;
  root.add(phone);
  const phoneHome = new THREE.Vector3(PHONE_AT.x, 0.82, PHONE_AT.z + 0.02);
  const payFrom = new THREE.Vector3(PHONE_AT.x + 0.05, 0.82 + 0.72 + 0.15, PHONE_AT.z + 0.2);

  // ---------- the keeper's two reads: loupes on the line ----------
  const loupe = (rimMat: THREE.Material) => {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.034, 14, 64), rimMat);
    const lensGeo = new THREE.SphereGeometry(0.335, 40, 16);
    lensGeo.scale(1, 1, 0.16);
    const lens = new THREE.Mesh(lensGeo, M.glass);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 12), rimMat);
    neck.position.y = -0.41;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.042, 0.62, 18), M.post);
    handle.position.y = -0.78;
    g.add(ring, neck, handle);
    shadowy(g);
    g.add(lens);
    g.visible = false;
    root.add(g);
    return g;
  };
  const loupes = [loupe(M.brass), loupe(M.enamel)];
  const readLabel = label("Two CoinGecko reads agree", { tone: "ink", sub: `settled at ${naira(S.settleRate)} per SOL`, h: 0.5 });
  readLabel.position.set(WIN_X + 0.2, yS - 1.05, 0.6);
  const settleAt = new THREE.Vector3(WIN_X, yS, wave(WIN_X));

  // ---------- the slip: a hatched ochre card under the floor ----------
  const gapH = Math.max(0.05, yF - yS);
  const hatchT = T.hatch();
  hatchT.repeat.set(0.62 / 0.5, gapH / 0.5);
  const gapGeo = new THREE.PlaneGeometry(0.62, gapH);
  gapGeo.translate(0, -gapH / 2, 0);
  const gapMat = std({ map: hatchT, normalMap: card.normal, normalScale: n2(0.4), side: THREE.DoubleSide, roughness: 0.9 });
  const gap = new THREE.Mesh(gapGeo, gapMat);
  gap.position.set(WIN_X, yF - 0.1, 0.3);
  gap.castShadow = true;
  root.add(gap);
  const slipLabel = label(`${S.slipPct.toFixed(1)}% slip`, { tone: "ochre", sub: `${naira(S.floorRate - S.settleRate)} under the floor, per SOL`, h: 0.52 });
  slipLabel.position.set(WIN_X - 2.4, (yF + yS) / 2 - 0.1, 1.1);

  // ---------- the catch: the arc from the pool back to the stall ----------
  const arcStart = new THREE.Vector3(POOL.x - 0.3, BOWL_LIFT + WATER_Y + 0.12, POOL.z);
  const arcCurve = new THREE.CubicBezierCurve3(
    arcStart,
    new THREE.Vector3(POOL.x - 2.5, 7.9, POOL.z - 0.4),
    new THREE.Vector3(TILL.x + 3.6, 7.6, TILL.z + 0.2),
    new THREE.Vector3(TILL.x + 0.05, TILL.y + 0.6, TILL.z),
  );
  const arc = taperTube(arcCurve, 240, 12, (t) => 0.02 + 0.075 * Math.sin(Math.PI * Math.min(1, t * 1.06)) * (1 - 0.55 * t));
  const arcMesh = new THREE.Mesh(arc.geo, M.lacquer);
  arcMesh.castShadow = true;
  root.add(arcMesh);
  const growArc = (t: number) => arcMesh.geometry.setDrawRange(0, Math.floor(clamp(t, 0, 1) * arc.segs) * arc.perSeg);

  // ---------- the receipt feeds out of the cash box ----------
  const receiptTex = T.receipt(
    F,
    [
      ["Price", naira(50_000)],
      ["Paid", solAmt(S.sol)],
      ["Quote rate", naira(S.quoteRate)],
      ["Floor", naira(S.floorRate)],
      ["Settled", naira(S.settleRate)],
      ["Pool paid", solAmt(S.payoutSol)],
    ],
    ["Merchant holds", naira(S.heldNgn)],
  );
  const receiptGeo = new THREE.PlaneGeometry(0.8, 1.22, 1, 24);
  {
    // fresh paper droops a little toward its free end
    const p = receiptGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = (0.61 - p.getY(i)) / 1.22;
      p.setZ(i, -0.2 * u * u);
    }
    receiptGeo.translate(0, -0.61, 0);
    receiptGeo.computeVertexNormals();
  }
  const receipt = new THREE.Mesh(receiptGeo, std({ map: receiptTex, normalMap: card.normal, normalScale: n2(0.3), alphaTest: 0.5, roughness: 0.88, side: THREE.DoubleSide }));
  receipt.position.set(TILL.x - 0.05, TILL.y + 0.2, TILL.z + 0.31);
  receipt.castShadow = true;
  root.add(receipt);

  // ---------- market props: crates, a basket of tomatoes, a stool ----------
  const props = new THREE.Group();
  for (const [x, z, y, r] of [[-7.6, 1.2, 0, 0.2], [-7.5, 1.3, 0.62, -0.1], [-2.9, 2.6, 0, 0.5]] as const) {
    const c = new THREE.Mesh(new RoundedBoxGeometry(0.85, 0.6, 0.65, 2, 0.03), M.crate);
    c.position.set(x, y + 0.3, z);
    c.rotation.y = r;
    props.add(c);
    for (let k = 0; k < 3; k++) {
      const slat = new THREE.Mesh(new RoundedBoxGeometry(0.87, 0.05, 0.67, 1, 0.01), M.post);
      slat.position.set(x, y + 0.12 + k * 0.18, z);
      slat.rotation.y = r;
      props.add(slat);
    }
    if (y === 0) blob(x, z, 1.3, 1.1);
  }
  const basketMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.32, 0.32, 32, 1, true), M.basket);
  basketMesh.position.set(-7.55, 1.38, 1.3);
  const basketFloor = new THREE.Mesh(new THREE.CircleGeometry(0.32, 32), M.basket);
  basketFloor.rotation.x = -Math.PI / 2;
  basketFloor.position.set(-7.55, 1.23, 1.3);
  const basketRim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.025, 8, 40), M.basket);
  basketRim.rotation.x = Math.PI / 2;
  basketRim.position.set(-7.55, 1.54, 1.3);
  props.add(basketMesh, basketFloor, basketRim);
  {
    const tomatoes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 18, 12), M.tomato, 9);
    const stems = new THREE.InstancedMesh(new THREE.ConeGeometry(0.05, 0.035, 5), M.leaf, 9);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), at = new THREE.Vector3();
    for (let k = 0; k < 9; k++) {
      const a = k * 2.1, r = k < 6 ? 0.22 : 0.06;
      at.set(-7.55 + Math.cos(a) * r, 1.42 + (k >= 6 ? 0.1 : 0), 1.3 + Math.sin(a) * r);
      e.set(Math.sin(a) * 0.3, a, Math.cos(a) * 0.3);
      q.setFromEuler(e);
      m.compose(at, q, new THREE.Vector3(1, 0.86, 1));
      tomatoes.setMatrixAt(k, m);
      m.compose(at.clone().add(new THREE.Vector3(0, 0.105, 0).applyQuaternion(q)), q, new THREE.Vector3(1, 1, 1));
      stems.setMatrixAt(k, m);
    }
    props.add(tomatoes, stems);
  }
  const stool = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 28), M.post);
  seat.position.y = 0.62;
  stool.add(seat);
  for (let k = 0; k < 3; k++) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.62, 8), M.post);
    const a = (k / 3) * Math.PI * 2;
    leg.position.set(Math.cos(a) * 0.22, 0.31, Math.sin(a) * 0.22);
    stool.add(leg);
  }
  stool.position.set(-6.0, 0, -0.4);
  props.add(stool);
  blob(-6.0, -0.4, 0.95, 0.95);
  shadowy(props);
  root.add(props);

  // rate axis on the wall
  const axis: THREE.Sprite[] = [];
  for (const r of [82_000, 86_000, 90_000]) {
    if (r < lo || r > hi) continue;
    const a = label(naira(r), { size: 36, h: 0.3, tone: "paper" });
    a.position.set(xOf(i0) - 0.15, yOf(r), 0.08);
    axis.push(a);
  }

  // ---------- camera path ----------
  type Key = [number, [number, number, number], [number, number, number]];
  const KEYS: Key[] = [
    [0.0, [0.6, 5.6, 14.5], [-0.6, 2.3, 0.6]],
    [0.1, [-2.6, 3.9, 9.2], [-3.0, 2.5, 0.8]],
    [0.16, [-0.6, 5.0, 11.5], [2.6, 3.3, 0.4]],
    [0.205, [1.4, 6.4, 21.5], [1.6, 2.4, 1.6]],
    [0.25, [-3.3, 3.8, 9.2], [-5.0, 1.6, 2.4]],
    [0.33, [-3.9, 3.5, 8.4], [-4.8, 1.65, 2.2]],
    [0.43, [3.0, 6.6, 13.5], [5.0, 3.0, 0.2]],
    [0.53, [11.0, 6.2, 12.5], [11.5, 2.9, 0.0]],
    [0.62, [16.6, 4.3, 7.8], [14.0, 3.0, 0.4]],
    [0.74, [11.5, 6.0, 15.5], [6.0, 3.3, 1.6]],
    [0.82, [0.5, 5.0, 12.0], [-2.0, 2.8, 1.4]],
    [0.905, [-3.3, 3.3, 5.4], [-4.1, 1.45, 2.3]],
    [0.98, [5.0, 6.6, 26.0], [5.0, 3.3, 0.5]],
    [1.0, [5.0, 6.6, 26.0], [5.0, 3.3, 0.5]],
  ];
  const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3(), hand = new THREE.Vector3(), look = new THREE.Vector3();
  function cameraAt(p: number) {
    let k = 0;
    while (k < KEYS.length - 2 && p > KEYS[k + 1][0]) k++;
    const [a, pa, ta] = KEYS[k], [b, pb, tb] = KEYS[k + 1];
    const t = smooth(seg(p, a, b));
    camPos.set(lerp(pa[0], pb[0], t), lerp(pa[1], pb[1], t), lerp(pa[2], pb[2], t));
    camTgt.set(lerp(ta[0], tb[0], t), lerp(ta[1], tb[1], t), lerp(ta[2], tb[2], t));
  }

  // ---------- region framing ----------
  let W = 1, H = 1;
  let region: Region | null = null;
  function applyView() {
    camera.aspect = W / H;
    let zoom: number;
    if (region) {
      const rw = Math.max(80, region.x1 - region.x0), rh = Math.max(80, region.y1 - region.y0);
      const cx = (region.x0 + region.x1) / 2, cy = (region.y0 + region.y1) / 2;
      camera.setViewOffset(W, H, W / 2 - cx, H / 2 - cy, W, H);
      // keep the subject inside the free part: fit the region's smaller side
      zoom = Math.min(rw / W, (rh / H) * 1.05, 1.0);
      if (W / H < 0.9) zoom *= 0.62;
    } else {
      camera.clearViewOffset();
      zoom = W / H < 0.9 ? 0.62 : 1;
    }
    camera.zoom = Math.max(0.3, zoom);
    camera.updateProjectionMatrix();
  }

  // ---------- the render pipeline ----------
  let dpr = 1;
  let rtA: THREE.WebGLRenderTarget | null = null; // scene colour and depth
  let rtB: THREE.WebGLRenderTarget | null = null; // after ambient occlusion
  let ao: GTAOPass | null = null;
  const finalMat = new THREE.ShaderMaterial({
    vertexShader: FINAL_VERT,
    fragmentShader: FINAL_FRAG,
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColor: { value: null },
      tDepth: { value: null },
      uRes: { value: new THREE.Vector2(1, 1) },
      uNear: { value: camera.near },
      uFar: { value: camera.far },
      uFocus: { value: 10 },
      uAperture: { value: 10 },
      uMaxBlur: { value: 8 },
      uRadScale: { value: 0 },
      uTime: { value: 0 },
      uGrain: { value: 0.03 * (opts.grain ?? 1) },
      uVignette: { value: 0.2 },
      toneMappingExposure: { value: 1.0 },
    },
  });
  const quad = new FullScreenQuad(finalMat);

  function pixelRatio() {
    const t = TIERS[tier];
    const budget = Math.sqrt((opts.pixelBudget ?? t.budget) / Math.max(1, W * H));
    return Math.max(0.5, Math.min(window.devicePixelRatio || 1, t.dprCap, budget, opts.dprCap ?? 99));
  }
  function buildTargets() {
    dpr = pixelRatio();
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    const size = new THREE.Vector2();
    renderer.getDrawingBufferSize(size);
    const w = size.x, h = size.y;
    rtA?.dispose();
    rtB?.dispose();
    const t = TIERS[tier];
    const type = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const depth = new THREE.DepthTexture(w, h);
    rtA = new THREE.WebGLRenderTarget(w, h, { type, samples: t.msaa, depthTexture: depth, stencilBuffer: false });
    rtB = null;
    if (t.ao) {
      rtB = new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false });
      if (!ao) {
        ao = new GTAOPass(scene, camera, w, h, { depthTexture: depth });
        ao.updateGtaoMaterial({ radius: 0.32, distanceExponent: 1.2, thickness: 1.2, scale: 1.0, samples: 16 });
        ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
        ao.blendIntensity = 0.9;
      } else {
        ao.setGBuffer(depth);
      }
      ao.setSize(w, h);
    } else if (ao) {
      ao.dispose();
      ao = null;
    }
    finalMat.uniforms.uRes.value.set(w, h);
    // blur scales with the picture, so every size looks alike
    blurBase = h;
    finalMat.uniforms.uRadScale.value = t.dof * Math.max(1, h / 1080);
    blobMat.opacity = t.ao ? 0.6 : 1;
  }
  function setTier(q: Quality) {
    tier = q;
    const t = TIERS[q];
    sun.shadow.mapSize.set(t.shadow, t.shadow);
    if (sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
    setGlass(t.glass);
    if (W > 1) buildTargets();
  }

  let focus = 10;
  let blurBase = 1080;
  function render() {
    if (!rtA) buildTargets();
    const a = rtA!;
    renderer.info.reset();
    renderer.setRenderTarget(a);
    renderer.clear();
    renderer.render(scene, camera);
    let src = a;
    if (ao && rtB) {
      ao.render(renderer, rtB, a, 0, false);
      src = rtB;
    }
    const u = finalMat.uniforms;
    u.tColor.value = src.texture;
    u.tDepth.value = a.depthTexture;
    u.uFocus.value = focus;
    u.uTime.value = time;
    // a wider framing (zoom below 1) shrinks everything, the blur with it
    u.uAperture.value = 0.0125 * blurBase * camera.zoom;
    u.uMaxBlur.value = Math.max(1.5, 0.009 * blurBase * camera.zoom);
    renderer.setRenderTarget(null);
    quad.render(renderer);
    renderer.render(labels3, camera);
  }

  // ---------- motion: springs, events, wind ----------
  const [s1, s2, s3, s4, s5, s6] = STEP_AT;
  const tagZ = new Spring(16, 0.9), tagX = new Spring(16, 1.1);
  const bulbZ = new Spring(22, 1.0), bulbX = new Spring(22, 1.2);
  const tillS = new Spring(320, 13);
  const phoneTilt = new Spring(90, 7);
  let focusGoal = 10;
  let time = 0;
  let prevP = 0;
  const premWin: [number, number] = [s1 + 0.105, s2 - 0.008];
  const PREM_SPLASH = 0.72; // where on its path the premium meets the water
  const payWin = (i: number): [number, number] => [s2 + 0.035 + i * 0.01, s2 + 0.075 + i * 0.01];
  const topWin = (i: number): [number, number] => [s5 + 0.05 + i * 0.018, s5 + 0.13 + i * 0.018];
  const premLand = new THREE.Vector3(POOL.x + 0.3, 0, POOL.z + 0.2);
  function knock(k: number) {
    tillS.v -= 2.4 * k;
    tagZ.v += 0.35 * k;
    bulbZ.v -= 0.3 * k;
  }
  function events(a: number, b: number, at: number) {
    if (b <= a) return; // only going forward
    const cross = (x: number) => a < x && b >= x;
    if (cross(s1 + 0.005)) tagZ.v += 2.2;
    if (cross(lerp(premWin[0], premWin[1], PREM_SPLASH))) splash(premLand.x, premLand.z, 1, at);
    if (cross(s2 + 0.03)) phoneTilt.v += 1.6;
    if (cross(s3 - 0.03)) phoneTilt.v -= 1.2;
    for (let i = 0; i < payCoins.length; i++) {
      const [x0, x1] = payWin(i);
      if (cross(lerp(x0, x1, 0.9))) knock(0.8);
    }
    for (let i = 0; i < topUpCoins.length; i++) {
      const [x0, x1] = topWin(i);
      if (cross(lerp(x0, x1, 0.06))) splash(arcStart.x, arcStart.z, 0.8, at);
      if (cross(lerp(x0, x1, 0.95))) knock(1.2);
    }
  }
  function integrate(h: number) {
    const t = time;
    const wind = 0.5 * Math.sin(t * 1.3) + 0.35 * Math.sin(t * 2.9 + 1.1) + 0.2 * Math.sin(t * 0.7 + 2.3);
    tagZ.step(h, wind * 0.55);
    tagX.step(h, 0.25 * Math.sin(t * 1.1 + 0.4));
    bulbZ.step(h, wind * 0.3);
    bulbX.step(h, 0.18 * Math.sin(t * 0.9 + 1.7));
    tillS.step(h);
    phoneTilt.step(h);
    focus += (focusGoal - focus) * (1 - Math.exp(-h * 5));
    time += h;
  }
  function advance(dt: number, p: number) {
    events(prevP, p, time);
    prevP = p;
    aim(p);
    let left = Math.min(dt, 4);
    while (left > 1e-6) {
      const h = Math.min(1 / 120, left);
      integrate(h);
      left -= h;
    }
  }
  function settle(p: number, t: number) {
    for (const s of [tagZ, tagX, bulbZ, bulbX, tillS, phoneTilt]) s.reset();
    for (const r of rings) r.userData.t0 = -99;
    prevP = p;
    time = t;
    aim(p);
    focus = focusGoal;
  }

  // ---------- the choreography ----------
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  function along(out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, t: number, lift: number) {
    out.lerpVectors(a, b, t);
    out.y += Math.sin(Math.PI * t) * lift;
    return out;
  }
  const slotTop = new THREE.Vector3(TILL.x, TILL.y + 0.62, TILL.z);
  const slotIn = new THREE.Vector3(TILL.x, TILL.y + 0.2, TILL.z);
  // a coin's last moment: down through the slot into the box
  function dropIn(c: THREE.Object3D, t: number) {
    c.position.lerpVectors(slotTop, slotIn, inCubic(t));
  }

  // focus follows the subject; in step 2 it racks from the phone to the box
  function aim(p: number) {
    cameraAt(p);
    const dist = camPos.distanceTo(camTgt);
    const rack = seg(p, s2 + 0.005, s2 + 0.025) * (1 - seg(p, s2 + 0.06, s2 + 0.09));
    focusGoal = lerp(dist, camPos.distanceTo(payFrom), rack);
    return dist;
  }

  function pose(p: number) {
    const dist = aim(p);
    // a held camera: slow drift and a whisper of roll
    const amp = 0.006 * dist;
    hand.set(
      amp * (0.9 * Math.sin(time * 0.43 + 0.3) + 0.5 * Math.sin(time * 1.07 + 1.9)),
      amp * (0.7 * Math.sin(time * 0.37 + 2.1) + 0.4 * Math.sin(time * 0.91)),
      amp * 0.5 * Math.sin(time * 0.29 + 0.8),
    );
    camera.position.copy(camPos).add(hand);
    camera.up.set(Math.sin(0.004 * Math.sin(time * 0.31 + 0.5)), 1, 0).normalize();
    camera.lookAt(look.copy(camTgt).addScaledVector(hand, 0.35));

    // the line: history up to the quote, then the 72 hours unroll in step 3
    const g = p < s3 ? quoteT : p < s4 ? lerp(quoteT, winT, smooth(seg(p, s3 + 0.01, s4 - 0.015))) : lerp(winT, 1, smooth(seg(p, s6 + 0.02, 0.97)));
    growRibbon(g);
    dayLabels.forEach((s, d) => show(s, seg(p, s3 + 0.03 + d * 0.035, s3 + 0.05 + d * 0.035) * (1 - seg(p, s5 - 0.02, s5 + 0.01))));
    ticks.visible = p > s3 + 0.03 && p < s5 + 0.01;
    axis.forEach((a) => show(a, 1 - seg(p, s6, s6 + 0.04)));

    // the stall lives: wind in the cloth, the tag and the bulb on their strings
    windAwning(time);
    tagPivot.rotation.set(tagX.x * 0.5, Math.sin(time * 0.9) * 0.1, tagZ.x * 0.5);
    bulbPivot.rotation.set(bulbX.x * 0.35, 0, bulbZ.x * 0.35);

    // step 1: the rate is pinned, the floor runs out, the premium goes in
    const pinT = seg(p, s1 + 0.01, s1 + 0.045);
    const pinFall = inCubic(clamp(pinT / 0.8, 0, 1));
    const pinBounce = pinT > 0.8 ? Math.sin(((pinT - 0.8) / 0.2) * Math.PI) * 0.06 : 0;
    pin.position.set(0, yQ + 0.5 + (1 - pinFall) * 3.5 + pinBounce, wave(0) + 0.02);
    pin.visible = pinT > 0;
    show(quoteLabel, seg(p, s1 + 0.035, s1 + 0.06) * (1 - seg(p, s3 - 0.02, s3 + 0.01)));
    const beamIn = outCubic(seg(p, s1 + 0.05, s1 + 0.115));
    beam.scale.set(Math.max(0.001, beamIn), 1, 1);
    beam.visible = beamIn > 0;
    legs.visible = beamIn > 0.95;
    show(floorLabel, seg(p, s1 + 0.1, s1 + 0.125) * (1 - seg(p, s2, s2 + 0.03)) + seg(p, s4, s4 + 0.03) * (1 - seg(p, s5 - 0.01, s5 + 0.02)));
    // the premium coin flips from the box into the calabash and sinks
    const prem = seg(p, premWin[0], premWin[1]);
    premiumCoin.visible = prem > 0;
    const wy = waterWorldY();
    if (prem < PREM_SPLASH) {
      const f = prem / PREM_SPLASH;
      along(premiumCoin.position, tmp.set(TILL.x + 0.2, TILL.y + 0.6, TILL.z), tmp2.set(premLand.x, wy, premLand.z), smooth(f), 4.5);
      premiumCoin.rotation.set(f * 14, f * 3, 0);
    } else {
      const f = (prem - PREM_SPLASH) / (1 - PREM_SPLASH);
      const rr = Math.hypot(premLand.x - POOL.x, premLand.z - POOL.z);
      premiumCoin.position.set(premLand.x + Math.sin(f * 9) * 0.04 * (1 - f), lerp(wy, POOL.y + BOWL_LIFT + innerY(rr) + 0.03, outCubic(f)), premLand.z);
      premiumCoin.rotation.set(lerp(14 * 1, Math.PI * 4 + 0.15, outCubic(f)) + Math.sin(f * 11) * 0.3 * (1 - f), 3, 0);
    }
    show(poolLabel, seg(p, s1 + 0.12, s1 + 0.14) * (1 - seg(p, s2 + 0.02, s2 + 0.05)) + seg(p, s5 - 0.02, s5) * (1 - seg(p, s5 + 0.1, s5 + 0.13)));
    show(premLabel, seg(p, s2 - 0.02, s2) * (1 - seg(p, s2 + 0.03, s2 + 0.05)));

    // step 2: the phone is set down, the buyer pays in full, straight to the merchant
    const down = outCubic(seg(p, s2, s2 + 0.03));
    const up = inCubic(seg(p, s3 - 0.035, s3 - 0.005));
    phone.visible = down > 0 && up < 1;
    phone.position.copy(phoneHome);
    phone.position.y += (1 - down) * 2.6 + up * 2.6;
    phone.rotation.set(phoneTilt.x * 0.08, 0.22 + (1 - down) * 0.3, phoneTilt.x * 0.03);
    payCoins.forEach((c, i) => {
      const t = seg(p, ...payWin(i));
      c.visible = t > 0 && t < 1;
      if (t < 0.85) {
        const f = t / 0.85;
        along(c.position, payFrom, slotTop, outCubic(f), 1.1);
        c.rotation.set(Math.PI / 2 + f * Math.PI * 4, 0, 0);
      } else {
        dropIn(c, (t - 0.85) / 0.15);
        c.rotation.set(Math.PI / 2, 0, 0);
      }
    });
    show(tillLabel, seg(p, s2 - 0.01, s2 + 0.02) * (1 - seg(p, s2 + 0.1, s2 + 0.12)));
    show(paidLabel, seg(p, s2 + 0.12, s2 + 0.14) * (1 - seg(p, s3 + 0.01, s3 + 0.04)));
    const squash = clamp(tillS.x * 0.07, -0.08, 0.08);
    till.scale.set(1 - squash * 0.5, 1 + squash, 1 - squash * 0.5);

    // step 3: a loupe rides the tip of the line; at window close a second one joins it
    const watch = seg(p, s3 - 0.01, s3 + 0.02);
    const leave = inCubic(seg(p, s5 + 0.02, s5 + 0.06));
    const [la, lb] = loupes;
    la.visible = watch > 0 && leave < 1;
    curve.getPointAt(clamp(g, 0.001, 1), tmp);
    if (p < s4 - 0.015) la.position.set(tmp.x - 0.05, tmp.y + 0.03, tmp.z + 0.42);
    else la.position.set(settleAt.x - 0.16, settleAt.y + 0.06, settleAt.z + 0.42);
    la.position.y += (1 - outCubic(watch)) * 3 + leave * 4 + Math.sin(time * 1.6) * 0.02;
    la.rotation.set(0.05 * Math.sin(time * 1.1), -0.12, -0.55 + 0.04 * Math.sin(time * 1.3));
    const join = outCubic(seg(p, s4 - 0.05, s4 - 0.012));
    lb.visible = join > 0 && leave < 1;
    lb.position.set(settleAt.x + 0.2 + (1 - join) * 3.2, settleAt.y - 0.05 + (1 - join) * 2.4 + leave * 4 + Math.sin(time * 1.4 + 1) * 0.02, settleAt.z + 0.62);
    lb.rotation.set(-0.04, 0.16, 0.62 + (1 - join) * 0.6 + 0.04 * Math.sin(time * 1.2));
    show(readLabel, seg(p, s4 - 0.02, s4 + 0.005) * (1 - seg(p, s5 - 0.01, s5 + 0.02)));

    // step 4: the slip, a hatched card fills the gap under the floor
    const gp = outCubic(seg(p, s4 + 0.015, s4 + 0.06));
    gap.visible = gp > 0.01;
    gap.scale.set(1, Math.max(0.001, gp), 1);
    show(slipLabel, seg(p, s4 + 0.05, s4 + 0.075) * (1 - seg(p, s5 + 0.03, s5 + 0.06)));

    // step 5: the pool pays the difference, up and over to the stall
    growArc(smooth(seg(p, s5 + 0.005, s5 + 0.085)));
    arcMesh.visible = p > s5;
    topUpCoins.forEach((c, i) => {
      const t = seg(p, ...topWin(i));
      c.visible = t > 0 && t < 1;
      if (t < 0.08) {
        // rising out of the water
        const f = t / 0.08;
        c.position.set(arcStart.x, lerp(POOL.y + BOWL_LIFT + innerY(0.3) + 0.05, arcStart.y, outCubic(f)), arcStart.z);
        c.rotation.set(Math.PI / 2, 0, f * 2);
      } else if (t < 0.88) {
        arcCurve.getPointAt(smooth((t - 0.08) / 0.8), c.position);
        c.position.y += 0.12;
        c.rotation.set(Math.PI / 2, 0, t * 12);
      } else {
        dropIn(c, (t - 0.88) / 0.12);
        c.rotation.set(Math.PI / 2, 0, 0);
      }
    });
    setWater(WATER_Y + 0.03 * seg(p, s1 + 0.16, s2) - 0.05 * seg(p, s5 + 0.04, s5 + 0.12));
    show(keptLabel, seg(p, s5 + 0.13, s5 + 0.15) * (1 - seg(p, s6, s6 + 0.03)));

    // step 6: the receipt feeds out of the box
    const rp = outCubic(seg(p, s6 + 0.01, s6 + 0.08));
    receipt.visible = rp > 0.01;
    receipt.scale.set(1, Math.max(0.001, rp), 1);
    receiptTex.repeat.y = Math.max(0.001, rp);
    receipt.rotation.set(-1.22, 0, 0.04 + Math.sin(time) * 0.006);

    // water: drifting ripples and the rings coins leave
    rip.offset.set(time * 0.02, time * 0.013);
    for (const r of rings) {
      const d = r.userData as { t0: number; x: number; z: number; k: number };
      const age = time - d.t0;
      const on = age >= 0 && age < 1.8;
      r.visible = on;
      if (!on) continue;
      r.position.set(d.x, waterWorldY() + 0.004, d.z);
      const s = (0.12 + age * 0.75) * d.k;
      r.scale.set(s, 1, s);
      (r.material as THREE.MeshBasicMaterial).opacity = 0.5 * Math.pow(1 - age / 1.8, 2);
    }
  }

  // ---------- loop ----------
  let target = 0, cur = 0, active = false, held = false, raf = 0, last = 0;
  let still = 0; // seconds since the scroll stopped
  let skip = false;
  const perf: number[] = [];
  let perfWarm = 40;
  function frame(now: number) {
    raf = 0;
    const dtReal = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    const dt = Math.min(0.05, dtReal);
    const k = 1 - Math.pow(0.0009, dt); // frame-rate independent easing
    cur += (target - cur) * k;
    if (Math.abs(target - cur) < 0.00005) cur = target;
    const moving = cur !== target;
    still = moving ? 0 : still + dt;
    // when nothing scrolls for a while, keep the scene alive at half rate
    skip = !moving && still > 2.5 ? !skip : false;
    advance(dt, cur);
    if (!skip) {
      pose(cur);
      render();
      onFrame(cur);
      if (adaptive && still <= 2.5) watchPerf(dtReal);
    }
    if (active && !held) raf = requestAnimationFrame(frame);
  }
  function watchPerf(dtReal: number) {
    if (perfWarm > 0) {
      perfWarm--;
      return;
    }
    perf.push(dtReal);
    if (perf.length < 48) return;
    const sorted = [...perf].sort((a, b) => a - b);
    perf.length = 0;
    if (sorted[24] > 1 / 36 && tier !== "low") {
      setTier(DOWN[tier]);
      perfWarm = 40;
    }
  }
  function kick() {
    if (!raf && active && !held) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  setTier(tier);
  settle(0, 0);
  // compile the shaders before the first frame shows, against the same
  // kind of target the frames will use
  W = H = 64;
  buildTargets();
  try {
    pose(0);
    renderer.setRenderTarget(rtA);
    await renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    await renderer.compileAsync(labels3, camera);
  } catch {
    /* compiled lazily on first render */
  }

  return {
    setProgress(p) {
      if (held) return;
      target = clamp(p, 0, 1);
      kick();
    },
    jump(p) {
      if (held) return;
      target = cur = clamp(p, 0, 1);
      prevP = cur;
      pose(cur);
      render();
      onFrame(cur);
    },
    setActive(on) {
      active = on;
      if (on) kick();
      else stop();
    },
    resize(w, h) {
      w = Math.max(1, Math.round(w));
      h = Math.max(1, Math.round(h));
      const changed = w !== W || h !== H;
      W = w;
      H = h;
      if (changed) buildTargets();
      applyView();
      if (!raf) {
        pose(cur);
        render();
      }
    },
    setRegion(r) {
      region = r;
      applyView();
      if (!raf) {
        pose(cur);
        render();
      }
    },
    still(p) {
      active = false;
      stop();
      target = cur = p;
      settle(p, 1.2);
      pose(p);
      focus = focusGoal;
      render();
      onFrame(p);
    },
    hold(on) {
      held = on;
      if (on) stop();
      else kick();
    },
    capture: (() => {
      let lastT: number | null = null;
      return (p: number, t: number, draw = true) => {
        held = true;
        stop();
        p = clamp(p, 0, 1);
        if (lastT === null || t < lastT) settle(p, t);
        const dt = Math.max(0, t - (lastT ?? t));
        lastT = t;
        target = cur = p;
        advance(dt, p);
        time = t;
        pose(p);
        if (!draw) return;
        render();
        onFrame(p);
      };
    })(),
    quality: () => tier,
    info() {
      const s = new THREE.Vector2();
      renderer.getDrawingBufferSize(s);
      return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, quality: tier, pixels: s.x * s.y };
    },
    dispose() {
      active = false;
      stop();
      rtA?.dispose();
      rtB?.dispose();
      ao?.dispose();
      quad.dispose();
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
