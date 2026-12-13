import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, Transaction } from "@solana/web3.js";

/**
 * Submit one signed transaction and confirm its exact signature over HTTPS.
 * A lost RPC response may mean the transaction already landed. Retries reuse
 * the same bytes, never a new blockhash/signature that could repeat a transfer.
 * On expiry or timeout the caller gets the signature for reconciliation; the
 * keeper re-reads onchain quote state on its next pass before doing more work.
 */
export async function sendAndConfirmHttp(
  connection: Connection,
  tx: Transaction,
  signers: Keypair[],
  opts: { timeoutMs?: number; pollMs?: number; maxAttempts?: number } = {},
): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? 120_000;
  const pollMs = opts.pollMs ?? 2_000;
  const maxAttempts = opts.maxAttempts ?? 3;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 ||
    !Number.isSafeInteger(pollMs) || pollMs < 0 ||
    !Number.isSafeInteger(maxAttempts) || maxAttempts <= 0) {
    throw new Error("invalid transaction polling options");
  }
  if (signers.length === 0) throw new Error("sendAndConfirmHttp needs at least one signer");
  if (!tx.feePayer) tx.feePayer = signers[0].publicKey;

  const deadline = Date.now() + timeoutMs;
  let signature: string | undefined;
  const bounded = async <T>(request: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        request,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(
            `transaction ${signature ?? "submission"} not confirmed within ${timeoutMs}ms; reconcile before retrying`,
          )), Math.max(0, deadline - Date.now()));
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const { blockhash, lastValidBlockHeight } = await bounded(connection.getLatestBlockhash("confirmed"));
  tx.recentBlockhash = blockhash;
  tx.lastValidBlockHeight = lastValidBlockHeight;
  tx.sign(...signers);
  if (!tx.signature) throw new Error("transaction has no fee-payer signature");
  signature = anchor.utils.bytes.bs58.encode(tx.signature);
  const bytes = tx.serialize();
  let attempts = 0;

  while (Date.now() < deadline) {
    if (attempts < maxAttempts) {
      attempts += 1;
      try {
        await bounded(connection.sendRawTransaction(bytes, {
          skipPreflight: false,
          preflightCommitment: "confirmed",
          maxRetries: 0,
        }));
      } catch {
        // The response is ambiguous. Poll the signature we signed locally;
        // the next attempt, if needed, resubmits exactly the same bytes.
      }
    }

    let status;
    let expired = false;
    try {
      status = (await bounded(connection.getSignatureStatuses([signature], {
        searchTransactionHistory: true,
      }))).value[0];
      if (!status) {
        expired = await bounded(connection.getBlockHeight("finalized")) > lastValidBlockHeight;
        if (expired) {
          // Check historical status again after finalised expiry before
          // reporting an outcome; never rebuild this transaction here.
          status = (await bounded(connection.getSignatureStatuses([signature], {
            searchTransactionHistory: true,
          }))).value[0];
        }
      }
    } catch {
      // RPC failure is not proof of transaction failure. Keep polling within
      // this call's deadline, with the same signed transaction only.
    }
    if (status?.err) {
      throw new Error(`transaction ${signature} failed onchain: ${JSON.stringify(status.err)}`);
    }
    if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") {
      return signature;
    }
    if (expired && !status) {
      throw new Error(`transaction ${signature} expired without confirmed history; reconcile before retrying`);
    }
    if (Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(pollMs, deadline - Date.now())));
  }
  throw new Error(`transaction ${signature} not confirmed within ${timeoutMs}ms; reconcile before retrying`);
}
