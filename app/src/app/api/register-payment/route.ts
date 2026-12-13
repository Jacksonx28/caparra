import * as anchor from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { getConnection, getProgram, loadServiceKeypair, loadVerifierKeypair, sendAndConfirm } from "@/lib/server/program";
import { verifyTransactionPayment } from "@/lib/server/payment-verification";
import { guardDemoRequest, readObject, RequestError, requestFailure } from "@/lib/server/request-guards";
import { InvalidPaymentError } from "../../../../../shared/payment-proof";

export const dynamic = "force-dynamic";

/** Only verified chain evidence is attested by the pool keeper. */
export async function POST(request: Request) {
  try {
    guardDemoRequest(request, "register");
    const body = await readObject(request);
    if (typeof body.quotePda !== "string") throw new RequestError("A quote address is required.");
    let quotePda: PublicKey;
    try { quotePda = new PublicKey(body.quotePda); } catch { throw new RequestError("The quote address is invalid."); }
    if (body.signature !== undefined && typeof body.signature !== "string") throw new RequestError("The payment signature is invalid.");
    if (typeof body.signature === "string") {
      try { if (bs58.decode(body.signature).length !== 64) throw new Error(); }
      catch { throw new RequestError("The payment signature is invalid."); }
    }
    const merchant = loadServiceKeypair();
    const signer = loadVerifierKeypair();
    const conn = getConnection();
    const program = getProgram(signer);
    // Anchor supplies the account namespace from the bundled IDL.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const accounts = program.account as any;
    const quote = await accounts.quoteRecord.fetchNullable(quotePda);
    if (!quote) throw new RequestError("Quote not found.", 404);
    const pool = await accounts.pool.fetch(quote.pool);
    if (!pool.keeper.equals(signer.publicKey) || !quote.merchant.equals(merchant.publicKey)) {
      throw new RequestError("This quote is not issued by the configured demo merchant and verifier.", 403);
    }
    const recorded = quote.paymentRegistered ? bs58.encode(Uint8Array.from(quote.paymentTx)) : null;
    if (recorded) {
      if (body.signature && body.signature !== recorded) throw new RequestError("This quote already has a different payment.", 409);
      return Response.json({ signature: recorded, alreadyRegistered: true });
    }
    if (!Object.hasOwn(quote.state, "open") || Number(quote.windowEnd) <= Math.floor(Date.now() / 1000)) {
      throw new RequestError("This quote is no longer open for payment registration.", 409);
    }
    const amount = BigInt(quote.tokenAmount.toString());
    if (body.amount !== undefined && (!Number.isSafeInteger(body.amount) || BigInt(body.amount as number) !== amount)) {
      throw new RequestError("The submitted amount does not match the quote.");
    }
    const candidates = typeof body.signature === "string"
      ? [body.signature]
      : (await conn.getSignaturesForAddress(quotePda, { limit: 12 }, "confirmed")).filter((s) => !s.err).map((s) => s.signature);
    for (const candidate of candidates) {
      const payment = await conn.getTransaction(candidate, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
      if (!payment) {
        if (body.signature) throw new RequestError("The payment is not confirmed yet. Retry recording the same payment.", 409);
        continue;
      }
      let verified;
      try {
        verified = verifyTransactionPayment(payment, {
          signature: candidate, quote: quotePda, merchant: quote.merchant, mint: quote.mint,
          amount, windowEnd: Number(quote.windowEnd),
        });
      } catch (error) {
        if (error instanceof InvalidPaymentError) {
          if (body.signature) throw new RequestError(error.message);
          continue;
        }
        throw error;
      }
      if (body.buyer !== undefined && body.buyer !== verified.buyer) throw new RequestError("The submitted buyer did not make this payment.");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tx = await (program.methods as any).registerPayment(
        new PublicKey(verified.buyer), new anchor.BN(amount.toString()), Array.from(bs58.decode(candidate)),
      ).accounts({ registrar: signer.publicKey, pool: quote.pool, quote: quotePda }).transaction();
      try {
        const signature = await sendAndConfirm(conn, tx, [signer]);
        return Response.json({ signature, paymentSignature: candidate });
      } catch (error) {
        // A concurrent keeper/browser registration is a successful retry
        // only when a fresh account records the same verified payment.
        const latest = await accounts.quoteRecord.fetch(quotePda);
        if (latest.paymentRegistered && bs58.encode(Uint8Array.from(latest.paymentTx)) === candidate) {
          return Response.json({ signature: candidate, paymentSignature: candidate, alreadyRegistered: true });
        }
        throw error;
      }
    }
    return Response.json({ pending: true }, { status: 202 });
  } catch (error) {
    return requestFailure(error, "Payment verification is temporarily unavailable. Retry recording the same payment; do not pay again.");
  }
}
