import type { Metadata } from "next";
import QuoteForm from "@/components/QuoteForm";
import RateBoard from "@/components/RateBoard";
import Reveal from "@/components/Reveal";
import { SectionHead } from "@/components/SectionHead";

export const metadata: Metadata = {
  title: "Make a payment link",
  description:
    "Name the price in naira, pick SOL or USDC and choose your band. You get a payment page and a QR code your buyer can scan with any Solana wallet, with the rate guaranteed by the pool.",
  alternates: { canonical: "/create" },
  openGraph: {
    title: "Make a payment link · Caparra",
    description:
      "A naira-priced Solana checkout with a guaranteed rate: the buyer pays instantly, and the pool tops the merchant up if the rate slips past the band.",
    url: "/create",
    images: ["/og.png"],
  },
};

export default function CreatePage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-12 pb-24 sm:px-6">
      <Reveal>
        <SectionHead
          reveal
          id="make-link-title"
          kicker="Try it on devnet"
          title="Make a payment link."
          lede="Name the price in naira, pick SOL or USDC and choose your band. You get a payment page and a QR code your buyer can scan with any Solana wallet."
        />
        <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-4">
          <RateBoard />
          <QuoteForm />
        </div>
      </Reveal>
    </div>
  );
}
