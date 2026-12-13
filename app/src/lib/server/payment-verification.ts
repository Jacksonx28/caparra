import { PublicKey, type VersionedTransactionResponse } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import bs58 from "bs58";
import { validatePaymentProof, type PaymentProof, type ProofInstruction } from "../../../../shared/payment-proof.ts";

/** Normalize legacy and v0 RPC messages without trusting HTTP input. */
export function paymentProofFromTransaction(tx: VersionedTransactionResponse): PaymentProof {
  const message = tx.transaction.message;
  const keys = message.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses });
  const normalize = (ix: { programIdIndex: number; accountKeyIndexes: number[]; data: Uint8Array }): ProofInstruction => ({
    programId: keys.get(ix.programIdIndex)?.toBase58() ?? "",
    accounts: ix.accountKeyIndexes,
    data: ix.data,
  });
  return {
    signature: tx.transaction.signatures[0], blockTime: tx.blockTime ?? null, error: tx.meta?.err,
    keys: Array.from({ length: keys.length }, (_, index) => ({
      address: keys.get(index)?.toBase58() ?? "",
      signer: message.isAccountSigner(index), writable: message.isAccountWritable(index),
    })),
    instructions: message.compiledInstructions.map(normalize),
    innerInstructions: (tx.meta?.innerInstructions ?? []).flatMap((group) => group.instructions.map((ix) => normalize({
      programIdIndex: ix.programIdIndex, accountKeyIndexes: ix.accounts, data: bs58.decode(ix.data),
    }))),
    preTokenBalances: tx.meta?.preTokenBalances ?? [], postTokenBalances: tx.meta?.postTokenBalances ?? [],
  };
}

export function verifyTransactionPayment(tx: VersionedTransactionResponse,
  expected: { signature: string; quote: PublicKey; merchant: PublicKey; mint: PublicKey; amount: bigint; windowEnd: number },
) {
  return validatePaymentProof(paymentProofFromTransaction(tx), {
    signature: expected.signature, quote: expected.quote.toBase58(), merchant: expected.merchant.toBase58(), mint: expected.mint.toBase58(),
    merchantTokenAccount: getAssociatedTokenAddressSync(expected.mint, expected.merchant).toBase58(),
    amount: expected.amount, windowEnd: expected.windowEnd, now: Math.floor(Date.now() / 1000),
  });
}
