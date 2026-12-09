// Caparra: the hero film, rendered with three.js.
// A paper diorama on a cream table. On the left, a market stall with a
// naira price tag. Running away from it, the real SOL/NGN rate for the week
// stands up as a green paper ribbon, and the ochre floor of the merchant's
// band runs beside it (the bar from the logo). In front sits the guarantee
// pool. Scrolling plays one quote through six steps: the quote, the payment,
// the keeper's watch, the slip, the top-up arc from the pool back to the
// stall (the logo's catching arc), and the receipt. Every figure is the
// worked example in lib/heroStory.ts.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { HERO_STORY as S, naira, solAmt, dayShort, STORY_BAND_BPS } from "@/lib/heroStory";
import * as T from "./textures";

/** Where each step starts on the scroll (0 to 1). Shared with the cards. */
export const STEP_AT = [0.07, 0.22, 0.38, 0.56, 0.68, 0.85] as const;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a), 0, 1);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);
const outCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const outBack = (t: number) => {
  const c = 1.7;
  return t >= 1 ? 1 : 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};

// ---------- world layout ----------
const KX = 0.2; // x per hour
const PRE_H = 14; // hours of history shown before the quote
const POST_H = 84; // hours after the quote the ribbon reaches
const WIN_X = 72 * KX; // window close
const STALL = new THREE.Vector3(-5.2, 0, 1.5);
const TILL = new THREE.Vector3(-4.15, 1.42, 1.55);
const POOL = new THREE.Vector3(7.6, 0, 3.6);
const BEAM_Z = 0.62;

export interface Region { x0: number; y0: number; x1: number; y1: number }
export interface Hero {
  setProgress(p: number): void;
  jump(p: number): void;
  setActive(on: boolean): void;
  resize(w: number, h: number): void;
  setRegion(r: Region): void;
  still(p: number): void;
  info(): { calls: number; triangles: number };
  dispose(): void;
}

// A tube whose radius follows rFn(t): the calligraphic stroke of the logo.
function taperTube(curve: THREE.Curve<THREE.Vector3>, segs: number, radial: number, rFn: (t: number) => number) {
  const frames = curve.computeFrenetFrames(segs, false);
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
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
  g.setIndex(idx);
  return { geo: g, perSeg: radial * 6, segs };
}

function fontsFromPage(): T.Fonts {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string, f: string) => cs.getPropertyValue(n).trim() || f;
  return {
    display: v("--font-display", "Georgia, serif"),
    body: v("--font-body", "system-ui, sans-serif"),
    mono: v("--font-figures", "ui-monospace, monospace"),
  };
}

export async function createHero(canvas: HTMLCanvasElement, opts: { onFrame?: (p: number) => void; dprCap?: number } = {}): Promise<Hero> {
  const onFrame = opts.onFrame ?? (() => {});
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  const small = Math.min(screen.width || 9999, screen.height || 9999) < 700;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.dprCap ?? (small ? 1.5 : 1.75)));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const F = fontsFromPage();
  // canvas text does not ask for fonts by itself: load the faces it draws with
  try {
    const want = [`700 64px ${F.display}`, `600 40px ${F.body}`, `500 24px ${F.mono}`, `700 24px ${F.mono}`];
    await Promise.race([Promise.all(want.map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 2500))]);
  } catch {
    /* draw with fallbacks */
  }

  const scene = new THREE.Scene();
  const bg = new THREE.Color("#f7ecd2");
  scene.background = bg;
  scene.fog = new THREE.Fog(bg, 34, 70);
  const camera = new THREE.PerspectiveCamera(34, 1.6, 0.1, 200);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;

  // ---------- light: a low, warm afternoon sun ----------
  scene.add(new THREE.HemisphereLight("#fff4dc", "#b49a6a", 1.25));
  const sun = new THREE.DirectionalLight("#ffe4b8", 2.6);
  sun.position.set(-9, 16, 13);
  sun.target.position.set(5, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -14, right: 16, top: 12, bottom: -10, near: 1, far: 50 });
  sun.shadow.bias = -0.0004;
  sun.shadow.radius = 4;
  scene.add(sun, sun.target);

  // ---------- materials ----------
  const paperTex = T.paperTexture(T.CREAM, 7);
  paperTex.repeat.set(10, 5);
  const paperWhite = T.paperTexture("#fff9ec", 9);
  const M = {
    table: new THREE.MeshStandardMaterial({ map: paperTex, roughness: 0.95 }),
    paper: new THREE.MeshStandardMaterial({ map: paperWhite, roughness: 0.9, side: THREE.DoubleSide }),
    graph: new THREE.MeshStandardMaterial({ map: T.graphTexture(), roughness: 0.92, side: THREE.DoubleSide }),
    ribbon: new THREE.MeshStandardMaterial({ color: T.PINE, roughness: 0.42, metalness: 0.05 }),
    ribbonPast: new THREE.MeshStandardMaterial({ color: "#7fa58b", roughness: 0.6 }),
    ochre: new THREE.MeshStandardMaterial({ color: T.OCHRE, roughness: 0.48, metalness: 0.05 }),
    ochreDeep: new THREE.MeshStandardMaterial({ color: T.OCHRE_DEEP, roughness: 0.6 }),
    ink: new THREE.MeshStandardMaterial({ color: T.INK, roughness: 0.5 }),
    planks: new THREE.MeshStandardMaterial({ map: T.plankTexture(), roughness: 0.75 }),
    wood: new THREE.MeshStandardMaterial({ color: "#8a5a2b", roughness: 0.8 }),
    gold: new THREE.MeshStandardMaterial({ color: "#d9b24a", roughness: 0.32, metalness: 0.85 }),
    ceramic: new THREE.MeshStandardMaterial({ color: "#f3e6c8", roughness: 0.55 }),
    gap: new THREE.MeshBasicMaterial({ color: T.OCHRE, transparent: true, opacity: 0.32, depthWrite: false }),
  };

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

  // ---------- the table ----------
  const table = new THREE.Mesh(new THREE.PlaneGeometry(140, 70), M.table);
  table.rotation.x = -Math.PI / 2;
  table.position.set(5, 0, -5);
  table.receiveShadow = true;
  root.add(table);

  // ---------- the rate ribbon (real data) ----------
  const qi = S.quoteIndex;
  const i0 = Math.max(0, qi - PRE_H), i1 = Math.min(S.prices.length - 1, qi + POST_H);
  const slice = S.prices.slice(i0, i1 + 1);
  let lo = Infinity, hi = -Infinity;
  for (const [, r] of slice) { lo = Math.min(lo, r); hi = Math.max(hi, r); }
  const yOf = (r: number) => 0.9 + ((r - lo) / (hi - lo)) * 4.4;
  const xOf = (i: number) => (i - qi) * KX;
  const pts = slice.map(([, r], k) => new THREE.Vector3(xOf(i0 + k), yOf(r), 0));
  const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal", 0.5);
  const quoteT = (qi - i0) / (i1 - i0); // curve parameter at the quote
  const winT = (qi + 72 - i0) / (i1 - i0);
  const rib = taperTube(curve, 520, 10, (t) => 0.085 * Math.min(1, t * 14, (1 - t) * 10 + 0.15));
  const ribbon = new THREE.Mesh(rib.geo, M.ribbon);
  ribbon.castShadow = true;
  root.add(ribbon);
  // the paper wall under the line
  const wallPos: number[] = [], wallUv: number[] = [], wallIdx: number[] = [];
  const WS = 360;
  const P = new THREE.Vector3();
  for (let k = 0; k <= WS; k++) {
    curve.getPointAt(k / WS, P);
    wallPos.push(P.x, 0, -0.02, P.x, P.y - 0.05, -0.02);
    wallUv.push(P.x / (KX * 48), 0, P.x / (KX * 48), (P.y - 0.05) / 4.8);
    if (k < WS) { const a = k * 2; wallIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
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
  const growRibbon = (t: number) => {
    ribbon.geometry.setDrawRange(0, Math.floor(clamp(t, 0, 1) * rib.segs) * rib.perSeg);
    wall.geometry.setDrawRange(0, Math.floor(clamp(t, 0, 1) * WS) * 6);
  };
  // the riding marker at the tip: the keeper's eye on the rate
  const tip = new THREE.Group();
  const tipBall = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 16), M.ink);
  const tipRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.03, 8, 48), M.ribbon);
  tip.add(tipBall, tipRing);
  shadowy(tip);
  root.add(tip);

  // day marks on the table
  const ticks = new THREE.Group();
  for (let d = 0; d <= 3; d++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.01, 2.6), d === 0 || d === 3 ? M.ink : M.ochreDeep);
    m.position.set(d * 24 * KX, 0.006, 1.0);
    ticks.add(m);
  }
  root.add(ticks);

  // ---------- labels ----------
  const labels: THREE.Sprite[] = [];
  function label(text: string, o: T.LabelOpts & { h?: number } = {}) {
    const { texture, aspect } = T.labelTexture(F, text, o);
    const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, opacity: 0 });
    const s = new THREE.Sprite(mat);
    const h = o.h ?? 0.42;
    s.scale.set(h * aspect, h, 1);
    s.userData.base = s.scale.clone();
    s.renderOrder = 10;
    labels.push(s);
    root.add(s);
    return s;
  }
  const show = (s: THREE.Sprite, v: number) => {
    (s.material as THREE.SpriteMaterial).opacity = v;
    s.visible = v > 0.01;
    const k = 0.85 + 0.15 * outBack(v);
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
  const counter = new THREE.Mesh(new RoundedBoxGeometry(3.3, 1.15, 1.1, 3, 0.05), [M.planks, M.planks, M.wood, M.wood, M.planks, M.planks]);
  counter.position.set(0, 0.575, 0);
  const top = new THREE.Mesh(new RoundedBoxGeometry(3.55, 0.09, 1.3, 2, 0.03), M.paper);
  top.position.set(0, 1.19, 0.02);
  stall.add(counter, top);
  for (const [x, z] of [[-1.62, -0.55], [1.62, -0.55], [-1.62, 0.95], [1.62, 0.95]]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, z < 0 ? 3.4 : 2.75, 10), M.wood);
    post.position.set(x, (z < 0 ? 3.4 : 2.75) / 2, z);
    stall.add(post);
  }
  // awning: a bent striped cloth from the back posts down over the front
  const awTex = T.awningTexture();
  const awGeo = new THREE.PlaneGeometry(3.7, 1.95, 24, 12);
  {
    const p = awGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      p.setZ(i, -0.12 * Math.sin(((y + 0.975) / 1.95) * Math.PI) + 0.03 * Math.sin(x * 5));
    }
    awGeo.computeVertexNormals();
  }
  const awning = new THREE.Mesh(awGeo, new THREE.MeshStandardMaterial({ map: awTex, side: THREE.DoubleSide, alphaTest: 0.5, roughness: 0.85 }));
  awning.position.set(0, 3.05, 0.25);
  awning.rotation.x = -Math.PI / 2 + 0.42;
  stall.add(awning);
  // bolts of cloth on the counter, the stall's goods
  const boltCols = ["#c2562f", "#2a4f8a", T.OCHRE, "#7a2f4d", T.PINE];
  boltCols.forEach((c, i) => {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.9, 20), new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }));
    b.rotation.z = Math.PI / 2;
    b.rotation.y = 0.15 * (i - 2);
    b.position.set(-1.3 + (i % 3) * 0.06, 1.39 + Math.floor(i / 3) * 0.3, -0.35 + (i % 3) * 0.32 - Math.floor(i / 3) * 0.16);
    stall.add(b);
  });
  shadowy(stall);
  root.add(stall);

  // the price tag on a string from the awning
  const tagPivot = new THREE.Group();
  tagPivot.position.set(STALL.x - 0.6, 2.62, STALL.z + 1.22);
  const string = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.42, 4), M.ink);
  string.position.y = -0.21;
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(1.04, 0.65), new THREE.MeshStandardMaterial({ map: T.priceTagTexture(F, naira(50_000)), transparent: true, roughness: 0.9, side: THREE.DoubleSide }));
  tag.position.y = -0.62;
  tagPivot.add(string, tag);
  shadowy(tagPivot, true, false);
  root.add(tagPivot);

  // the merchant's wallet: a small till on the counter
  const till = new THREE.Group();
  till.position.copy(TILL);
  const tillBody = new THREE.Mesh(new RoundedBoxGeometry(0.85, 0.42, 0.6, 3, 0.06), M.ink);
  tillBody.position.y = 0.21;
  const tillSlot = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.1), M.gold);
  tillSlot.position.set(0, 0.425, 0);
  till.add(tillBody, tillSlot);
  shadowy(till);
  root.add(till);
  const tillLabel = label("Merchant", { tone: "ink", size: 40, h: 0.36, sub: "wallet" });
  tillLabel.position.set(TILL.x + 0.1, TILL.y + 1.0, TILL.z + 0.1);
  const paidLabel = label("Paid in full", { tone: "pine", sub: `${solAmt(S.sol)} · ${naira(50_000)}`, h: 0.5 });
  paidLabel.position.set(TILL.x + 0.2, TILL.y + 1.15, TILL.z + 0.2);
  const keptLabel = label(`Holds ${naira(S.heldNgn)}`, { tone: "pine", sub: `+${solAmt(S.payoutSol)} from the pool`, h: 0.5 });
  keptLabel.position.set(TILL.x + 1.5, TILL.y + 1.05, TILL.z + 0.3);

  // ---------- the quote: pin + floor beam ----------
  const yQ = yOf(S.quoteRate), yF = yOf(S.floorRate), yS = yOf(S.settleRate);
  const pin = new THREE.Group();
  const pinHead = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), M.ochre);
  const pinStem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.0, 8), M.ink);
  pinStem.position.y = -0.5;
  pinHead.position.y = 0;
  pin.add(pinHead, pinStem);
  shadowy(pin);
  root.add(pin);
  const quoteLabel = label(`${naira(S.quoteRate)} per SOL`, { tone: "paper", sub: "CoinGecko rate, written onchain", h: 0.5 });
  quoteLabel.position.set(0.2, yQ + 1.15, 0.2);

  const beamLen = WIN_X;
  const beamGeo = new RoundedBoxGeometry(beamLen, 0.2, 0.44, 3, 0.06);
  beamGeo.translate(beamLen / 2, 0, 0);
  const beam = new THREE.Mesh(beamGeo, M.ochre);
  beam.position.set(0, yF, BEAM_Z);
  shadowy(beam);
  root.add(beam);
  const legs = new THREE.Group();
  for (const x of [0.4, beamLen - 0.4]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, yF, 10), M.ochreDeep);
    leg.position.set(x, yF / 2, BEAM_Z);
    legs.add(leg);
  }
  shadowy(legs);
  root.add(legs);
  const floorLabel = label(`Floor ${naira(S.floorRate)}`, { tone: "ochre", sub: `${STORY_BAND_BPS / 100}% band · 72 hours`, h: 0.5 });
  floorLabel.position.set(3.4, yF - 0.62, BEAM_Z + 0.4);

  // ---------- the pool ----------
  const pool = new THREE.Group();
  pool.position.copy(POOL);
  const basinPts = [
    [0, 0.02], [1.45, 0.02], [1.6, 0.12], [1.66, 0.55], [1.74, 0.62], [1.74, 0.7], [1.56, 0.7], [1.5, 0.6], [1.4, 0.18], [0, 0.16],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const basin = new THREE.Mesh(new THREE.LatheGeometry(basinPts, 72), M.ceramic);
  const ripples = T.rippleTexture();
  ripples.repeat.set(2, 2);
  const waterMat = new THREE.MeshPhysicalMaterial({ color: "#2f8a5c", roughness: 0.12, metalness: 0, clearcoat: 1, bumpMap: ripples, bumpScale: 0.6, transparent: true, opacity: 0.86 });
  const water = new THREE.Mesh(new THREE.CircleGeometry(1.55, 64), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.48;
  pool.add(basin, water);
  shadowy(pool);
  root.add(pool);
  const poolLabel = label("Guarantee pool", { tone: "pine", sub: "premiums in, top-ups out", h: 0.48 });
  poolLabel.position.set(POOL.x, 1.55, POOL.z + 0.4);
  const premLabel = label(`+${solAmt(S.premiumSol)} premium`, { tone: "paper", h: 0.36, size: 40 });
  premLabel.position.set(POOL.x + 0.9, 2.15, POOL.z + 0.4);

  // ---------- coins ----------
  const coinFace = T.coinTexture(F);
  const coinGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.055, 36);
  const coinMats = [M.gold, new THREE.MeshStandardMaterial({ map: coinFace, roughness: 0.35, metalness: 0.3 }), new THREE.MeshStandardMaterial({ map: coinFace, roughness: 0.35, metalness: 0.3 })];
  const makeCoin = () => {
    const c = new THREE.Mesh(coinGeo, coinMats);
    c.castShadow = true;
    root.add(c);
    return c;
  };
  // coins resting in the pool
  const poolCoins: THREE.Mesh[] = [];
  for (let i = 0; i < 9; i++) {
    const c = makeCoin();
    const a = i * 2.4, r = 0.35 + (i % 4) * 0.25;
    c.position.set(POOL.x + Math.cos(a) * r, 0.2 + (i % 3) * 0.05, POOL.z + Math.sin(a) * r);
    c.rotation.set(0.1 * (i % 3), a, 0.08 * (i % 2));
    poolCoins.push(c);
  }
  const payCoins = Array.from({ length: 6 }, makeCoin);
  const premiumCoin = makeCoin();
  const topUpCoins = Array.from({ length: 3 }, makeCoin);

  // the buyer's phone
  const phone = new THREE.Group();
  const phoneBody = new THREE.Mesh(new RoundedBoxGeometry(0.8, 1.6, 0.09, 4, 0.08), M.ink);
  const screenM = new THREE.MeshBasicMaterial({ map: T.phoneTexture(F, naira(50_000), solAmt(S.sol)), toneMapped: false });
  const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.44), screenM);
  screenMesh.position.z = 0.047;
  phone.add(phoneBody, screenMesh);
  shadowy(phone, true, false);
  root.add(phone);

  // ---------- the keeper's two reads at window close ----------
  const reads = [0, 1].map((k) => {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42 + k * 0.2, 0.028, 8, 64), k ? M.ink : M.ribbon);
    g.add(ring);
    g.position.set(WIN_X, yS, 0);
    root.add(g);
    return g;
  });
  const readLabel = label("Two CoinGecko reads agree", { tone: "ink", sub: `settled at ${naira(S.settleRate)} per SOL`, h: 0.5 });
  readLabel.position.set(WIN_X + 0.2, yS - 1.05, 0.6);

  // ---------- the slip: the gap under the floor ----------
  const gapH = Math.max(0.05, yF - yS);
  const gapGeo = new THREE.BoxGeometry(0.5, gapH, 0.5);
  gapGeo.translate(0, -gapH / 2, 0);
  const gap = new THREE.Mesh(gapGeo, M.gap);
  gap.position.set(WIN_X, yF - 0.1, 0.3);
  gap.renderOrder = 5;
  root.add(gap);
  const slipLabel = label(`${S.slipPct.toFixed(1)}% slip`, { tone: "ochre", sub: `${naira(S.floorRate - S.settleRate)} under the floor, per SOL`, h: 0.52 });
  slipLabel.position.set(WIN_X - 2.4, (yF + yS) / 2 - 0.1, 1.1);

  // ---------- the catch: the arc from the pool back to the stall ----------
  const arcCurve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(POOL.x - 0.3, 0.7, POOL.z),
    new THREE.Vector3(POOL.x - 2.5, 7.9, POOL.z - 0.4),
    new THREE.Vector3(TILL.x + 3.6, 7.6, TILL.z + 0.2),
    new THREE.Vector3(TILL.x + 0.05, TILL.y + 0.55, TILL.z),
  );
  const arc = taperTube(arcCurve, 240, 10, (t) => 0.02 + 0.075 * Math.sin(Math.PI * Math.min(1, t * 1.06)) * (1 - 0.55 * t));
  const arcMesh = new THREE.Mesh(arc.geo, M.ribbon);
  arcMesh.castShadow = true;
  root.add(arcMesh);
  const growArc = (t: number) => arcMesh.geometry.setDrawRange(0, Math.floor(clamp(t, 0, 1) * arc.segs) * arc.perSeg);

  // ---------- the receipt ----------
  const receiptTex = T.receiptTexture(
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
  const receiptGeo = new THREE.PlaneGeometry(0.8, 1.22);
  receiptGeo.translate(0, -0.61, 0);
  const receipt = new THREE.Mesh(receiptGeo, new THREE.MeshStandardMaterial({ map: receiptTex, transparent: true, roughness: 0.9, side: THREE.DoubleSide }));
  receipt.position.set(TILL.x - 0.05, TILL.y + 0.2, TILL.z + 0.31);
  receipt.castShadow = true;
  root.add(receipt);

  // ---------- market props: crates, a basket, a stool ----------
  const props = new THREE.Group();
  const crateMat = new THREE.MeshStandardMaterial({ color: "#c8a46a", roughness: 0.85 });
  for (const [x, z, y, r] of [[-7.6, 1.2, 0, 0.2], [-7.5, 1.3, 0.62, -0.1], [-2.9, 2.6, 0, 0.5]] as const) {
    const c = new THREE.Mesh(new RoundedBoxGeometry(0.85, 0.6, 0.65, 2, 0.04), crateMat);
    c.position.set(x, y + 0.3, z);
    c.rotation.y = r;
    props.add(c);
    for (let k = 0; k < 3; k++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.87, 0.05, 0.67), M.wood);
      slat.position.set(x, y + 0.12 + k * 0.18, z);
      slat.rotation.y = r;
      props.add(slat);
    }
  }
  const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.32, 0.32, 24, 1, true), new THREE.MeshStandardMaterial({ color: "#a8773d", roughness: 0.9, side: THREE.DoubleSide }));
  basket.position.set(-7.55, 1.38, 1.3);
  props.add(basket);
  const tomato = new THREE.MeshStandardMaterial({ color: "#c8402a", roughness: 0.45 });
  for (let k = 0; k < 9; k++) {
    const t = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), tomato);
    const a = k * 2.1, r = k < 6 ? 0.22 : 0.06;
    t.position.set(-7.55 + Math.cos(a) * r, 1.5 + (k >= 6 ? 0.1 : 0), 1.3 + Math.sin(a) * r);
    props.add(t);
  }
  const stool = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 24), M.wood);
  seat.position.y = 0.62;
  stool.add(seat);
  for (let k = 0; k < 3; k++) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.62, 8), M.wood);
    const a = (k / 3) * Math.PI * 2;
    leg.position.set(Math.cos(a) * 0.22, 0.31, Math.sin(a) * 0.22);
    stool.add(leg);
  }
  stool.position.set(-6.0, 0, -0.4);
  props.add(stool);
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
    [0.17, [-0.6, 5.0, 11.5], [2.6, 3.3, 0.4]],
    [0.29, [-4.2, 3.4, 8.2], [-4.6, 1.8, 1.8]],
    [0.43, [3.0, 6.6, 13.5], [5.0, 3.0, 0.2]],
    [0.53, [11.0, 6.2, 12.5], [11.5, 2.9, 0.0]],
    [0.62, [16.6, 4.3, 7.8], [14.0, 3.0, 0.4]],
    [0.74, [11.5, 6.0, 15.5], [6.0, 3.3, 1.6]],
    [0.82, [0.5, 5.0, 12.0], [-2.0, 2.8, 1.4]],
    [0.905, [-3.3, 3.3, 5.4], [-4.1, 1.45, 2.3]],
    [0.98, [5.0, 6.6, 26.0], [5.0, 3.3, 0.5]],
    [1.0, [5.0, 6.6, 26.0], [5.0, 3.3, 0.5]],
  ];
  const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3();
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
  let zoomBase = 1;
  function applyView() {
    camera.aspect = W / H;
    if (region) {
      const rw = Math.max(80, region.x1 - region.x0), rh = Math.max(80, region.y1 - region.y0);
      const cx = (region.x0 + region.x1) / 2, cy = (region.y0 + region.y1) / 2;
      camera.setViewOffset(W, H, W / 2 - cx, H / 2 - cy, W, H);
      // keep the subject inside the free part: fit the region's smaller side
      zoomBase = Math.min(rw / W, (rh / H) * 1.05, 1.0);
      const portrait = W / H < 0.9;
      if (portrait) zoomBase *= 0.62;
    } else {
      camera.clearViewOffset();
      zoomBase = W / H < 0.9 ? 0.62 : 1;
    }
    camera.zoom = Math.max(0.3, zoomBase);
    camera.updateProjectionMatrix();
  }

  // ---------- the choreography ----------
  const tmp = new THREE.Vector3();
  const startOfPay = new THREE.Vector3(STALL.x + 0.15, 1.95, STALL.z + 2.0);
  function along(out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, t: number, lift: number) {
    out.lerpVectors(a, b, t);
    out.y += Math.sin(Math.PI * t) * lift;
    return out;
  }
  let time = 0;

  function pose(p: number) {
    const [s1, s2, s3, s4, s5, s6] = STEP_AT;
    cameraAt(p);
    camera.position.copy(camPos);
    camera.lookAt(camTgt);

    // ribbon: history up to the quote, then the 72 hours unroll in step 3
    const g = p < s3 ? quoteT : p < s4 ? lerp(quoteT, winT, smooth(seg(p, s3 + 0.01, s4 - 0.015))) : lerp(winT, 1, smooth(seg(p, s6 + 0.02, 0.97)));
    growRibbon(g);
    curve.getPointAt(clamp(g, 0.001, 1), tmp);
    tip.position.copy(tmp);
    tipRing.rotation.set(Math.PI / 2, 0, time * 1.4);
    tipRing.rotation.x = Math.PI / 2 + Math.sin(time * 2) * 0.2;
    const tipOn = seg(p, s3 - 0.02, s3 + 0.02) * (1 - seg(p, s4 + 0.02, s4 + 0.05));
    tip.visible = tipOn > 0.01;
    tip.scale.setScalar(Math.max(0.001, tipOn));
    dayLabels.forEach((s, d) => show(s, seg(p, s3 + 0.03 + d * 0.035, s3 + 0.05 + d * 0.035) * (1 - seg(p, s5 - 0.02, s5 + 0.01))));
    ticks.visible = p > s3;
    axis.forEach((a) => show(a, 1 - seg(p, s6, s6 + 0.04)));

    // step 1: the tag swings in, the rate is pinned, the floor runs out
    const tagIn = 1;
    tagPivot.scale.setScalar(Math.max(0.001, tagIn));
    tagPivot.rotation.z = Math.sin(time * 1.3) * 0.05 + Math.sin(seg(p, s1 - 0.02, s1 + 0.04) * Math.PI) * 0.35;
    tagPivot.rotation.y = Math.sin(time * 0.9) * 0.08;
    const pinIn = outCubic(seg(p, s1 + 0.01, s1 + 0.045));
    pin.position.set(0, yQ + 0.5 + (1 - pinIn) * 3.5, 0.02);
    pin.visible = pinIn > 0;
    show(quoteLabel, seg(p, s1 + 0.035, s1 + 0.06) * (1 - seg(p, s3 - 0.02, s3 + 0.01)));
    const beamIn = outCubic(seg(p, s1 + 0.05, s1 + 0.115));
    beam.scale.set(Math.max(0.001, beamIn), 1, 1);
    beam.visible = beamIn > 0;
    legs.visible = beamIn > 0.95;
    show(floorLabel, seg(p, s1 + 0.1, s1 + 0.125) * (1 - seg(p, s2, s2 + 0.03)) + seg(p, s4, s4 + 0.03) * (1 - seg(p, s5 - 0.01, s5 + 0.02)));
    // the premium coin flips from the stall into the pool
    const prem = seg(p, s1 + 0.115, s2 - 0.005);
    premiumCoin.visible = prem > 0;
    along(premiumCoin.position, tmp.set(TILL.x + 0.2, TILL.y + 0.6, TILL.z), new THREE.Vector3(POOL.x + 0.3, 0.55, POOL.z + 0.2), smooth(prem), 4.5);
    premiumCoin.rotation.set(time * 0 + prem * 14, prem * 3, 0);
    show(poolLabel, seg(p, s1 + 0.12, s1 + 0.14) * (1 - seg(p, s2 + 0.02, s2 + 0.05)) + seg(p, s5 - 0.02, s5) * (1 - seg(p, s5 + 0.1, s5 + 0.13)));
    show(premLabel, seg(p, s2 - 0.02, s2) * (1 - seg(p, s2 + 0.03, s2 + 0.05)));

    // step 2: the buyer pays in full, straight to the merchant
    const phIn = outBack(seg(p, s2, s2 + 0.035)) * (1 - seg(p, s3 - 0.03, s3));
    phone.visible = phIn > 0.01;
    phone.scale.setScalar(Math.max(0.001, phIn));
    phone.position.set(STALL.x + 0.15, 1.95 + Math.sin(time * 1.6) * 0.03, STALL.z + 2.0);
    phone.rotation.set(-0.12, 0.25, 0.04);
    payCoins.forEach((c, i) => {
      const t = seg(p, s2 + 0.04 + i * 0.012, s2 + 0.085 + i * 0.012);
      c.visible = t > 0 && t < 1;
      along(c.position, startOfPay, tmp.set(TILL.x, TILL.y + 0.5, TILL.z), outCubic(t), 1.1);
      c.rotation.set(Math.PI / 2 - t * 1.5, 0, t * 9);
    });
    show(tillLabel, seg(p, s2 - 0.01, s2 + 0.02) * (1 - seg(p, s2 + 0.1, s2 + 0.12)));
    show(paidLabel, seg(p, s2 + 0.12, s2 + 0.14) * (1 - seg(p, s3 + 0.01, s3 + 0.04)));

    // step 3: the keeper's two reads land at window close
    reads.forEach((r, k) => {
      const t = outBack(seg(p, s4 - 0.06 + k * 0.012, s4 - 0.025 + k * 0.012)) * (1 - seg(p, s5 + 0.02, s5 + 0.05));
      r.visible = t > 0.01;
      r.scale.setScalar(Math.max(0.001, t));
      r.rotation.set(Math.PI / 2 + (k ? 0.5 : -0.4) + Math.sin(time * 1.5 + k) * 0.15, time * (k ? -0.9 : 0.7), 0);
    });
    show(readLabel, seg(p, s4 - 0.02, s4 + 0.005) * (1 - seg(p, s5 - 0.01, s5 + 0.02)));

    // step 4: the slip, the gap between the floor and the rate fills amber
    const gp = outCubic(seg(p, s4 + 0.015, s4 + 0.06));
    gap.visible = gp > 0.01;
    gap.scale.set(1, Math.max(0.001, gp), 1);
    M.gap.opacity = 0.42 * (1 - 0.6 * seg(p, s6, s6 + 0.05));
    show(slipLabel, seg(p, s4 + 0.05, s4 + 0.075) * (1 - seg(p, s5 + 0.03, s5 + 0.06)));

    // step 5: the pool pays the difference, up and over to the stall
    growArc(smooth(seg(p, s5 + 0.005, s5 + 0.085)));
    arcMesh.visible = p > s5;
    topUpCoins.forEach((c, i) => {
      const t = seg(p, s5 + 0.05 + i * 0.018, s5 + 0.13 + i * 0.018);
      c.visible = t > 0 && t < 1;
      arcCurve.getPointAt(smooth(t), c.position);
      c.position.y += 0.12;
      c.rotation.set(Math.PI / 2, 0, t * 12);
    });
    water.position.y = 0.48 - 0.06 * seg(p, s5 + 0.04, s5 + 0.12) + 0.04 * seg(p, s1 + 0.15, s2);
    show(keptLabel, seg(p, s5 + 0.13, s5 + 0.15) * (1 - seg(p, s6, s6 + 0.03)));

    // step 6: the receipt prints
    const rp = outCubic(seg(p, s6 + 0.01, s6 + 0.08));
    receipt.visible = rp > 0.01;
    receipt.scale.set(1, Math.max(0.001, rp), 1);
    receipt.rotation.set(-1.22, 0, 0.04 + Math.sin(time) * 0.006);

    // water shimmer
    ripples.offset.set(time * 0.02, time * 0.013);
  }

  // ---------- loop ----------
  let target = 0, cur = 0, active = false, raf = 0, last = performance.now();
  function frame(now: number) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    const k = 1 - Math.pow(0.0009, dt); // frame-rate independent easing
    cur += (target - cur) * k;
    if (Math.abs(target - cur) < 0.00005) cur = target;
    pose(cur);
    renderer.render(scene, camera);
    onFrame(cur);
    if (active) raf = requestAnimationFrame(frame);
  }
  function kick() {
    if (!raf && active) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }

  return {
    setProgress(p) { target = clamp(p, 0, 1); kick(); },
    jump(p) { target = cur = clamp(p, 0, 1); pose(cur); renderer.render(scene, camera); onFrame(cur); },
    setActive(on) {
      active = on;
      if (on) kick();
      else if (raf) { cancelAnimationFrame(raf); raf = 0; }
    },
    resize(w, h) {
      W = Math.max(1, w); H = Math.max(1, h);
      renderer.setSize(W, H, false);
      applyView();
      if (!active) { pose(cur); renderer.render(scene, camera); }
    },
    setRegion(r) { region = r; applyView(); if (!active) { pose(cur); renderer.render(scene, camera); } },
    still(p) {
      active = false;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      target = cur = p;
      time = 1.2;
      pose(p);
      renderer.render(scene, camera);
      onFrame(p);
    },
    info() { return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }; },
    dispose() {
      active = false;
      if (raf) cancelAnimationFrame(raf);
      renderer.dispose();
      pmrem.dispose();
    },
  };
}
