// Why a floor at all: what 90 days of CoinGecko hourly data say about a
// naira price held for 72 hours.
import type { CSSProperties } from "react";
import Reveal from "./Reveal";
import { SectionHead } from "./SectionHead";

export default function WhyFloor() {
  return (
    <section id="after-hero" tabIndex={-1} aria-labelledby="why-floor" className="mx-auto w-full max-w-6xl scroll-mt-24 px-4 outline-none sm:px-6">
      <Reveal>
      <SectionHead
        reveal
        id="why-floor"
        kicker="Why a floor"
        title="Price in SOL and the naira moves under you."
        lede="We replayed 90 days of CoinGecko hourly rates: every 72 hour window a quote could live through, against a 2% band."
      />
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <figure data-reveal="" data-reveal-from="left" className="rounded-3xl border border-line bg-paper p-6 sm:p-8">
          <p className="font-mono text-sm text-ink-soft">SOL / NGN</p>
          <p className="mt-2 font-display text-6xl font-semibold tabular-nums text-ink sm:text-7xl">44.4%</p>
          <figcaption className="mt-3 max-w-sm text-pretty text-ink-soft">
            of 72 hour windows slipped past a 2% band. Nearly every other sale priced in SOL would
            have lost the merchant money.
          </figcaption>
          <div className="mt-6 h-2 overflow-hidden rounded-full bg-line-soft" aria-hidden>
            <div className="h-full w-[44.4%] bg-ochre" />
          </div>
        </figure>
        <figure
          data-reveal=""
          data-reveal-from="right"
          style={{ "--rv-delay": "90ms" } as CSSProperties}
          className="rounded-3xl border border-line bg-paper p-6 sm:p-8"
        >
          <p className="font-mono text-sm text-ink-soft">USDC / NGN</p>
          <p className="mt-2 font-display text-6xl font-semibold tabular-nums text-ink sm:text-7xl">0%</p>
          <figcaption className="mt-3 max-w-sm text-pretty text-ink-soft">
            of windows slipped past the same band. Stable money barely needs the pool, so its
            cover costs the floor price of 0.25%.
          </figcaption>
          <div className="mt-6 h-2 overflow-hidden rounded-full bg-line-soft" aria-hidden>
            <div className="h-full w-[1%] bg-pine" />
          </div>
        </figure>
      </div>
      <p className="mt-3 text-sm text-ink-soft">
        Source: CoinGecko hourly SOL/NGN and USDC/NGN, 90 days. The cover price for SOL is built from
        this: about 1.8% expected payout plus margin, re-weighted by the last 7 days of movement.
      </p>
      </Reveal>
    </section>
  );
}
