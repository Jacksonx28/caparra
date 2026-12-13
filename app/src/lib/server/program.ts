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
import fs from "node:fs";
import path from "node:path";
import { PROGRAM_ID, RPC_URL } from "../constants";
import { sendAndConfirmHttp } from "./transaction-send";
import bundledIdl from "./caparra-idl.json";

export function getConnection(): Connection {
  return new Connection(process.env.SOLANA_RPC_URL ?? RPC_URL, {
    commitment: "confirmed",
    fetch: (input, init) => fetch(input, {
      ...init, signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
    }),
  });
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

/** Keep the existing merchant wallet; supply the pool's attestor separately. */
export function loadVerifierKeypair(): Keypair {
  if (process.env.CAPARRA_KEEPER_KEYPAIR) {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(process.env.CAPARRA_KEEPER_KEYPAIR) as number[]));
  }
  if (process.env.CAPARRA_KEEPER_KEYPAIR_PATH) {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(
      /*turbopackIgnore: true*/ process.env.CAPARRA_KEEPER_KEYPAIR_PATH, "utf8",
    )) as number[]));
  }
  // Existing single-wallet dev setups need no additional secret. Every
  // write still checks that this key matches the pool's configured keeper.
  return loadServiceKeypair();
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
  return new anchor.Program({ ...loadIdl(), address: getProgramId().toBase58() }, provider);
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
  return sendAndConfirmHttp(conn, tx, signers, { timeoutMs: 45_000, pollMs: 1500 });
}
