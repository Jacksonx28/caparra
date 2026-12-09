"use client";

// THE HERO FILM. A scroll-scrubbed journey through four photorealistic
// keyframe stills (public/hero/frame-1.jpg .. frame-4.jpg): a Lagos market
// stall, a gold coin tipping on the counter, the coin caught inside the
// amber pool glow, and the coin resting safe on a paper receipt. There is
// no video file and no timeline playback: scroll progress drives the
// camera. Each frame gets a slow dolly move (scale and drift, transforms
// only) and frames overlap in crossfades, so the four stills read as one
// travelling shot, the way Sentenza's hero travels through its scenes.
// Until the frames land, a flat pine poster panel sits in the same frame,
// so the layout, captions and timing are final either way.

import { useState } from "react";
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
  type MotionValue,
} from "motion/react";
import { useRef } from "react";

export const HERO_FRAME_PATHS = [
  "/hero/frame-1.jpg",
  "/hero/frame-2.jpg",
  "/hero/frame-3.jpg",
  "/hero/frame-4.jpg",
] as const;

interface FrameSpec {
  src: string;
  alt: string;
  scene: string;
  /** scroll window the frame lives in */
  window: [number, number];
  /** dolly zoom across the window; frame 4 runs backwards: the pull-back out */
  zoom: [number, number];
  driftX: [string, string];
  driftY: [string, string];
}

const FRAMES: FrameSpec[] = [
  {
    src: HERO_FRAME_PATHS[0],
    alt: "A wide Lagos market stall counter in warm morning light, goods stacked behind it",
    scene: "The market stall",
    window: [0, 0.34],
    zoom: [1.07, 1.17],
    driftX: ["0%", "-1.5%"],
    driftY: ["0%", "-1%"],
  },
  {
    src: HERO_FRAME_PATHS[1],
    alt: "Close on a gold coin on the deep green counter, tipping as it is paid over",
    scene: "The coin tips",
    window: [0.24, 0.59],
    zoom: [1.05, 1.3],
    driftX: ["1%", "-1%"],
    driftY: ["0%", "-2%"],
  },
  {
    src: HERO_FRAME_PATHS[2],
    alt: "Inside a warm amber glow, the coin caught and held, gentle ripples around it",
    scene: "The pool catches it",
    window: [0.49, 0.84],
    zoom: [1.08, 1.19],
    driftX: ["-1%", "1%"],
    driftY: ["-1%", "0%"],
  },
  {
    src: HERO_FRAME_PATHS[3],
    alt: "Pulling back out: the coin resting safe on a paper receipt on the counter",
    scene: "Safe on the receipt",
    window: [0.74, 1],
    zoom: [1.26, 1.06],
    driftX: ["0%", "0%"],
    driftY: ["-2%", "0%"],
  },
];

const BEATS = [
  {
    n: "1",
    title: "The quote",
    body: "A merchant names her price in naira. The CoinGecko rate at that moment, the band and the window are written onchain, where anyone can check them.",
    why: "The price is promised in naira, so everyone knows exactly what was agreed.",
    range: [0.02, 0.29] as [number, number],
  },
  {
    n: "2",
    title: "Paid in full, instantly",
    body: "The buyer pays the merchant directly, the whole amount, at checkout. Nothing is locked up and nothing waits.",
    why: "The merchant never waits for her money. It lands the moment the sale happens.",
    range: [0.29, 0.54] as [number, number],
  },
  {
    n: "3",
    title: "The keeper watches",
    body: "When the window closes, the keeper reads the CoinGecko rate twice, from two sources, and only acts when they agree.",
    why: "Rates keep moving after the sale. That movement is the risk Caparra exists to carry.",
    range: [0.54, 0.79] as [number, number],
  },
  {
    n: "4",
    title: "The pool tops up",
    body: "If the rate slipped past the band, the guarantee pool pays the merchant the difference, on its own, and the receipt is public.",
    why: "When the rate slips past the band, the difference arrives on its own. No claim to file.",
    range: [0.79, 1] as [number, number],
  },
];

function Poster() {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#173f35] px-6 text-center">
      <span className="flex size-20 items-center justify-center rounded-full border-4 border-amber-500 bg-amber-400/10 text-3xl font-semibold text-amber-400">
        ₦
      </span>
      <p className="mt-5 max-w-sm text-lg font-semibold text-balance text-[#faf6ee]">
        One payment, followed all the way.
      </p>
      <p className="mt-1 max-w-sm text-sm text-pretty text-[#cfd8cf]">
        The market stall, the tipping coin, the pool that catches it, and the receipt it rests on.
      </p>
    </div>
  );
}

function FrameLayer({
  progress,
  frame,
  index,
  onLoad,
}: {
  progress: MotionValue<number>;
  frame: FrameSpec;
  index: number;
  onLoad: () => void;
}) {
  const [missing, setMissing] = useState(false);
  const [w0, w1] = frame.window;
  // Crossfade choreography: a frame fades in early in its window, and the
  // frame beneath it only starts fading out once the new one is mostly in,
  // so the two opacities never sum to a washed-out frame mid-travel.
  const inputs: number[] = [0];
  const outputs: number[] = [index === 0 ? 1 : 0];
  if (index > 0) {
    inputs.push(w0 - 0.02, w0 + 0.1);
    outputs.push(0, 1);
  }
  if (index < FRAMES.length - 1) {
    inputs.push(w1 - 0.04, w1 + 0.06);
    outputs.push(1, 0);
  }
  inputs.push(1);
  outputs.push(index === FRAMES.length - 1 ? 1 : 0);
  const opacity = useTransform(progress, inputs, outputs);
  const scale = useTransform(progress, [w0, w1], frame.zoom);
  const x = useTransform(progress, [w0, w1], frame.driftX);
  const y = useTransform(progress, [w0, w1], frame.driftY);
  if (missing) return null;
  return (
    <motion.div style={{ opacity }} className="absolute inset-0">
      <motion.img
        src={frame.src}
        alt={frame.alt}
        style={{ scale, x, y }}
        className="h-full w-full object-cover"
        draggable={false}
        onLoad={onLoad}
        onError={() => setMissing(true)}
      />
    </motion.div>
  );
}

function Caption({
  progress,
  beat,
  stayVisible = false,
}: {
  progress: MotionValue<number>;
  beat: (typeof BEATS)[number];
  stayVisible?: boolean;
}) {
  const [r0, r1] = beat.range;
  const opacity = useTransform(
    progress,
    stayVisible ? [r0, r0 + 0.04] : [r0, r0 + 0.04, r1 - 0.04, r1],
    stayVisible ? [0, 1] : [0, 1, 1, 0],
  );
  const y = useTransform(progress, [r0, r0 + 0.04], [16, 0]);
  const guarantee = beat.n === "4";
  return (
    <motion.div style={{ opacity, y }} className="absolute inset-x-0 bottom-0 px-1">
      <p className={`text-sm font-semibold ${guarantee ? "text-amber-700" : "text-[#1d5c4d]"}`}>
        Step {beat.n}
      </p>
      <h3 className="mt-1 text-xl font-semibold text-balance text-[#14201c] sm:text-2xl">
        {beat.title}
      </h3>
      <p className="mt-1 max-w-md text-sm text-pretty text-neutral-600 sm:text-base">{beat.body}</p>
      <p
        className={`mt-2 max-w-md border-l-2 pl-3 text-sm text-pretty ${
          guarantee ? "border-amber-500 text-amber-800" : "border-[#1d5c4d]/40 text-neutral-500"
        }`}
      >
        {beat.why}
      </p>
    </motion.div>
  );
}

function Film({ progress }: { progress: MotionValue<number> }) {
  const [scene, setScene] = useState(0);
  const [anyFrameLoaded, setAnyFrameLoaded] = useState(false);
  useMotionValueEvent(progress, "change", (v) => {
    const idx = v < 0.29 ? 0 : v < 0.54 ? 1 : v < 0.79 ? 2 : 3;
    setScene((cur) => (cur === idx ? cur : idx));
  });
  const push = useTransform(progress, [0, 1], [1, 1.045]);
  const barScale = useTransform(progress, [0.02, 1], [0, 1]);
  const hintOpacity = useTransform(progress, [0, 0.06], [1, 0]);
  return (
    <div>
      <div className="relative h-[34vh] overflow-hidden rounded-3xl border border-[#e7dec9] bg-[#173f35] shadow-sm sm:h-[40vh]">
        {!anyFrameLoaded && <Poster />}
        <motion.div style={{ scale: push }} className="absolute inset-0">
          {FRAMES.map((f, i) => (
            <FrameLayer
              key={f.src}
              progress={progress}
              frame={f}
              index={i}
              onLoad={() => setAnyFrameLoaded(true)}
            />
          ))}
        </motion.div>
        <div className="absolute bottom-3 left-3 flex items-center gap-2">
          <span
            className={`rounded-full px-3 py-1 text-xs font-medium text-white ${
              scene === 2 ? "bg-amber-600/90" : "bg-black/55"
            }`}
          >
            {FRAMES[scene].scene}
          </span>
          <span className="rounded-full bg-black/55 px-2.5 py-1 text-xs text-white tabular-nums">
            {scene + 1} of 4
          </span>
        </div>
        <motion.p
          style={{ opacity: hintOpacity }}
          className="absolute right-3 top-3 rounded-full bg-black/45 px-3 py-1 text-xs text-white"
          aria-hidden
        >
          Scroll <i className="fa-solid fa-arrow-down ml-1 animate-bounce" />
        </motion.p>
        <div className="absolute inset-x-0 bottom-0 h-1 bg-black/20">
          <motion.div
            style={{ scaleX: barScale }}
            className="h-full origin-left bg-[#1d5c4d]"
          />
        </div>
      </div>
    </div>
  );
}

export default function HeroFilm() {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start start", "end end"],
  });

  if (reduce) {
    return (
      <section aria-label="How Caparra works" className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
        <h2 className="text-2xl font-semibold text-balance text-[#14201c]">
          The naira price you quote is the naira price you keep.
        </h2>
        <p className="mt-2 max-w-xl text-pretty text-neutral-600">
          The merchant is paid in full at checkout. The pool only tops up later if the rate slips.
        </p>
        <div className="relative mt-6 h-56 overflow-hidden rounded-3xl border border-[#e7dec9] bg-[#173f35]">
          <Poster />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={HERO_FRAME_PATHS[0]}
            alt={FRAMES[0].alt}
            className="absolute inset-0 h-full w-full object-cover"
            onError={(e) => {
              e.currentTarget.style.display = "none";
            }}
          />
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {BEATS.map((b) => (
            <div key={b.n} className="rounded-2xl border border-neutral-200 bg-white p-4">
              <p className={`text-sm font-semibold ${b.n === "4" ? "text-amber-700" : "text-[#1d5c4d]"}`}>
                Step {b.n}
              </p>
              <h3 className="mt-1 font-semibold text-[#14201c]">{b.title}</h3>
              <p className="mt-1 text-sm text-pretty text-neutral-600">{b.body}</p>
              <p className="mt-2 text-sm text-pretty text-neutral-500">{b.why}</p>
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section ref={ref} data-hero aria-label="How Caparra works" className="relative h-[420vh]">
      <div className="sticky top-14 flex h-[calc(100dvh-3.5rem)] flex-col justify-center overflow-hidden">
        <div className="mx-auto w-full max-w-5xl px-4 sm:px-6">
          <h2 className="max-w-2xl text-3xl font-semibold text-balance text-[#14201c] sm:text-5xl">
            The naira price you quote is the naira price you keep.
          </h2>
          <p className="mt-3 max-w-xl text-pretty text-neutral-600 sm:text-lg">
            The merchant is paid in full at checkout. The pool only tops up later if the rate slips.
          </p>
          <p className="mt-2 text-sm font-medium text-[#1d5c4d]">
            One payment, followed all the way. Scroll to travel with it.
          </p>
          <div className="mt-4">
            <Film progress={scrollYProgress} />
          </div>
          <div className="relative mt-4 h-44 sm:h-40">
            {BEATS.map((b, i) => (
              <Caption
                key={b.n}
                progress={scrollYProgress}
                beat={b}
                stayVisible={i === BEATS.length - 1}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
