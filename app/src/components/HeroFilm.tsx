"use client";

// THE HERO FILM. One sale, followed through Caparra in six steps, as a
// scroll-driven three.js diorama (src/hero3d): a market stall prices a bolt
// of cloth at ₦50,000, the real SOL/NGN week stands up as a green line on a
// paper wall, the ochre floor of the merchant's band runs in front of it,
// and a calabash of water is the guarantee pool. Scrolling writes the
// quote, pays the merchant, watches the rate, shows the slip, and carries
// the top-up from the pool back to the stall on the logo's arc. The opening
// and each step get an equal share of the scroll (hero3d/timeline.ts).
//
// Made for everyone: the six steps are always in the page as plain text for
// screen readers, a Skip control jumps past the story, the step buttons are
// full-size touch targets, and the scene picks its own quality for the
// device. Reduced motion, Save-Data or no WebGL 2: one still and the steps.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import Link from "next/link";
import { useMotionValueEvent, useReducedMotion, useScroll } from "motion/react";
import Reveal from "./Reveal";
import { HERO_STORY as S, STORY_BAND_BPS, dayShort, naira, solAmt } from "@/lib/heroStory";
import { cn } from "@/lib/utils";
import type { Hero } from "@/hero3d/scene";
import { barAt, filmAt, landAt, stepAt } from "@/hero3d/timeline";
const POSTER = "/hero/poster.webp";
const POSTER_FINAL = "/hero/poster-final.webp";

const STEPS = [
  {
    title: "Name the price in naira",
    body: `A stall prices a bolt of cloth at ${naira(50_000)}. Caparra reads the live rate from CoinGecko, ${naira(S.quoteRate)} per SOL, and writes the quote onchain with a ${STORY_BAND_BPS / 100}% band: a floor of ${naira(S.floorRate)}, guaranteed for 72 hours. A small fee, the premium, goes into the guarantee pool.`,
    fact: `Floor ${naira(S.floorRate)} per SOL`,
  },
  {
    title: "Paid in full, at once",
    body: `The buyer scans the code with a Solana wallet and sends ${solAmt(S.sol)} straight to the merchant. Nothing is held back and nobody waits.`,
    fact: `${solAmt(S.sol)} to the merchant`,
  },
  {
    title: "The keeper watches the rate",
    body: "For the next 72 hours Caparra's keeper, an automatic checker, follows the SOL to naira rate. When the window closes it reads CoinGecko twice and only acts if both reads agree within 1%.",
    fact: "Two reads, one rate",
  },
  {
    title: "The rate slips",
    body: `By ${dayShort(S.settleT)} the rate is ${naira(S.settleRate)}, down ${S.slipPct.toFixed(1)}%: ${naira(S.floorRate - S.settleRate)} per SOL under the floor. Without cover, the sale would now be worth ${naira(S.unprotectedNgn)}.`,
    fact: `${S.slipPct.toFixed(1)}% slip`,
  },
  {
    title: "The pool pays the difference",
    body: `The program works out the gap and the pool sends ${solAmt(S.payoutSol)} to the merchant on its own. No claim to file. The merchant holds ${naira(S.heldNgn)}, exactly what the ${STORY_BAND_BPS / 100}% band promised.`,
    fact: `+${solAmt(S.payoutSol)}, automatically`,
  },
  {
    title: "Everything on the record",
    body: "Both rates, the maths and every transaction land on a public receipt that anyone can check.",
    fact: "Public receipt",
  },
];

const FOOTNOTE = `Worked example on the real SOL/NGN week from CoinGecko, ${dayShort(S.quoteT)} to ${dayShort(S.settleT)} 2026. Cover pays down to the floor and is capped at a 10% slip.`;

const noSubscribe = () => () => {};

let glCache: boolean | null = null;
function webglOk() {
  if (glCache !== null) return glCache;
  try {
    const c = document.createElement("canvas");
    glCache = !!(window.WebGL2RenderingContext && c.getContext("webgl2"));
  } catch {
    glCache = false;
  }
  return glCache;
}
function saveData() {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return !!c?.saveData;
}
function captureMode() {
  return new URLSearchParams(window.location.search).has("capture");
}

function Opening({ compact = false }: { compact?: boolean }) {
  return (
    <div className="[text-shadow:0_1px_14px_var(--color-cream),0_0_30px_var(--color-cream)]">
      <p className="font-mono text-xs uppercase text-pine">Naira checkout on Solana</p>
      <h1
        className={cn(
          "mt-3 font-display font-semibold text-balance text-ink",
          compact ? "text-3xl leading-[1.05]" : "text-4xl leading-[1.02] lg:text-[3.6rem]",
        )}
      >
        The naira price you quote is the naira price you keep.
      </h1>
      <span className="floor-rule mt-5" aria-hidden />
      <p className={cn("mt-5 max-w-md text-pretty font-medium text-ink/85 [text-shadow:0_1px_10px_var(--color-cream),0_0_22px_var(--color-cream),0_0_40px_var(--color-cream)]", compact ? "text-base" : "text-lg")}>
        Your buyer pays in SOL or USDC and the money lands in your wallet at once. If the naira rate
        then drops by more than the margin you chose, the guarantee pool sends you the difference,
        automatically.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Link
          href="/create"
          className="inline-flex min-h-12 items-center rounded-full bg-pine px-5 text-sm font-semibold text-paper hover:bg-pine-deep"
        >
          Make a payment link
        </Link>
        <Link
          href="/pool"
          className="inline-flex min-h-12 items-center rounded-full border border-ink/25 px-5 text-sm font-semibold text-ink hover:border-ink/45"
        >
          See the pool
        </Link>
      </div>
    </div>
  );
}

function StepList({ steps }: { steps: typeof STEPS }) {
  return (
    <Reveal>
      <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((s, i) => (
          <li
            key={s.title}
            data-reveal=""
            style={{ "--rv-delay": `${i * 70}ms` } as CSSProperties}
            className="rounded-3xl border border-line bg-paper p-5"
          >
            <p className={cn("font-mono text-xs", i === 4 ? "text-ochre-deep" : "text-pine")}>Step {i + 1}</p>
            <h3 className="mt-1 font-display text-lg font-semibold text-balance">{s.title}</h3>
            <p className="mt-2 text-pretty text-ink-soft">{s.body}</p>
          </li>
        ))}
      </ol>
    </Reveal>
  );
}

/** Reduced motion, Save-Data or no WebGL 2: a still of the scene and the six steps. */
function StaticHero({ still }: { still: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    if (!still || !webglOk()) return;
    let hero: Hero | null = null;
    let alive = true;
    const c = canvasRef.current!;
    import("@/hero3d/scene")
      .then((m) => m.createHero(c, { quality: "medium" }))
      .then((h) => {
        if (!alive) return h.dispose();
        hero = h;
        h.resize(c.clientWidth, c.clientHeight);
        h.still(0.995);
        setDrawn(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
      hero?.dispose();
    };
  }, [still]);
  return (
    <section aria-label="How Caparra works" className="mx-auto w-full max-w-6xl px-4 pb-6 pt-10 sm:px-6">
      <Opening />
      <div className="relative mt-8 aspect-[16/9] overflow-hidden rounded-3xl border border-line bg-cream">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={POSTER_FINAL}
          alt="The Caparra diorama: a market stall, the SOL to naira rate as a green line dipping under the ochre floor, and the green arc carrying the top-up from the calabash pool back to the stall."
          className={cn("absolute inset-0 size-full object-cover", drawn && "invisible")}
        />
        <canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden />
      </div>
      <h2 className="mt-10 font-display text-2xl font-semibold">How one sale goes</h2>
      <div className="mt-4">
        <StepList steps={STEPS} />
      </div>
      <p className="mt-3 text-sm text-ink-faint">{FOOTNOTE}</p>
    </section>
  );
}

export default function HeroFilm() {
  const reduce = useReducedMotion();
  // WebGL and Save-Data never change during a visit: read them once on the client
  const gl = useSyncExternalStore(noSubscribe, webglOk, () => null);
  const lite = useSyncExternalStore(noSubscribe, saveData, () => false);
  if (reduce || gl === false || lite) return <StaticHero still={!!reduce && gl !== false && !lite} />;
  return <LiveHero />;
}

function LiveHero() {
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const hero = useRef<Hero | null>(null);
  const [step, setStep] = useState(-1);
  const [ready, setReady] = useState(false);
  const { scrollYProgress } = useScroll({ target: section, offset: ["start start", "end end"] });

  const region = useCallback(() => {
    const s = stage.current, p = panel.current;
    if (!s || !p) return null;
    const sr = s.getBoundingClientRect();
    const pr = p.getBoundingClientRect();
    if (sr.width >= 1024 && sr.width / sr.height > 1.15) {
      return { x0: pr.right - sr.left + 16, y0: 16, x1: sr.width - 16, y1: sr.height - 16 };
    }
    const top = (rail.current?.getBoundingClientRect().bottom ?? sr.top) - sr.top;
    return { x0: 6, y0: top + 4, x1: sr.width - 6, y1: pr.top - sr.top - 6 };
  }, []);

  const fit = useCallback(() => {
    const h = hero.current, s = stage.current;
    if (!h || !s) return;
    h.resize(s.clientWidth, s.clientHeight);
    const r = region();
    if (r) h.setRegion(r);
  }, [region]);

  // scroll drives the film; React state only changes when the step does
  useMotionValueEvent(scrollYProgress, "change", (v) => {
    hero.current?.setProgress(filmAt(v));
    const i = stepAt(v);
    setStep((cur) => (cur === i ? cur : i));
    if (bar.current) bar.current.style.transform = `scaleX(${barAt(v).toFixed(4)})`;
  });

  useEffect(() => {
    let alive = true;
    let io: IntersectionObserver | null = null;
    const capture = captureMode();
    const start = () =>
      import("@/hero3d/scene")
        .then((m) => m.createHero(canvas.current!, capture ? { quality: "high", adaptive: false } : {}))
        .then((h) => {
          if (!alive) return h.dispose();
          hero.current = h;
          // recordings drive the film frame by frame through this handle
          if (capture) Object.assign(section.current!, { hero: h });
          fit();
          h.jump(filmAt(scrollYProgress.get()));
          setReady(true);
          io = new IntersectionObserver(([e]) => h.setActive(e.isIntersecting));
          io.observe(section.current!);
        })
        .catch((e) => console.warn("Caparra: the 3D hero could not start, showing the poster.", e));
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 120));
    idle(() => start());
    window.addEventListener("resize", fit);
    return () => {
      alive = false;
      window.removeEventListener("resize", fit);
      io?.disconnect();
      hero.current?.dispose();
      hero.current = null;
    };
  }, [fit, scrollYProgress]);

  // panel height changes with the step on narrow screens: reframe
  useEffect(() => {
    fit();
  }, [step, fit]);

  const goTo = (i: number) => {
    const el = section.current;
    if (!el) return;
    // the same measure as the scroll progress: section top to section end at the window's foot
    const top = el.getBoundingClientRect().top + window.scrollY;
    const travel = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + landAt(i) * travel, behavior: "smooth" });
  };

  const active = step >= 0 ? STEPS[step] : null;

  return (
    <>
      {/* Skip lands on #after-hero, the section that follows (WhyFloor) */}
      <section ref={section} data-hero aria-labelledby="hero-title" className="relative h-[880vh]">
        {/* the whole story as text, for screen readers: no need to scroll through the film */}
        <div className="sr-only">
          <h2 id="hero-title">How one sale goes through Caparra</h2>
          <ol>
            {STEPS.map((s, i) => (
              <li key={s.title}>
                Step {i + 1}: {s.title}. {s.body}
              </li>
            ))}
          </ol>
          <p>{FOOTNOTE}</p>
        </div>

        <div ref={stage} className="sticky top-16 h-[calc(100dvh-4rem)] overflow-hidden bg-cream">
          {/* poster until the scene draws */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={POSTER}
            alt=""
            aria-hidden
            className={cn("absolute inset-0 size-full object-cover transition-opacity duration-500", ready && "opacity-0")}
          />
          <canvas ref={canvas} className="absolute inset-0 size-full" aria-hidden />

          <div className="relative mx-auto flex h-full w-full max-w-6xl flex-col px-4 sm:px-6 lg:flex-row lg:items-center">
            {/* step rail: numbers you can jump to, and a way past the story */}
            <div
              ref={rail}
              className="flex shrink-0 flex-wrap items-center gap-1.5 pt-3 lg:absolute lg:right-6 lg:top-6 lg:pt-0"
            >
              <ol aria-label="Jump to a step" className="flex gap-1.5">
                {STEPS.map((s, i) => (
                  <li key={s.title}>
                    <button
                      type="button"
                      onClick={() => goTo(i)}
                      aria-label={`Step ${i + 1}: ${s.title}`}
                      aria-current={i === step ? "step" : undefined}
                      className={cn(
                        "flex size-10 items-center justify-center rounded-full border font-mono text-sm tabular-nums transition-colors sm:size-11",
                        i === step
                          ? i === 4
                            ? "border-ochre bg-ochre text-ink"
                            : "border-pine bg-pine text-paper"
                          : i < step
                            ? "border-pine/50 bg-paper text-pine"
                            : "border-line bg-paper text-ink-soft",
                      )}
                    >
                      {i + 1}
                    </button>
                  </li>
                ))}
              </ol>
              <a
                href="#after-hero"
                className="ml-1 inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-paper px-3 text-sm font-medium text-ink-soft hover:text-ink sm:h-11 sm:px-4"
              >
                Skip <span aria-hidden>↓</span>
                <span className="sr-only">the story</span>
              </a>
            </div>

            {/* the words: opening, then one step at a time */}
            <div
              ref={panel}
              className="relative mt-auto mb-[max(0.75rem,env(safe-area-inset-bottom))] w-full lg:my-0 lg:w-[400px] lg:shrink-0"
            >
              <div
                className={cn(
                  "hero-step rounded-3xl border border-line bg-paper p-5 shadow-sm lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none",
                  step >= 0 ? "pointer-events-none invisible absolute inset-x-0 bottom-0 -translate-y-2 opacity-0" : "opacity-100",
                )}
              >
                <div className="lg:hidden">
                  <Opening compact />
                </div>
                <div className="hidden lg:block">
                  <Opening />
                </div>
                <p className="mt-5 flex items-center gap-2 text-sm text-ink-soft lg:mt-6">
                  <span aria-hidden className="inline-block h-5 w-px bg-ink/30" />
                  Scroll to follow one sale through Caparra.
                </p>
              </div>

              <div
                className={cn(
                  "hero-step rounded-3xl border border-line bg-paper p-5 shadow-sm sm:p-6",
                  step < 0 ? "pointer-events-none invisible absolute inset-x-0 bottom-0 -translate-y-2 opacity-0" : "opacity-100",
                )}
              >
                {active && (
                  <div key={step} aria-hidden className="hero-step-content">
                    <p className={cn("font-mono text-xs", step === 4 ? "text-ochre-deep" : "text-pine")}>
                      Step {step + 1} of {STEPS.length}
                    </p>
                    <h2 className="mt-1.5 font-display text-2xl font-semibold text-balance sm:text-3xl">{active.title}</h2>
                    <p className="mt-3 text-pretty text-ink-soft sm:text-[1.05rem]">{active.body}</p>
                    <p
                      className={cn(
                        "mt-4 inline-flex rounded-full px-3 py-1 font-mono text-sm tabular-nums",
                        step === 3 || step === 4 ? "bg-ochre-wash text-ochre-deep" : "bg-pine-wash text-pine-deep",
                      )}
                    >
                      {active.fact}
                    </p>
                  </div>
                )}
                {step === STEPS.length - 1 && (
                  <div className="hero-step-content mt-5 flex flex-wrap gap-3">
                    <Link
                      href="/create"
                      className="inline-flex min-h-11 items-center rounded-full bg-pine px-4 text-sm font-semibold text-paper hover:bg-pine-deep"
                    >
                      Make a payment link
                    </Link>
                    <Link
                      href="/receipts"
                      className="inline-flex min-h-11 items-center rounded-full border border-ink/25 px-4 text-sm font-semibold hover:border-ink/45"
                    >
                      Read real receipts
                    </Link>
                  </div>
                )}
                <span className="mt-5 block h-1 overflow-hidden rounded-full bg-line-soft" aria-hidden>
                  <span ref={bar} className="block h-full origin-left bg-pine" style={{ transform: "scaleX(0)" }} />
                </span>
                <p className="mt-3 hidden text-[13px] text-pretty text-ink-faint sm:block" aria-hidden>
                  {FOOTNOTE}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
