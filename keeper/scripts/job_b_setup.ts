/**
 * Job B setup (Day 5): generate the dedicated demo service wallet and fund
 * it from the deployer. The secret key is written straight to the secrets
 * folder (mode 600) and NEVER printed; only the public address and the
 * funding signature leave this script.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { loadConfig } from "../src/config.js";
import { sendAndConfirmHttp } from "../src/solana_send.js";

async function main(): Promise<void> {
  const cfg = loadConfig();
  const secretsDir = path.join(os.homedir(), "workspace", "superteam-long-tail", "secrets");
  const servicePath = path.join(secretsDir, "caparra-service.json");
  if (fs.existsSync(servicePath)) {
    throw new Error(`Refusing to overwrite existing ${servicePath}`);
  }
  const service = Keypair.generate();
  fs.writeFileSync(servicePath, JSON.stringify(Array.from(service.secretKey)), { mode: 0o600 });
  fs.chmodSync(servicePath, 0o600);
  console.log(`service wallet public address: ${service.publicKey.toBase58()}`);
  console.log(`keypair file written (mode 600): ${servicePath}`);

  const deployerSecret = JSON.parse(fs.readFileSync(cfg.keypairPath, "utf8")) as number[];
  const deployer = Keypair.fromSecretKey(Uint8Array.from(deployerSecret));
  const connection = new Connection(cfg.rpcUrl, "confirmed");
  const before = await connection.getBalance(deployer.publicKey);
  const amount = Math.floor(0.5 * LAMPORTS_PER_SOL);
  const tx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: deployer.publicKey,
      toPubkey: new PublicKey(service.publicKey.toBase58()),
      lamports: amount,
    }),
  );
  const sig = await sendAndConfirmHttp(connection, tx, [deployer]);
  const serviceBalance = await connection.getBalance(service.publicKey);
  const after = await connection.getBalance(deployer.publicKey);
  console.log(
    JSON.stringify(
      {
        fundingTx: sig,
        amountLamports: amount,
        serviceBalanceLamports: serviceBalance,
        deployerBalanceBefore: before,
        deployerBalanceAfter: after,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(`job_b_setup fatal: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  process.exit(1);
});
