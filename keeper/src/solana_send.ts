import { Connection, Keypair, Transaction } from "@solana/web3.js";

/**
 * Send a legacy transaction and confirm it by polling getSignatureStatuses
 * over plain HTTPS RPC.
 *
 * Why not web3.js sendAndConfirmTransaction: its confirmation strategies
 * subscribe over a websocket, and websocket connections are not usable in
 * every environment this keeper runs in (a sandboxed VM behind an HTTP
 * proxy, for one: the ws handshake fails and transactions that actually
 * landed get reported as expired). Polling the signature status over the
 * same HTTPS endpoint used for everything else is slower by a second or
 * two and works everywhere HTTP does.
 *
 * If the blockhash expires before the transaction lands, the transaction
 * is rebuilt with a fresh blockhash, re-signed, and resent, up to
 * maxAttempts times.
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
  if (signers.length === 0) throw new Error("sendAndConfirmHttp needs at least one signer");
  if (!tx.feePayer) tx.feePayer = signers[0].publicKey;

  const started = Date.now();
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
    tx.recentBlockhash = blockhash;
    tx.lastValidBlockHeight = lastValidBlockHeight;
    tx.sign(...signers);
    const signature = await connection.sendRawTransaction(tx.serialize(), {
      skipPreflight: false,
      preflightCommitment: "confirmed",
    });

    for (;;) {
      const { value } = await connection.getSignatureStatuses([signature], {
        searchTransactionHistory: false,
      });
      const status = value[0];
      if (status) {
        if (status.err) {
          throw new Error(`transaction ${signature} failed onchain: ${JSON.stringify(status.err)}`);
        }
        if (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized") {
          return signature;
        }
      }
      const height = await connection.getBlockHeight("confirmed");
      if (height > lastValidBlockHeight) {
        lastError = new Error(`transaction ${signature} expired (block height exceeded)`);
        break;
      }
      if (Date.now() - started > timeoutMs) {
        throw lastError ?? new Error(`transaction ${signature} not confirmed within ${timeoutMs}ms`);
      }
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  }
  throw lastError ?? new Error("transaction could not be sent");
}
