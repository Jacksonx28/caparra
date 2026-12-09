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
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-semibold text-balance text-neutral-900">Receipts</h1>
      <p className="mt-1 max-w-xl text-pretty text-neutral-600">
        The merchant is paid in full at checkout; these receipts are the guarantee&apos;s paper
        trail. Every quote on the program, read live from devnet, with its snapshots and maths.
      </p>
      <div className="mt-6">
        <ReceiptsList />
      </div>
    </div>
  );
}
