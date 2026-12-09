import * as anchor from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { createHash } from "node:crypto";
import { TOKENS, UNIT } from "@/lib/constants";
import { derivePremium, medianWorstDrop72h } from "@/lib/maths";
import { fetchChart, fetchRates } from "@/lib/server/coingecko";
import {
  getConnection,
  getProgram,
  getProgramId,
  loadServiceKeypair,
  sendAndConfirm,
} from "@/lib/server/program";

export const dynamic = "force-dynamic";

// Issues a real quote on devnet. In this v1 the service wallet signs as the
// merchant (the demo merchant), which the UI states plainly wherever the
// action appears. The CoinGecko rate is read on the server at issue time and
// its snapshot hash is stored on the quote.
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      mint?: string;
      notionalNgn?: number;
      bandBps?: number;
      windowSeconds?: number;
    };
    const mint = body.mint ?? "";
    const meta = TOKENS[mint];
    if (!meta || meta.rehearsalMint) {
      return Response.json({ error: "Choose SOL or USDC." }, { status: 400 });
    }
    const notionalNgn = Math.floor(body.notionalNgn ?? 0);
    if (!Number.isFinite(notionalNgn) || notionalNgn <= 0 || notionalNgn > 100_000_000) {
      return Response.json({ error: "Enter an amount in naira, up to ₦100,000,000." }, { status: 400 });
    }
    const bandBps = Math.floor(body.bandBps ?? 200);
    if (bandBps < 10 || bandBps > 1000) {
      return Response.json({ error: "The band must be between 0.1% and 10%." }, { status: 400 });
    }
    const windowSeconds = Math.floor(body.windowSeconds ?? 72 * 3600);
    if (windowSeconds < 60 || windowSeconds > 7 * 24 * 3600) {
      return Response.json({ error: "The window must be between 1 minute and 7 days." }, { status: 400 });
    }

    const rates = await fetchRates();
    const rate = meta.symbol === "SOL" ? rates.sol.ngn : rates.usdc.ngn;
    if (!rate || rate <= 0) throw new Error("CoinGecko returned no rate");
    const chart = await fetchChart(meta.coingeckoId);
    const derivation = derivePremium(
      meta.symbol as "SOL" | "USDC",
      medianWorstDrop72h(chart.prices),
    );

    const signer = loadServiceKeypair();
    const conn = getConnection();
    const program = getProgram(signer);
    const programId = getProgramId();
    const mintPk = new PublicKey(mint);
    const merchant = signer.publicKey;

    const [poolPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("pool"), mintPk.toBuffer()],
      programId,
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pool = await (program.account as any).pool.fetch(poolPda);
    const vault = pool.vault as PublicKey;

    const quoteId = new anchor.BN(Math.floor(Date.now() / 1000));
    const [quotePda] = PublicKey.findProgramAddressSync(
      [Buffer.from("quote"), merchant.toBuffer(), quoteId.toArrayLike(Buffer, "le", 8)],
      programId,
    );
    const merchantTokenAccount = getAssociatedTokenAddressSync(mintPk, merchant);

    const quoteRateScaled = new anchor.BN(Math.round(rate * UNIT));
    const notionalScaled = new anchor.BN(notionalNgn).mul(new anchor.BN(UNIT));
    const snapshot = {
      mint,
      rateNgn: rate,
      source: rates.source,
      endpoint: "/simple/price",
      ts: Math.floor(Date.now() / 1000),
    };
    const snapshotHash = createHash("sha256")
      .update(JSON.stringify(snapshot))
      .digest();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const methods = (program.methods as any).issueQuote(
      quoteId,
      notionalScaled,
      quoteRateScaled,
      bandBps,
      derivation.premiumBps,
      new anchor.BN(windowSeconds),
      Array.from(snapshotHash),
    );
    const tx = await methods
      .accounts({
        merchant,
        pool: poolPda,
        mint: mintPk,
        quote: quotePda,
        merchantTokenAccount,
        vault,
      })
      .transaction();
    const signature = await sendAndConfirm(conn, tx, [signer]);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const quote = await (program.account as any).quoteRecord.fetch(quotePda);
    return Response.json({
      quotePda: quotePda.toBase58(),
      signature,
      rate,
      tokenAmount: Number(quote.tokenAmount),
      premiumAmount: Number(quote.premiumAmount),
      premiumBps: derivation.premiumBps,
      bandBps,
      windowSeconds,
      merchant: merchant.toBase58(),
      mint,
      symbol: meta.symbol,
      payPath: `/pay/${quotePda.toBase58()}`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not issue the quote";
    return Response.json({ error: message }, { status: 500 });
  }
}
