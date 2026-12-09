import { PublicKey, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { fmtNgn, fmtToken } from "@/lib/format";
import { tokenMeta } from "@/lib/constants";
import { fetchChain } from "@/lib/server/chain";
import { getConnection } from "@/lib/server/program";

export const dynamic = "force-dynamic";

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding",
  "X-Action-Version": "2.4.2",
  "X-Blockchain-Ids": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1", // Solana devnet
};

export async function OPTIONS() {
  return new Response(null, { headers: HEADERS });
}

async function findQuote(pda: string) {
  const chain = await fetchChain();
  return chain.quotes.find((q) => q.pubkey === pda);
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ pda: string }> },
) {
  const { pda } = await params;
  const quote = await findQuote(pda);
  if (!quote) {
    return Response.json({ message: "Quote not found" }, { status: 404, headers: HEADERS });
  }
  const meta = tokenMeta(quote.mint);
  const origin = new URL(request.url).origin;
  return Response.json(
    {
      type: "action",
      icon: `${origin}/og.png`,
      title: `Caparra payment of ${fmtNgn(quote.notionalNgn, quote.displayScale)}`,
      description:
        "The merchant is paid in full at checkout. If the CoinGecko rate slips past the band before the window closes, the guarantee pool tops the merchant up automatically.",
      label: "Pay",
      links: {
        actions: [
          {
            label: `Pay ${fmtToken(quote.tokenAmount, meta.symbol, quote.displayScale)}`,
            href: `${origin}/api/actions/pay/${pda}`,
            type: "transaction",
          },
        ],
      },
    },
    { headers: HEADERS },
  );
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ pda: string }> },
) {
  try {
    const { pda } = await params;
    const quote = await findQuote(pda);
    if (!quote) {
      return Response.json({ message: "Quote not found" }, { status: 404, headers: HEADERS });
    }
    if (quote.state !== "open") {
      return Response.json(
        { message: "This quote is no longer open for payment." },
        { status: 400, headers: HEADERS },
      );
    }
    const body = (await request.json()) as { account?: string };
    if (!body.account) {
      return Response.json({ message: "Missing account" }, { status: 400, headers: HEADERS });
    }
    const buyer = new PublicKey(body.account);
    const mint = new PublicKey(quote.mint);
    const merchant = new PublicKey(quote.merchant);
    const buyerAta = getAssociatedTokenAddressSync(mint, buyer);
    const merchantAta = getAssociatedTokenAddressSync(mint, merchant);
    const conn = getConnection();
    const tx = new Transaction();
    const buyerAtaInfo = await conn.getAccountInfo(buyerAta);
    if (!buyerAtaInfo) {
      tx.add(createAssociatedTokenAccountInstruction(buyer, buyerAta, buyer, mint));
    }
    tx.add(
      createTransferInstruction(buyerAta, merchantAta, buyer, quote.tokenAmount),
    );
    const { blockhash } = await conn.getLatestBlockhash("confirmed");
    tx.recentBlockhash = blockhash;
    tx.feePayer = buyer;
    const serialized = tx.serialize({ requireAllSignatures: false });
    return Response.json(
      {
        type: "transaction",
        transaction: serialized.toString("base64"),
        message: `Pay ${fmtNgn(quote.notionalNgn, quote.displayScale)} to the merchant. The payment goes directly to the merchant, in full.`,
      },
      { headers: HEADERS },
    );
  } catch (err) {
    return Response.json(
      { message: err instanceof Error ? err.message : "Could not build the payment" },
      { status: 500, headers: HEADERS },
    );
  }
}
