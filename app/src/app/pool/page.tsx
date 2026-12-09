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
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-semibold text-balance text-neutral-900">The guarantee pool</h1>
      <p className="mt-1 max-w-xl text-pretty text-neutral-600">
        Premiums flow in when quotes are written. Top-ups flow out, automatically, when the rate
        slips past a merchant&apos;s band. Everything below is read from the chain.
      </p>
      <div className="mt-6">
        <PoolView />
      </div>
    </div>
  );
}
