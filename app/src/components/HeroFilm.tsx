"use client";

// THE HERO FILM. One sale, followed through Caparra in six steps, as a
// scroll-driven three.js diorama (src/hero3d). A paper market stall prices
// a bolt of cloth at ₦50,000; the real SOL/NGN week stands up as a green
// ribbon; the ochre floor of the merchant's band runs beside it; the pool
// sits in front. Scrolling writes the quote, pays the merchant, watches the
// rate, shows the slip, and carries the top-up from the pool back to the
// stall on the logo's arc. The step text stays in HTML beside the canvas.
// No WebGL: the poster and the steps. Reduced motion: one still frame.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useMotionValueEvent, useReducedMotion, useScroll } from "motion/react";
import { HERO_STORY as S, STORY_BAND_BPS, dayShort, naira, solAmt } from "@/lib/heroStory";
import { cn } from "@/lib/utils";
import type { Hero } from "@/hero3d/scene";

// keep in step with STEP_AT in hero3d/scene.ts (not imported, so the
// scene's three.js code stays out of the first page load)
const STEP_AT = [0.07, 0.22, 0.38, 0.56, 0.68, 0.85];
const POSTER = "/hero/poster.webp";
const POSTER_FINAL = "/hero/poster-final.webp";

const STEPS = [
  {
    title: "Name the price in naira",
    body: `A stall prices a bolt of cloth at ${naira(50_000)}. Caparra reads the CoinGecko rate, ${naira(S.quoteRate)} per SOL, and writes the quote onchain with a ${STORY_BAND_BPS / 100}% band: a floor of ${naira(S.floorRate)}, guaranteed for 72 hours. A small premium goes into the pool.`,
    fact: `Floor ${naira(S.floorRate)} per SOL`,
  },
  {
    title: "Paid in full, at once",
    body: `The buyer scans a Solana Pay code and sends ${solAmt(S.sol)} straight to the merchant's wallet. Nothing is held back, nothing is locked up, nobody waits.`,
    fact: `${solAmt(S.sol)} to the merchant`,
  },
  {
    title: "The keeper watches the rate",
    body: "For the next 72 hours the keeper follows SOL/NGN. When the window closes it reads CoinGecko twice, the price and the onchain price, and only acts if the two agree within 1%.",
    fact: "Two reads, one rate",
  },
  {
    title: "The rate slips",
    body: `By ${dayShort(S.settleT)} the rate is ${naira(S.settleRate)}, down ${S.slipPct.toFixed(1)}%. That is ${naira(S.floorRate - S.settleRate)} per SOL under the floor. Without cover, the sale is now worth ${naira(S.unprotectedNgn)}.`,
    fact: `${S.slipPct.toFixed(1)}% slip`,
  },
  {
    title: "The pool pays the difference",
    body: `The program does the maths onchain and the pool sends ${solAmt(S.payoutSol)} to the merchant, on its own. No claim to file. The merchant holds ${naira(S.heldNgn)}: exactly the floor.`,
    fact: `+${solAmt(S.payoutSol)}, automatically`,
  },
  {
    title: "Everything on the record",
    body: "Both rates, the maths and every transaction land on a public receipt that anyone can check against the chain.",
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
    glCache = !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
  } catch {
    glCache = false;
  }
  return glCache;
}

function Opening({ compact = false }: { compact?: boolean }) {
  return (
    <div>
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
      <p className={cn("mt-5 max-w-md text-pretty text-ink-soft", compact ? "text-base" : "text-lg")}>
        Merchants are paid in full the moment a buyer pays. If the CoinGecko rate slips past their
        band, the guarantee pool pays the difference, automatically.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Link
          href="#make-link"
          className="rounded-full bg-pine px-5 py-3 text-sm font-semibold text-paper hover:bg-pine-deep"
        >
          Make a payment link
        </Link>
        <Link href="/pool" className="rounded-full border border-ink/20 px-5 py-3 text-sm font-semibold text-ink hover:border-ink/40">
          See the pool
        </Link>
      </div>
    </div>
  );
}

function StepList({ steps }: { steps: typeof STEPS }) {
  return (
    <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {steps.map((s, i) => (
        <li key={s.title} className="rounded-3xl border border-line bg-paper p-5">
          <p className={cn("font-mono text-xs", i === 4 ? "text-ochre-deep" : "text-pine")}>Step {i + 1}</p>
          <h3 className="mt-1 font-display text-lg font-semibold text-balance">{s.title}</h3>
          <p className="mt-2 text-sm text-pretty text-ink-soft">{s.body}</p>
        </li>
      ))}
    </ol>
  );
}

/** Reduced motion or no WebGL: a still of the scene and the six steps. */
function StaticHero({ still }: { still: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    if (!still || !webglOk()) return;
    let hero: Hero | null = null;
    let alive = true;
    const c = canvasRef.current!;
    import("@/hero3d/scene")
      .then((m) => m.createHero(c))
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
          alt="The Caparra diorama: a market stall, the SOL to naira rate as a green ribbon dipping under the ochre floor, and the green arc carrying the top-up from the pool back to the stall."
          className={cn("absolute inset-0 size-full object-cover", drawn && "invisible")}
        />
        <canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden />
      </div>
      <h2 className="mt-10 font-display text-2xl font-semibold">How one sale goes</h2>
      <div className="mt-4">
        <StepList steps={STEPS} />
      </div>
      <p className="mt-3 text-xs text-ink-faint">{FOOTNOTE}</p>
    </section>
  );
}

export default function HeroFilm() {
  const reduce = useReducedMotion();
  // WebGL support never changes during a visit: read it once on the client
  const gl = useSyncExternalStore(noSubscribe, webglOk, () => null);
  if (reduce || gl === false) return <StaticHero still={!!reduce && gl !== false} />;
  return <LiveHero />;
}

function LiveHero() {
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLOListElement>(null);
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
    hero.current?.setProgress(v);
    let i = -1;
    for (let k = 0; k < STEP_AT.length; k++) if (v >= STEP_AT[k] - 0.012) i = k;
    setStep((cur) => (cur === i ? cur : i));
    if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, Math.max(0, (v - STEP_AT[0]) / (0.97 - STEP_AT[0]))).toFixed(4)})`;
  });

  useEffect(() => {
    let alive = true;
    let io: IntersectionObserver | null = null;
    const start = () =>
      import("@/hero3d/scene")
        .then((m) => m.createHero(canvas.current!))
        .then((h) => {
          if (!alive) return h.dispose();
          hero.current = h;
          fit();
          h.jump(scrollYProgress.get());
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
    const top = el.getBoundingClientRect().top + window.scrollY;
    const travel = el.offsetHeight - (stage.current?.offsetHeight ?? 0);
    window.scrollTo({ top: top + (STEP_AT[i] + 0.06) * travel, behavior: "smooth" });
  };

  const active = step >= 0 ? STEPS[step] : null;

  return (
    <section ref={section} data-hero aria-label="How Caparra works" className="relative h-[820vh]">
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
          {/* step rail: numbers you can jump to */}
          <ol
            ref={rail}
            aria-label="Steps"
            className="flex shrink-0 gap-1.5 pt-3 lg:absolute lg:right-6 lg:top-6 lg:pt-0"
          >
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <button
                  type="button"
                  onClick={() => goTo(i)}
                  aria-label={`Step ${i + 1}: ${s.title}`}
                  aria-current={i === step ? "step" : undefined}
                  className={cn(
                    "flex size-9 items-center justify-center rounded-full border font-mono text-xs tabular-nums transition-colors",
                    i === step
                      ? i === 4
                        ? "border-ochre bg-ochre text-ink"
                        : "border-pine bg-pine text-paper"
                      : i < step
                        ? "border-pine/40 bg-paper text-pine"
                        : "border-line bg-paper text-ink-faint",
                  )}
                >
                  {i + 1}
                </button>
              </li>
            ))}
          </ol>

          {/* the words: opening, then one step at a time */}
          <div
            ref={panel}
            className="relative mt-auto mb-[max(0.75rem,env(safe-area-inset-bottom))] w-full lg:my-0 lg:w-[400px] lg:shrink-0"
          >
            <div
              className={cn(
                "hero-step rounded-3xl border border-line bg-paper p-5 shadow-sm lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none",
                step >= 0 ? "pointer-events-none invisible absolute inset-x-0 bottom-0 translate-y-3 opacity-0" : "opacity-100",
              )}
              aria-hidden={step >= 0}
            >
              <div className="lg:hidden">
                <Opening compact />
              </div>
              <div className="hidden lg:block">
                <Opening />
              </div>
              <p className="mt-6 hidden items-center gap-2 text-sm text-ink-soft lg:flex">
                <span aria-hidden className="inline-block h-5 w-px bg-ink/30" />
                Scroll to follow one sale through Caparra.
              </p>
            </div>

            <div
              className={cn(
                "hero-step rounded-3xl border border-line bg-paper p-5 shadow-sm sm:p-6",
                step < 0 ? "pointer-events-none invisible absolute inset-x-0 bottom-0 translate-y-3 opacity-0" : "opacity-100",
              )}
              aria-live="polite"
            >
              {active && (
                <div key={step}>
                  <p className={cn("font-mono text-xs", step === 4 ? "text-ochre-deep" : "text-pine")}>
                    Step {step + 1} of {STEPS.length}
                  </p>
                  <h2 className="mt-1.5 font-display text-2xl font-semibold text-balance sm:text-3xl">{active.title}</h2>
                  <p className="mt-3 text-pretty text-ink-soft sm:text-[1.05rem]">{active.body}</p>
                  <p
                    className={cn(
                      "mt-4 inline-flex rounded-full px-3 py-1 font-mono text-xs tabular-nums",
                      step === 3 || step === 4 ? "bg-ochre-wash text-ochre-deep" : "bg-pine-wash text-pine-deep",
                    )}
                  >
                    {active.fact}
                  </p>
                  {step === STEPS.length - 1 && (
                    <div className="mt-5 flex flex-wrap gap-3">
                      <Link href="#make-link" className="rounded-full bg-pine px-4 py-2.5 text-sm font-semibold text-paper hover:bg-pine-deep">
                        Make a payment link
                      </Link>
                      <Link href="/receipts" className="rounded-full border border-ink/20 px-4 py-2.5 text-sm font-semibold hover:border-ink/40">
                        Read real receipts
                      </Link>
                    </div>
                  )}
                </div>
              )}
              <span className="mt-5 block h-1 overflow-hidden rounded-full bg-line-soft" aria-hidden>
                <span ref={bar} className="block h-full origin-left bg-pine" style={{ transform: "scaleX(0)" }} />
              </span>
              <p className="mt-3 hidden text-xs text-pretty text-ink-faint sm:block">{FOOTNOTE}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
