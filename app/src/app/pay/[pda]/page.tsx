import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PayView from "@/components/PayView";
import { tokenMeta } from "@/lib/constants";
import { fmtNgn, fmtToken } from "@/lib/format";
import Link from "next/link";
import { fetchQuote } from "@/lib/server/chain";

export const dynamic = "force-dynamic";



export async function generateMetadata({
  params,
}: {
  params: Promise<{ pda: string }>;
}): Promise<Metadata> {
  const { pda } = await params;
  const foundMeta = await fetchQuote(pda);
  const quote = typeof foundMeta === "object" ? foundMeta.quote : undefined;
  if (!quote) return { title: "Pay" };
  const meta = tokenMeta(quote.mint);
  const title = `Pay ${fmtNgn(quote.notionalNgn, quote.displayScale)}`;
  const description = `Pay ${fmtToken(quote.tokenAmount, meta.symbol, quote.displayScale)} directly to the merchant. The merchant is paid in full at checkout, and the guarantee pool covers the rate if it slips past the band.`;
  return {
    title,
    description,
    alternates: { canonical: `/pay/${pda}` },
    openGraph: { title: `${title} · Caparra`, description, url: `/pay/${pda}`, images: ["/og.png"] },
    twitter: { card: "summary_large_image", title: `${title} · Caparra`, description, images: ["/og.png"] },
  };
}

export default async function PayPage({
  params,
}: {
  params: Promise<{ pda: string }>;
}) {
  const { pda } = await params;
  const found = await fetchQuote(pda);
  if (found === "missing") notFound();
  if (found === "unavailable") {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-20 text-center sm:px-6">
        <h1 className="font-display text-3xl font-semibold text-balance text-ink sm:text-4xl">
          The chain is not answering right now.
        </h1>
        <p className="mx-auto mt-4 max-w-md text-pretty text-ink-soft">
          This page reads live from Solana devnet and the read failed. Nothing is lost; try again
          in a moment.
        </p>
        <Link
          href={`/pay/${pda}`}
          className="mt-8 inline-flex min-h-12 items-center rounded-full bg-pine px-6 text-sm font-semibold text-paper hover:bg-pine-deep"
        >
          Try again
        </Link>
      </div>
    );
  }
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
      <PayView initialQuote={found.quote} initialNow={found.now} />
    </div>
  );
}
