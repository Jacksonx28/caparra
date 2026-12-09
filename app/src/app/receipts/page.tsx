import type { Metadata } from "next";
import { ReceiptsList } from "@/components/Receipts";

export const metadata: Metadata = {
  title: "Receipts",
  description:
    "Every Caparra quote has a public receipt: both CoinGecko rate snapshots, the payout maths done in the open, and the transactions on the explorer.",
  alternates: { canonical: "/receipts" },
  openGraph: {
    title: "Receipts · Caparra",
    description:
      "Every quote, its two rate snapshots, the maths and the payout, on the public record.",
    url: "/receipts",
    images: ["/og.png"],
  },
};

export default function ReceiptsPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
      <p className="font-mono text-xs uppercase text-pine">Caparra on devnet</p>
      <h1 className="mt-3 font-display text-4xl font-semibold text-balance text-ink sm:text-5xl">Receipts</h1>
      <span className="floor-rule mt-4" aria-hidden />
      <p className="mt-4 max-w-2xl text-pretty text-ink-soft sm:text-lg">
        The merchant is paid in full at checkout; these receipts are the guarantee&apos;s paper
        trail. Every quote on the program, read live from devnet, with its snapshots and maths.
      </p>
      <div className="mt-10">
        <ReceiptsList />
      </div>
    </div>
  );
}
