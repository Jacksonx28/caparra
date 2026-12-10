// Server side Anchor program handle and transaction sending.
// Sending follows the keeper's proven approach on this machine: send the raw
// transaction, then confirm by polling signature status over HTTPS instead
// of relying on a websocket subscription.

import * as anchor from "@coral-xyz/anchor";
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  type TransactionSignature,
} from "@solana/web3.js";
import bs58 from "bs58";
import fs from "node:fs";
import path from "node:path";
import { PROGRAM_ID, RPC_URL } from "../constants";
import bundledIdl from "./caparra-idl.json";

export function getConnection(): Connection {
  return new Connection(process.env.SOLANA_RPC_URL ?? RPC_URL, "confirmed");
}

export function loadIdl(): anchor.Idl {
  const idlPath =
    process.env.CAPARRA_IDL_PATH ??
    path.join(process.cwd(), "..", "target", "idl", "caparra.json");
  try {
    return JSON.parse(
      fs.readFileSync(/*turbopackIgnore: true*/ idlPath, "utf8"),
    ) as anchor.Idl;
  } catch {
    // The IDL also ships bundled inside the app (caparra-idl.json, copied
    // from target/idl at the same anchor build). Hosts that deploy only the
    // app folder (Vercel, root directory app/) have no sibling target/
    // directory: the read above throws ENOENT there, which took /api/chain,
    // the receipt pages and the pay pages down while the rest of the site
    // loaded. Fall back to the bundled copy so the deployed app is
    // self-contained. Keep the bundled file in sync when the program's
    // interface changes.
    return bundledIdl as unknown as anchor.Idl;
  }
}

/**
 * The service signer (the demo service wallet). Two sources, in order:
 * 1. CAPARRA_SERVICE_KEYPAIR env var: the keypair as a JSON array string.
 *    This is the production route (Vercel has no filesystem for key files);
 *    the value lives only in the host's env settings, never in the repo.
 * 2. KEEPER_KEYPAIR_PATH env var: path to the keypair JSON file, for local
 *    development. The file never enters the repo or the browser.
 */
export function loadServiceKeypair(): Keypair {
  const fromEnv = process.env.CAPARRA_SERVICE_KEYPAIR;
  if (fromEnv) {
    const secret = JSON.parse(fromEnv) as number[];
    return Keypair.fromSecretKey(Uint8Array.from(secret));
  }
  const keypairPath = process.env.KEEPER_KEYPAIR_PATH;
  if (!keypairPath) {
    throw new Error(
      "No service keypair configured. Set CAPARRA_SERVICE_KEYPAIR (keypair JSON array) or KEEPER_KEYPAIR_PATH (path to the keypair file) on the server.",
    );
  }
  const secret = JSON.parse(
    fs.readFileSync(/*turbopackIgnore: true*/ keypairPath, "utf8"),
  ) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(secret));
}

/** Minimal wallet for AnchorProvider, avoiding the anchor.Wallet export (absent from the ESM build). */
class PayerWallet {
  constructor(readonly payer: Keypair) {}
  get publicKey(): PublicKey {
    return this.payer.publicKey;
  }
  async signTransaction<T extends Transaction>(tx: T): Promise<T> {
    tx.partialSign(this.payer);
    return tx;
  }
  async signAllTransactions<T extends Transaction>(txs: T[]): Promise<T[]> {
    for (const tx of txs) tx.partialSign(this.payer);
    return txs;
  }
}

export function getProgram(signer?: Keypair): anchor.Program {
  const conn = getConnection();
  const wallet = new PayerWallet(signer ?? Keypair.generate());
  const provider = new anchor.AnchorProvider(
    conn,
    wallet as unknown as anchor.Wallet,
    { commitment: "confirmed" },
  );
  return new anchor.Program(loadIdl(), provider);
}

export function getProgramId(): PublicKey {
  return new PublicKey(process.env.CAPARRA_PROGRAM_ID ?? PROGRAM_ID);
}

/** Send a signed transaction and confirm by polling. Returns the signature. */
export async function sendAndConfirm(
  conn: Connection,
  tx: Transaction,
  signers: Keypair[],
): Promise<TransactionSignature> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { blockhash } = await conn.getLatestBlockhash("confirmed");
    tx.recentBlockhash = blockhash;
    tx.feePayer = signers[0].publicKey;
    tx.sign(...signers);
    const raw = tx.serialize();
    const sig = bs58.encode(
      // The first signature is the transaction id.
      (tx.signatures[0].signature as Buffer) ?? Buffer.alloc(64),
    );
    await conn.sendRawTransaction(raw, { skipPreflight: false });
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline) {
      const { value } = await conn.getSignatureStatuses([sig]);
      const status = value[0];
      if (status) {
        if (status.err) {
          throw new Error(
            `Transaction ${sig} failed onchain: ${JSON.stringify(status.err)}`,
          );
        }
        if (
          status.confirmationStatus === "confirmed" ||
          status.confirmationStatus === "finalized"
        ) {
          return sig;
        }
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
    lastError = new Error(`Transaction ${sig} did not confirm in time`);
  }
  throw lastError instanceof Error ? lastError : new Error("Send failed");
}
