// The lifecycle proven with real transactions on devnet, 9 Dec 2026: one
// funded quote from premium to payout. Figures from lib/seed.ts.
import type { CSSProperties } from "react";
import Link from "next/link";
import Reveal from "./Reveal";
import { SectionHead } from "./SectionHead";

const RUN_QUOTE = "CTYbz6f4ujtdRpZJz9VRT91aVMKLL74omasxfvbDMKLz";

const STEPS = [
  { k: "Premium in", v: "25 units", d: "Paid into the pool when the quote was written: ₦100,000 at ₦100 a token, 2% band." },
  { k: "Paid in full", v: "1,000 units", d: "Straight from the buyer to the merchant, then registered against the quote." },
  { k: "Settled", v: "₦95 vs ₦98", d: "The rate closed at ₦95, under the ₦98 floor. Two reads agreed." },
  { k: "Pool paid", v: "31 units", d: "Exactly the shortfall, sent automatically. The pool's open exposure went back to 0." },
];

export default function ProvenRun() {
  return (
    <section aria-labelledby="proven" className="mx-auto w-full max-w-6xl px-4 sm:px-6">
      <Reveal>
      <SectionHead
        reveal
        id="proven"
        kicker="Proven onchain"
        title="One funded quote, start to payout, on Solana devnet."
        lede="Before the demo, the whole lifecycle ran with real transactions on a test mint. Every step is on the explorer."
      />
      <ol className="mt-8 grid gap-px overflow-hidden rounded-3xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s, i) => (
          <li
            key={s.k}
            data-reveal=""
            style={{ "--rv-delay": `${i * 75}ms` } as CSSProperties}
            className={i === 3 ? "bg-ochre-wash p-6" : "bg-paper p-6"}
          >
            <p className="font-mono text-sm text-ink-soft">0{i + 1}</p>
            <p className="mt-3 text-sm font-semibold text-ink-soft">{s.k}</p>
            <p className="mt-1 font-display text-3xl font-semibold tabular-nums text-ink">{s.v}</p>
            <p className="mt-3 text-sm text-pretty text-ink-soft">{s.d}</p>
          </li>
        ))}
      </ol>
      <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <Link href={`/receipts/${RUN_QUOTE}`} className="font-semibold text-pine underline-offset-4 hover:underline">
          Open the receipt for this run
        </Link>
        <span className="text-sm text-ink-soft">Rehearsal record on a test mint, 9 Dec 2026.</span>
      </p>
      </Reveal>
    </section>
  );
}
