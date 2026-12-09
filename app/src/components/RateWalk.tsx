"use client";

// THE RATE WALK. A pinned scene driven by scroll progress: the visitor walks
// along the SOL/NGN price line itself. A merchant's naira price tag stays
// pinned steady while the rate swings behind it; mid walk the line dips
// below the band floor and the guarantee pool fills the gap; the walk ends
// at the receipt. Motion is transform and opacity only, driven by scroll
// progress (no scroll event handlers, no layout reads in a loop), and the
// scene respects prefers-reduced-motion with a static version.

import { useEffect, useRef, useState } from "react";
import {
  motion,
  useReducedMotion,
  useScroll,
  useTransform,
  type MotionValue,
} from "motion/react";

// Rate space: 92 to 104 NGN (stylised), mapped onto a 1000 x 380 viewBox.
const RATE_MIN = 92;
const RATE_MAX = 104;
function rateToY(rate: number): number {
  return 330 - ((rate - RATE_MIN) / (RATE_MAX - RATE_MIN)) * 280;
}

const FLOOR_RATE = 98; // quote rate 100 with a 2% band
const FLOOR_Y = rateToY(FLOOR_RATE);

const POINTS: [number, number][] = [
  [0, 100.5],
  [120, 101.6],
  [240, 99.9],
  [360, 102.2],
  [470, 100.9],
  [560, 99.1],
  [640, 96.5],
  [720, 95.3],
  [800, 96.9],
  [900, 98.7],
  [1000, 99.5],
].map(([x, r]) => [x, rateToY(r)] as [number, number]);

function buildPath(points: [number, number][]): string {
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2[0]} ${p2[1]}`;
  }
  return d;
}

const PATH_D = buildPath(POINTS);

// Sampled points along the polyline through the control points, so the
// walker dot can be placed with transforms computed from scroll progress.
const SAMPLES: [number, number][] = (() => {
  const out: [number, number][] = [];
  const steps = 400;
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const seg = Math.min(POINTS.length - 2, Math.floor(t * (POINTS.length - 1)));
    const local = t * (POINTS.length - 1) - seg;
    const [x1, y1] = POINTS[seg];
    const [x2, y2] = POINTS[seg + 1];
    out.push([x1 + (x2 - x1) * local, y1 + (y2 - y1) * local]);
  }
  return out;
})();

function pointAt(t: number): [number, number] {
  const idx = Math.max(0, Math.min(SAMPLES.length - 1, Math.round(t * (SAMPLES.length - 1))));
  return SAMPLES[idx];
}

const BEATS = [
  {
    n: "1",
    title: "The quote",
    body: "A price in naira. The CoinGecko rate at that moment, the band and the window are written onchain, where anyone can check them.",
  },
  {
    n: "2",
    title: "Paid in full, instantly",
    body: "The buyer pays the merchant directly, the whole amount, at checkout. Nothing is locked up and nothing waits.",
  },
  {
    n: "3",
    title: "The keeper watches",
    body: "When the window closes, the keeper reads the CoinGecko rate twice, from two sources, and only acts when they agree.",
  },
  {
    n: "4",
    title: "The pool tops up",
    body: "If the rate slipped past the band, the guarantee pool pays the merchant the difference. Automatically. No claim to file.",
  },
];

function Caption({
  progress,
  range,
  beat,
  stayVisible = false,
}: {
  progress: MotionValue<number>;
  range: [number, number];
  beat: (typeof BEATS)[number];
  stayVisible?: boolean;
}) {
  const opacity = useTransform(
    progress,
    stayVisible
      ? [range[0], range[0] + 0.04]
      : [range[0], range[0] + 0.04, range[1] - 0.04, range[1]],
    stayVisible ? [0, 1] : [0, 1, 1, 0],
  );
  const y = useTransform(progress, [range[0], range[0] + 0.04], [16, 0]);
  return (
    <motion.div style={{ opacity, y }} className="absolute inset-x-0 bottom-0 px-1">
      <p className="text-sm font-semibold text-emerald-700">Step {beat.n}</p>
      <h3 className="mt-1 text-xl font-semibold text-balance text-neutral-900 sm:text-2xl">
        {beat.title}
      </h3>
      <p className="mt-1 max-w-md text-sm text-pretty text-neutral-600 sm:text-base">
        {beat.body}
      </p>
    </motion.div>
  );
}

function Scene({ progress, isMobile }: { progress: MotionValue<number>; isMobile: boolean }) {
  const draw = useTransform(progress, [0.04, 0.92], [0, 1]);
  // On phone width the scene is rendered at 200% width and the camera pans
  // to follow the walker, so labels stay legible instead of shrinking.
  const camX = useTransform(draw, (t) => {
    if (!isMobile) return "0%";
    const pct = pointAt(t)[0] / 10; // walker position, percent of scene width
    const shift = Math.max(0, Math.min(50, pct - 25));
    return `${-shift}%`;
  });
  const dotX = useTransform(draw, (t) => pointAt(t)[0]);
  const dotY = useTransform(draw, (t) => pointAt(t)[1]);
  const gapOpacity = useTransform(progress, [0.56, 0.66, 0.9], [0, 1, 1]);
  const payCoinX = useTransform(progress, [0.27, 0.4], [70, 905]);
  const payCoinOpacity = useTransform(progress, [0.26, 0.29, 0.4, 0.44], [0, 1, 1, 0]);
  const topCoinX = useTransform(progress, [0.68, 0.82], [500, 905]);
  const topCoinY = useTransform(progress, [0.68, 0.82], [322, 300]);
  const topCoinOpacity = useTransform(progress, [0.67, 0.7, 0.82, 0.86], [0, 1, 1, 0]);
  const receiptOpacity = useTransform(progress, [0.86, 0.96], [0, 1]);
  const receiptY = useTransform(progress, [0.86, 0.96], [14, 0]);
  const hintOpacity = useTransform(progress, [0, 0.06], [1, 0]);

  // The dip region between the floor line and the price line.
  const dipPath = (() => {
    const dip = SAMPLES.filter(([x, y]) => x >= 596 && x <= 862 && y > FLOOR_Y);
    if (dip.length < 2) return "";
    const top = dip.map(([x]) => `${x},${FLOOR_Y}`).join(" ");
    const bottom = dip.map(([x, y]) => `${x},${y}`).reverse().join(" ");
    return `M ${top} L ${bottom} Z`;
  })();

  return (
    <div className="relative">
      <div className="overflow-hidden">
      <motion.div style={{ x: camX }} className={isMobile ? "w-[200%]" : "w-full"}>
      <svg
        viewBox="0 0 1000 380"
        className="w-full"
        role="img"
        aria-label="A price line that swings while a naira price tag stays steady, dips below its band floor, and is topped up by the guarantee pool"
      >
        {/* band floor */}
        <line x1="0" y1={FLOOR_Y} x2="1000" y2={FLOOR_Y} stroke="#059669" strokeWidth="2" strokeDasharray="8 8" opacity="0.7" />
        <text x="992" y={FLOOR_Y - 12} fontSize="19" fill="#047857" textAnchor="end">
          Band floor: the lowest rate the pool defends
        </text>
        {/* the gap the pool fills */}
        <motion.path d={dipPath} fill="#059669" style={{ opacity: gapOpacity }} />
        {/* full line, faint */}
        <path d={PATH_D} fill="none" stroke="#d4d4d4" strokeWidth="3" />
        {/* drawn line */}
        <motion.path
          d={PATH_D}
          fill="none"
          stroke="#171717"
          strokeWidth="3.5"
          strokeLinecap="round"
          style={{ pathLength: draw }}
        />
        {/* walker dot */}
        <motion.circle r="9" fill="#059669" stroke="#ffffff" strokeWidth="3" style={{ x: dotX, y: dotY }} />
        {/* payment coin, beat 2 */}
        <motion.g style={{ x: payCoinX, opacity: payCoinOpacity }}>
          <circle cy="300" r="15" fill="#171717" />
          <text y="306" textAnchor="middle" fontSize="15" fill="#ffffff">₦</text>
        </motion.g>
        {/* top-up coin, beat 4 */}
        <motion.g style={{ x: topCoinX, y: topCoinY, opacity: topCoinOpacity }}>
          <circle r="15" fill="#059669" />
          <text y="6" textAnchor="middle" fontSize="15" fill="#ffffff">+</text>
        </motion.g>
        {/* guarantee pool */}
        <g>
          <rect x="425" y="318" width="150" height="42" rx="10" fill="#ecfdf5" stroke="#059669" strokeWidth="1.5" />
          <text x="500" y="346" textAnchor="middle" fontSize="18" fill="#065f46">Guarantee pool</text>
        </g>
        {/* the till */}
        <g>
          <rect x="852" y="272" width="118" height="62" rx="10" fill="#171717" />
          <text x="911" y="300" textAnchor="middle" fontSize="17" fill="#ffffff">Merchant</text>
          <text x="911" y="321" textAnchor="middle" fontSize="17" fill="#ffffff">till</text>
        </g>
        {/* the receipt at the end of the walk */}
        <motion.g style={{ opacity: receiptOpacity, y: receiptY }}>
          <rect x="742" y="18" width="228" height="86" rx="12" fill="#ffffff" stroke="#e5e5e5" strokeWidth="1.5" />
          <text x="762" y="48" fontSize="16" fontWeight="600" fill="#171717">Receipt is public</text>
          <text x="762" y="72" fontSize="14" fill="#525252">Both rates, the maths,</text>
          <text x="762" y="90" fontSize="14" fill="#525252">and the payout, on record.</text>
        </motion.g>
      </svg>
      </motion.div>
      </div>

      {/* the pinned price tag: it does not move, that is the product */}
      <div className="absolute left-2 top-2 rounded-2xl border border-neutral-200 bg-white px-4 py-3 shadow-sm sm:left-6 sm:top-6">
        <p className="text-xs text-neutral-500">Merchant&apos;s price tag</p>
        <p className="text-xl font-semibold tabular-nums text-neutral-900 sm:text-2xl">₦50,000</p>
        <p className="text-xs text-emerald-700">stays ₦50,000</p>
      </div>

      <motion.p
        style={{ opacity: hintOpacity }}
        className="absolute right-2 top-3 text-sm text-neutral-500 sm:right-6 sm:top-7"
        aria-hidden
      >
        Scroll to walk the rate <i className="fa-solid fa-arrow-down ml-1 animate-bounce" />
      </motion.p>
    </div>
  );
}

export default function RateWalk() {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLElement>(null);
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start start", "end end"],
  });

  if (reduce) {
    return (
      <section aria-label="How Caparra works" className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
        <h2 className="text-2xl font-semibold text-balance text-neutral-900">
          The naira price you quote is the naira price you keep.
        </h2>
        <p className="mt-2 max-w-xl text-pretty text-neutral-600">
          The merchant is paid in full at checkout. The pool only tops up later if the rate slips.
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {BEATS.map((b) => (
            <div key={b.n} className="rounded-2xl border border-neutral-200 bg-white p-4">
              <p className="text-sm font-semibold text-emerald-700">Step {b.n}</p>
              <h3 className="mt-1 font-semibold text-neutral-900">{b.title}</h3>
              <p className="mt-1 text-sm text-pretty text-neutral-600">{b.body}</p>
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section ref={ref} aria-label="How Caparra works" className="relative h-[420vh]">
      <div className="sticky top-0 flex h-dvh flex-col justify-center overflow-hidden">
        <div className="mx-auto w-full max-w-5xl px-4 sm:px-6">
          <h2 className="max-w-2xl text-3xl font-semibold text-balance text-neutral-900 sm:text-5xl">
            The naira price you quote is the naira price you keep.
          </h2>
          <p className="mt-3 max-w-xl text-pretty text-neutral-600 sm:text-lg">
            The merchant is paid in full at checkout. The pool only tops up later if the rate slips.
            Walk the rate and watch it happen.
          </p>
          <div className="relative mt-4">
            <Scene progress={scrollYProgress} isMobile={isMobile} />
            <div className="relative mt-2 h-32 sm:h-28">
              <Caption progress={scrollYProgress} range={[0.02, 0.26]} beat={BEATS[0]} />
              <Caption progress={scrollYProgress} range={[0.26, 0.5]} beat={BEATS[1]} />
              <Caption progress={scrollYProgress} range={[0.5, 0.72]} beat={BEATS[2]} />
              <Caption progress={scrollYProgress} range={[0.72, 1]} beat={BEATS[3]} stayVisible />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
