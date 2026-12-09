import * as anchor from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import {
  getConnection,
  getProgram,
  loadServiceKeypair,
  sendAndConfirm,
} from "@/lib/server/program";

export const dynamic = "force-dynamic";

// Registers a buyer's payment against a quote. The registrar is the service
// wallet, but the binding is the program's: the quote must be Open and the
// amount must equal the quote's token_amount exactly, or the chain refuses.
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      quotePda?: string;
      buyer?: string;
      amount?: number;
      signature?: string;
    };
    if (!body.quotePda || !body.buyer || !body.signature || !body.amount) {
      return Response.json({ error: "Missing payment details." }, { status: 400 });
    }
    const paymentTx = bs58.decode(body.signature);
    if (paymentTx.length !== 64) {
      return Response.json({ error: "That payment signature does not parse." }, { status: 400 });
    }
    const signer = loadServiceKeypair();
    const conn = getConnection();
    const program = getProgram(signer);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tx = await (program.methods as any)
      .registerPayment(
        new PublicKey(body.buyer),
        new anchor.BN(body.amount),
        Array.from(paymentTx),
      )
      .accounts({ registrar: signer.publicKey, quote: new PublicKey(body.quotePda) })
      .transaction();
    const signature = await sendAndConfirm(conn, tx, [signer]);
    return Response.json({ signature });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not register the payment";
    return Response.json({ error: message }, { status: 500 });
  }
}
