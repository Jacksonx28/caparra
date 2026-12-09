import type { Metadata } from "next";
import PoolView from "@/components/PoolView";

export const metadata: Metadata = {
  title: "Pool",
  description:
    "The Caparra guarantee pool, live: what it holds, the cover it has reserved, every payout, and the keeper that watches the CoinGecko rate.",
  alternates: { canonical: "/pool" },
  openGraph: {
    title: "Pool · Caparra",
    description:
      "The guarantee pool and its live ledger: checkouts, breaches, payouts and keeper snapshots, read from Solana devnet.",
    url: "/pool",
    images: ["/og.png"],
  },
};

export default function PoolPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
      <p className="font-mono text-xs uppercase text-pine">Caparra on devnet</p>
      <h1 className="mt-3 font-display text-4xl font-semibold text-balance text-ink sm:text-5xl">The guarantee pool</h1>
      <span className="floor-rule mt-4" aria-hidden />
      <p className="mt-4 max-w-2xl text-pretty text-ink-soft sm:text-lg">
        Premiums flow in when quotes are written. Top-ups flow out, automatically, when the rate
        slips past a merchant&apos;s band. Everything below is read from the chain.
      </p>
      <div className="mt-10">
        <PoolView />
      </div>
    </div>
  );
}
