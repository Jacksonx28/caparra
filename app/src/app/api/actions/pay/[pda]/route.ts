import { PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  createTransferInstruction,
  createSyncNativeInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { fmtNgn, fmtToken } from "@/lib/format";
import { tokenMeta } from "@/lib/constants";
import { fetchQuote } from "@/lib/server/chain";
import { getConnection, loadServiceKeypair } from "@/lib/server/program";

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
  const result = await fetchQuote(pda, { allowStale: false });
  if (result === "unavailable") throw new Error("The chain is temporarily unavailable. Try again shortly.");
  return result === "missing" ? undefined : result.quote;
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
            label: `Pay ${fmtToken(quote.tokenAmount, meta.symbol, meta.tokenScale)}`,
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
    if (quote.state !== "open" || quote.paymentRegistered || quote.windowEnd <= Math.floor(Date.now() / 1000)) {
      return Response.json(
        { message: "This quote is no longer open for payment." },
        { status: 400, headers: HEADERS },
      );
    }
    if (quote.windowEnd - Math.floor(Date.now() / 1000) < 45) {
      return Response.json({ message: "This quote is too close to expiry to confirm and register a payment. Ask for a new link." }, { status: 409, headers: HEADERS });
    }
    const body = (await request.json()) as { account?: string };
    if (!body.account) {
      return Response.json({ message: "Missing account" }, { status: 400, headers: HEADERS });
    }
    const buyer = new PublicKey(body.account);
    const mint = new PublicKey(quote.mint);
    const merchant = new PublicKey(quote.merchant);
    if (!merchant.equals(loadServiceKeypair().publicKey)) {
      return Response.json({ message: "This link is not issued by the configured demo merchant." }, { status: 403, headers: HEADERS });
    }
    if (buyer.equals(merchant)) return Response.json({ message: "The buyer must be different from the merchant." }, { status: 400, headers: HEADERS });
    const buyerAta = getAssociatedTokenAddressSync(mint, buyer);
    const merchantAta = getAssociatedTokenAddressSync(mint, merchant);
    const conn = getConnection();
    const tx = new Transaction();
    const buyerAtaInfo = await conn.getAccountInfo(buyerAta);
    if (!buyerAtaInfo) {
      tx.add(createAssociatedTokenAccountInstruction(buyer, buyerAta, buyer, mint));
    }
    if (quote.mint === "So11111111111111111111111111111111111111112") {
      const wrapped = buyerAtaInfo ? BigInt((await conn.getTokenAccountBalance(buyerAta)).value.amount) : BigInt(0);
      const shortfall = BigInt(quote.tokenAmount) - wrapped;
      if (shortfall > BigInt(0)) tx.add(
        SystemProgram.transfer({ fromPubkey: buyer, toPubkey: buyerAta, lamports: shortfall }),
        createSyncNativeInstruction(buyerAta),
      );
    }
    const transfer = createTransferInstruction(buyerAta, merchantAta, buyer, BigInt(quote.tokenAmount));
    transfer.keys.push({ pubkey: new PublicKey(pda), isSigner: false, isWritable: false });
    tx.add(transfer);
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
      { message: err instanceof Error && err.message.startsWith("The chain") ? err.message : "Could not build the payment. Check the account and try again." },
      { status: 500, headers: HEADERS },
    );
  }
}
