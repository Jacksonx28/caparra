"use client";

// THE REAL WEEK. A plain data section under the hero: the actual SOL/NGN
// line for the last 7 days, read through this app's own CoinGecko route.
// If the API is unreachable it falls back to the recorded week in
// lib/rateWeek.json, and the page says which one it is showing, with the
// dates. The amber floor is the band floor for a quote written at the
// week's high: the moment the real line crosses it is the moment the pool
// would have owed a top up. No animation tricks here; the data is the
// argument.

import { useMemo } from "react";
import { useChart } from "@/lib/hooks";
import { fmtRate } from "@/lib/format";
import { computeWeekStats, fmtDay, type WeekStats } from "@/lib/weekStats";
import snapshot from "@/lib/rateWeek.json";
import { SectionHead } from "./SectionHead";

const W = 1000;
const H = 320;
const PAD = { l: 10, r: 10, t: 30, b: 34 };

interface Built {
  line: string;
  dip: string;
  floorY: number;
  peak: [number, number];
  trough: [number, number];
  stats: WeekStats;
}

function build(prices: [number, number][]): Built {
  const stats = computeWeekStats(prices);
  const rates = prices.map((p) => p[1]);
  const min = Math.min(...rates);
  const max = Math.max(...rates);
  const span = (max - min) * 1.08 || 1;
  const lo = min - (max - min) * 0.04;
  const t0 = prices[0][0];
  const t1 = prices[prices.length - 1][0];
  const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
  const y = (r: number) => PAD.t + (1 - (r - lo) / span) * (H - PAD.t - PAD.b);
  const pts = prices.map(([t, r]) => [x(t), y(r)] as [number, number]);
  const line = pts.map(([px, py], i) => `${i === 0 ? "M" : "L"} ${px.toFixed(1)} ${py.toFixed(1)}`).join(" ");
  const floorY = y(stats.bandFloor);
  const below = pts.filter((_, i) => prices[i][1] < stats.bandFloor && prices[i][0] > stats.biggestFall.peakT);
  let dip = "";
  if (below.length > 1) {
    const top = below.map(([px]) => `${px.toFixed(1)},${floorY.toFixed(1)}`).join(" L ");
    const bottom = [...below].reverse().map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(" L ");
    dip = `M ${top} L ${bottom} Z`;
  }
  return {
    line,
    dip,
    floorY,
    peak: [x(stats.biggestFall.peakT), y(stats.biggestFall.peakRate)],
    trough: [x(stats.biggestFall.troughT), y(stats.biggestFall.troughRate)],
    stats,
  };
}

export default function RateWeekChart() {
  const { data: live } = useChart("solana");
  const liveOk = !!live && Array.isArray(live.prices) && live.prices.length > 10;
  const prices = (liveOk ? live!.prices : (snapshot.prices as [number, number][])) as [number, number][];
  const built = useMemo(() => build(prices), [prices]);
  const { stats } = built;
  const fall = stats.biggestFall;

  return (
    <section aria-labelledby="real-week" className="mx-auto w-full max-w-6xl px-4 sm:px-6">
      <SectionHead
        id="real-week"
        kicker="The real week"
        title="This is the kind of week a quote has to survive."
        lede={`Not a drawing: the SOL/NGN rate from ${fmtDay(stats.fromT)} to ${fmtDay(stats.toT)}, from CoinGecko. The ochre line is the floor for a quote written at the week's high.`}
      />
      <div className="mt-8 rounded-3xl border border-line bg-paper p-4 sm:p-6">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="mt-4 w-full"
          role="img"
          aria-label={`SOL NGN rate from ${fmtDay(stats.fromT)} to ${fmtDay(stats.toT)}. Biggest fall ${fall.pct.toFixed(1)} percent, from ${fmtRate(fall.peakRate)} to ${fmtRate(fall.troughRate)}.`}
        >
          {built.dip && <path d={built.dip} fill="#dc9a22" opacity="0.22" />}
          <line
            x1={PAD.l}
            y1={built.floorY}
            x2={W - PAD.r}
            y2={built.floorY}
            stroke="#dc9a22"
            strokeWidth="6"
          />
          <text x={W - PAD.r} y={built.floorY - 10} fontSize="17" fill="#8f5c08" textAnchor="end">
            Band floor for a quote at the week&apos;s high: {fmtRate(stats.bandFloor)}
          </text>
          <path d={built.line} fill="none" stroke="#1f6b45" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={built.peak[0]} cy={built.peak[1]} r="7" fill="#1f6b45" />
          <text x={Math.min(built.peak[0] + 12, W - 320)} y={built.peak[1] - 12} fontSize="17" fill="#16241d">
            High {fmtRate(fall.peakRate)} · {fmtDay(fall.peakT)}
          </text>
          <circle cx={built.trough[0]} cy={built.trough[1]} r="6" fill="#8f5c08" />
          <text
            x={Math.max(built.trough[0] - 12, 300)}
            y={built.trough[1] + 26}
            fontSize="17"
            fill="#8f5c08"
            textAnchor="end"
          >
            Low {fmtRate(fall.troughRate)} · {fmtDay(fall.troughT)}
          </text>
          <text x={PAD.l} y={H - 8} fontSize="15" fill="#616c65">
            {fmtDay(stats.fromT)}
          </text>
          <text x={W - PAD.r} y={H - 8} fontSize="15" fill="#616c65" textAnchor="end">
            {fmtDay(stats.toT)}
          </text>
        </svg>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl bg-cream p-4">
            <p className="text-xs text-ink-faint">Biggest fall in the week</p>
            <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-ink">
              {fall.pct.toFixed(1)}% down
            </p>
            <p className="text-xs text-pretty text-ink-faint">
              From {fmtRate(fall.peakRate)} on {fmtDay(fall.peakT)} to {fmtRate(fall.troughRate)} on{" "}
              {fmtDay(fall.troughT)}.
            </p>
          </div>
          <div className="rounded-2xl bg-cream p-4">
            <p className="text-xs text-ink-faint">When the pool would have stepped in</p>
            <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-ink">
              {stats.firstCrossT ? fmtDay(stats.firstCrossT) : "Not this week"}
            </p>
            <p className="text-xs text-pretty text-ink-faint">
              A quote written at the high with a 2% band defends a floor of {fmtRate(stats.bandFloor)}.
              {stats.firstCrossT
                ? " The real rate crossed that floor on the date above."
                : " The real rate stayed above that floor all week."}
            </p>
          </div>
          <div className="rounded-2xl bg-cream p-4">
            <p className="text-xs text-ink-faint">Where the rate ended</p>
            <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-ink">{fmtRate(stats.endRate)}</p>
            <p className="text-xs text-pretty text-ink-faint">
              Started the week at {fmtRate(stats.startRate)}. Movement like this is the normal week,
              not the bad week.
            </p>
          </div>
        </div>
        <p className="mt-3 text-xs text-ink-faint">
          {liveOk
            ? `Live from CoinGecko through this site's own API route (${live!.source}). Rates by CoinGecko.`
            : `Recorded from CoinGecko (${snapshot.source}), ${fmtDay(snapshot.fromT)} to ${fmtDay(snapshot.toT)}, kept in the repo as the fallback snapshot. Rates by CoinGecko.`}
        </p>
      </div>
    </section>
  );
}
