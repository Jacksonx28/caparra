import * as anchor from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { createHash, randomInt } from "node:crypto";
import { TOKENS, UNIT } from "@/lib/constants";
import { derivePremium, medianWorstDrop72h } from "@/lib/maths";
import { fetchChart, fetchRates } from "@/lib/server/coingecko";
import { guardDemoRequest, readObject, RequestError, requestFailure } from "@/lib/server/request-guards";
import { getConnection, getProgram, getProgramId, loadServiceKeypair, loadVerifierKeypair, sendAndConfirm } from "@/lib/server/program";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    guardDemoRequest(request, "issue");
    const body = await readObject(request);
    const mint = typeof body.mint === "string" ? body.mint : "";
    const meta = TOKENS[mint];
    if (!meta || meta.rehearsalMint) throw new RequestError("Choose SOL or USDC.");
    const notionalNgn = body.notionalNgn;
    if (typeof notionalNgn !== "number" || !Number.isSafeInteger(notionalNgn) || notionalNgn <= 0 || notionalNgn > 100_000_000) {
      throw new RequestError("Enter a whole amount in naira, up to ₦100,000,000.");
    }
    const bandBps = body.bandBps ?? 200;
    if (typeof bandBps !== "number" || !Number.isSafeInteger(bandBps) || bandBps < 10 || bandBps > 1000) {
      throw new RequestError("The band must be between 0.1% and 10%.");
    }
    const windowSeconds = body.windowSeconds ?? 72 * 3600;
    if (typeof windowSeconds !== "number" || !Number.isSafeInteger(windowSeconds) || windowSeconds < 60 || windowSeconds > 7 * 24 * 3600) {
      throw new RequestError("The window must be between 1 minute and 7 days.");
    }
    // A stable client nonce lets an ambiguous HTTP/RPC retry recover the
    // same quote instead of charging another premium. Timestamp prefix
    // preserves the receipt list's chronological ordering.
    const quoteIdText = body.quoteId ?? (BigInt(Date.now()) * BigInt(1_000_000) + BigInt(randomInt(1_000_000))).toString();
    if (typeof quoteIdText !== "string" || !/^\d{19}$/.test(quoteIdText) || BigInt(quoteIdText) > BigInt("18446744073709551615")) {
      throw new RequestError("The quote request ID is invalid.");
    }
    const signer = loadServiceKeypair();
    const verifier = loadVerifierKeypair();
    const conn = getConnection();
    const program = getProgram(signer);
    const programId = getProgramId();
    const mintPk = new PublicKey(mint);
    const merchant = signer.publicKey;
    const [poolPda] = PublicKey.findProgramAddressSync([Buffer.from("pool"), mintPk.toBuffer()], programId);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const accounts = program.account as any;
    const pool = await accounts.pool.fetch(poolPda);
    if (!pool.keeper.equals(verifier.publicKey)) throw new RequestError("The service wallet is not the authorised quote verifier.", 503);
    const quoteId = new anchor.BN(quoteIdText);
    const requestedAt = Number(BigInt(quoteId.toString()) / BigInt(1_000_000));
    const [quotePda] = PublicKey.findProgramAddressSync(
      [Buffer.from("quote"), merchant.toBuffer(), quoteId.toArrayLike(Buffer, "le", 8)], programId,
    );
    const notionalScaled = new anchor.BN(notionalNgn).mul(new anchor.BN(UNIT));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    function response(quote: any, signature: string | null, recovered = false) {
      if (!quote.mint.equals(mintPk) || !quote.merchant.equals(merchant) || !quote.notionalNgn.eq(notionalScaled) || Number(quote.bandBps) !== bandBps) {
        throw new RequestError("This request ID already belongs to a different quote.", 409);
      }
      return Response.json({
        quotePda: quotePda.toBase58(), signature, recovered, rate: Number(quote.quoteRateScaled) / UNIT,
        tokenAmount: Number(quote.tokenAmount), premiumAmount: Number(quote.premiumAmount),
        premiumBps: Number(quote.premiumBps), bandBps, windowSeconds: Math.max(0, Number(quote.windowEnd) - Math.floor(requestedAt / 1000)), windowEnd: Number(quote.windowEnd),
        merchant: merchant.toBase58(), mint, symbol: meta.symbol, payPath: `/pay/${quotePda.toBase58()}`,
      });
    }
    const existing = await accounts.quoteRecord.fetchNullable(quotePda);
    if (existing) return response(existing, null, true);
    if (requestedAt > Date.now() + 60_000 || requestedAt < Date.now() - 600_000) {
      throw new RequestError("This quote request expired. Start a new payment link.", 409);
    }
    const rates = await fetchRates();
    const rate = meta.symbol === "SOL" ? rates.sol.ngn : rates.usdc.ngn;
    const chart = await fetchChart(meta.coingeckoId);
    const derivation = derivePremium(meta.symbol as "SOL" | "USDC", medianWorstDrop72h(chart.prices));
    const scaledRate = Math.round(rate * UNIT);
    if (!Number.isSafeInteger(scaledRate) || scaledRate <= 0) throw new RequestError("The market rate is invalid. Please retry shortly.", 503);
    const rawAmount = BigInt(notionalScaled.toString()) * BigInt(meta.tokenScale) / BigInt(scaledRate);
    if (rawAmount <= BigInt(0) || rawAmount > BigInt(Number.MAX_SAFE_INTEGER)) throw new RequestError("Choose a smaller quote amount.");
    const snapshot = { mint, rateNgn: rate, source: rates.source, endpoint: "/simple/price", ts: rates.updatedAt };
    const snapshotHash = createHash("sha256").update(JSON.stringify(snapshot)).digest();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tx = await (program.methods as any).issueQuote(
      quoteId, notionalScaled, new anchor.BN(scaledRate), bandBps, derivation.premiumBps,
      new anchor.BN(windowSeconds), Array.from(snapshotHash),
    ).accounts({
      keeper: verifier.publicKey, merchant, pool: poolPda, mint: mintPk, quote: quotePda,
      merchantTokenAccount: getAssociatedTokenAddressSync(mintPk, merchant), vault: pool.vault,
    }).transaction();
    try {
      const signature = await sendAndConfirm(conn, tx, signer.publicKey.equals(verifier.publicKey) ? [signer] : [signer, verifier]);
      return response(await accounts.quoteRecord.fetch(quotePda), signature);
    } catch (error) {
      const recovered = await accounts.quoteRecord.fetchNullable(quotePda);
      if (recovered) return response(recovered, null, true);
      throw error;
    }
  } catch (error) {
    return requestFailure(error, "The quote could not be confirmed. Retry the same request; it will recover an existing quote if one was created.");
  }
}
