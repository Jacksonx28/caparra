import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PayView from "@/components/PayView";
import { tokenMeta } from "@/lib/constants";
import { fmtNgn, fmtToken } from "@/lib/format";
import { fetchChain } from "@/lib/server/chain";

export const dynamic = "force-dynamic";

async function getQuote(pda: string) {
  const chain = await fetchChain();
  return chain.quotes.find((q) => q.pubkey === pda);
}

/** the quote and the time it was read, so the first paint tells the window's state right */
async function getQuoteNow(pda: string) {
  const chain = await fetchChain();
  const quote = chain.quotes.find((q) => q.pubkey === pda);
  return quote ? { quote, now: chain.fetchedAt } : undefined;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ pda: string }>;
}): Promise<Metadata> {
  const { pda } = await params;
  const quote = await getQuote(pda).catch(() => undefined);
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
  const found = await getQuoteNow(pda).catch(() => undefined);
  if (!found) notFound();
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
      <PayView initialQuote={found.quote} initialNow={found.now} />
    </div>
  );
}
