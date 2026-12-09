/** Read-only check of the Job A quote, pool and balances. Never sends a tx. */
import fs from "node:fs";
import * as anchor from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, NATIVE_MINT } from "@solana/spl-token";
import { loadConfig } from "../src/config.js";

async function main(): Promise<void> {
  const cfg = loadConfig();
  const connection = new Connection(cfg.rpcUrl, "confirmed");
  const idl = JSON.parse(fs.readFileSync(cfg.idlPath, "utf8"));
  idl.address = cfg.programId.toBase58();
  const provider = new anchor.AnchorProvider(
    connection,
    new anchor.Wallet(anchor.web3.Keypair.generate()),
    { commitment: "confirmed" },
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const program: any = new anchor.Program(idl as anchor.Idl, provider);
  const quoteKey = new PublicKey("5kWMXcPXZ3QCJD4TsZoWVb6HaB523ZeQ5q7H2UoWHof8");
  const q = await program.account.quoteRecord.fetch(quoteKey);
  const pool = await program.account.pool.fetch(q.pool as PublicKey);
  const vaultBal = await connection.getTokenAccountBalance(pool.vault as PublicKey);
  const merchantAta = getAssociatedTokenAddressSync(NATIVE_MINT, q.merchant as PublicKey);
  const merchantBal = await connection.getTokenAccountBalance(merchantAta);
  console.log(
    JSON.stringify(
      {
        state: q.state,
        quoteRateScaled: q.quoteRateScaled.toString(),
        settlementRateScaled: q.settlementRateScaled.toString(),
        settlementHash: Buffer.from(q.settlementSnapshotHash as number[]).toString("hex"),
        tokenAmount: q.tokenAmount.toString(),
        premiumAmount: q.premiumAmount.toString(),
        windowEndIso: new Date(Number(q.windowEnd.toString()) * 1000).toISOString(),
        poolOpenExposure: pool.openExposure.toString(),
        poolTotalPaidOut: pool.totalPaidOut.toString(),
        poolTotalQuotes: pool.totalQuotes.toString(),
        vaultRaw: vaultBal.value.amount,
        merchantAtaRaw: merchantBal.value.amount,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(`job_a_check fatal: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
