import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { validatePaymentProof, type PaymentProof } from "../../shared/payment-proof.js";
import { sendAndConfirmHttp } from "./solana_send.js";

/** Normalise RPC data for the same payment policy used by the checkout API. */
export async function fetchPaymentProof(
  connection: Connection,
  signature: string,
): Promise<PaymentProof | null> {
  const result = await connection.getTransaction(signature, {
    commitment: "confirmed",
    maxSupportedTransactionVersion: 0,
  });
  if (!result?.meta) return null;
  const message = result.transaction.message;
  const accountKeys = message.getAccountKeys({ accountKeysFromLookups: result.meta.loadedAddresses });
  return {
    signature: result.transaction.signatures[0],
    blockTime: result.blockTime ?? null,
    error: result.meta.err,
    keys: Array.from({ length: accountKeys.length }, (_, index) => ({
      address: accountKeys.get(index)!.toBase58(),
      signer: message.isAccountSigner(index),
      writable: message.isAccountWritable(index),
    })),
    instructions: message.compiledInstructions.map((ix) => ({
      programId: accountKeys.get(ix.programIdIndex)!.toBase58(),
      accounts: Array.from(ix.accountKeyIndexes),
      data: ix.data,
    })),
    innerInstructions: (result.meta.innerInstructions ?? []).flatMap((group) => group.instructions.map((ix) => ({
      programId: accountKeys.get(ix.programIdIndex)!.toBase58(),
      accounts: ix.accounts,
      data: anchor.utils.bytes.bs58.decode(ix.data),
    }))),
    preTokenBalances: result.meta.preTokenBalances ?? [],
    postTokenBalances: result.meta.postTokenBalances ?? [],
  };
}

/**
 * Discover QR/Blink payments by their quote reference. Automatic attestation
 * is limited to the keeper or explicitly configured app merchant, so arbitrary
 * legacy quotes cannot obtain an attestation for an untrusted quote rate.
 */
export async function registerObservedPayment(args: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  program: any;
  quoteKey: PublicKey;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  quote: any;
  poolKey: PublicKey;
  keeper: Keypair;
  demoMerchant?: PublicKey;
  now: number;
  sendTransaction?: typeof sendAndConfirmHttp;
}): Promise<{ paymentSignature: string; registrationSignature: string; buyer: string } | null> {
  const { program, quoteKey, quote, poolKey, keeper, now } = args;
  const approvedMerchant = quote.merchant.equals(keeper.publicKey) ||
    (args.demoMerchant !== undefined && quote.merchant.equals(args.demoMerchant));
  if (!approvedMerchant || now >= Number(quote.windowEnd.toString())) return null;
  const connection: Connection = program.provider.connection;
  const recent = await connection.getSignaturesForAddress(quoteKey, { limit: 20 }, "confirmed");
  for (const candidate of recent) {
    if (candidate.err) continue;
    const proof = await fetchPaymentProof(connection, candidate.signature);
    if (!proof) continue;
    let payment;
    try {
      payment = validatePaymentProof(proof, {
        signature: candidate.signature,
        quote: quoteKey.toBase58(),
        merchant: quote.merchant.toBase58(),
        mint: quote.mint.toBase58(),
        merchantTokenAccount: getAssociatedTokenAddressSync(quote.mint, quote.merchant).toBase58(),
        amount: BigInt(quote.tokenAmount.toString()),
        windowEnd: Number(quote.windowEnd.toString()),
        now,
      });
    } catch {
      // Issuance, unrelated transactions and invalid references are not payments.
      continue;
    }
    const tx = await program.methods
      .registerPayment(new PublicKey(payment.buyer), new anchor.BN(payment.amount.toString()),
        Array.from(anchor.utils.bytes.bs58.decode(candidate.signature)))
      .accounts({ registrar: keeper.publicKey, pool: poolKey, quote: quoteKey })
      .transaction();
    const registrationSignature = await (args.sendTransaction ?? sendAndConfirmHttp)(connection, tx, [keeper]);
    return { paymentSignature: candidate.signature, registrationSignature, buyer: payment.buyer };
  }
  return null;
}
