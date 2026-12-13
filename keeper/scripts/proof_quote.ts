/**
 * Issue + pay + register one more quote on the existing wSOL pool, for a
 * second keeper settlement attempt. Same staging rules as proof_setup.ts:
 * this script never settles; the running keeper does.
 * Env: BAND_BPS (default 10), WINDOW_SECONDS (default 180),
 * TARGET_TOKEN_AMOUNT (default 10000), plus the keypair/RPC env of
 * proof_setup.ts.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import {
  createTransferInstruction,
  getAssociatedTokenAddressSync,
  NATIVE_MINT,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { loadConfig } from "../src/config.js";
import { CoinGeckoRates } from "../src/rates.js";
import { snapshotHash, toScaledRate } from "../src/logic.js";
import { sendAndConfirmHttp } from "../src/solana_send.js";

const { BN } = anchor;

function loadKeypair(filePath: string): Keypair {
  const secret = JSON.parse(fs.readFileSync(filePath, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(secret));
}

function pda(seeds: (Buffer | Uint8Array)[], programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, programId)[0];
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  const deployer = loadKeypair(cfg.keypairPath);
  const merchantPath =
    process.env.MERCHANT_KEYPAIR_PATH ??
    path.join(os.homedir(), "workspace", "caparra-build", "test_buyer_keypair.json");
  const merchant = loadKeypair(merchantPath);
  const bandBps = Number(process.env.BAND_BPS ?? 10);
  const premiumBps = 250;
  const windowSeconds = Number(process.env.WINDOW_SECONDS ?? 180);
  const targetTokenAmount = Number(process.env.TARGET_TOKEN_AMOUNT ?? 10_000);

  const connection = new Connection(cfg.rpcUrl, "confirmed");
  const wallet = new anchor.Wallet(deployer);
  const provider = new anchor.AnchorProvider(connection, wallet, { commitment: "confirmed" });
  const idl = JSON.parse(fs.readFileSync(cfg.idlPath, "utf8"));
  idl.address = cfg.programId.toBase58();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const program: any = new anchor.Program(idl as anchor.Idl, provider);
  const programId = cfg.programId;

  const solPoolKey = pda([Buffer.from("pool"), NATIVE_MINT.toBuffer()], programId);
  const solPool = await program.account.pool.fetch(solPoolKey);
  const solVaultKey = solPool.vault as PublicKey;
  const deployerWsolAta = getAssociatedTokenAddressSync(NATIVE_MINT, deployer.publicKey);
  const merchantWsolAta = getAssociatedTokenAddressSync(NATIVE_MINT, merchant.publicKey);

  const rates = new CoinGeckoRates(cfg.coingeckoApiKey);
  const simple = await rates.simplePriceNgn("solana");
  const quoteRateScaled = toScaledRate(simple.ngn);
  if (!Number.isSafeInteger(targetTokenAmount) || targetTokenAmount <= 0) throw new Error("Invalid TARGET_TOKEN_AMOUNT");
  // NGN and rate both use 1e6; wSOL base units use 1e9. Round the
  // notional up so integer conversion does not underfund the target.
  const notionalNgn = (BigInt(targetTokenAmount) * quoteRateScaled + 999_999_999n) / 1_000_000_000n;
  const quoteId = Math.floor(Date.now() / 1000);
  const quoteHash = snapshotHash({ endpoint: simple.endpoint, raw: simple.raw });
  const quoteKey = pda(
    [Buffer.from("quote"), merchant.publicKey.toBuffer(), new BN(quoteId).toArrayLike(Buffer, "le", 8)],
    programId,
  );

  const issueTx = await program.methods
    .issueQuote(
      new BN(quoteId),
      new BN(notionalNgn.toString()),
      new BN(quoteRateScaled.toString()),
      bandBps,
      premiumBps,
      new BN(windowSeconds),
      Array.from(quoteHash.bytes),
    )
    .accounts({
      keeper: deployer.publicKey,
      merchant: merchant.publicKey,
      pool: solPoolKey,
      mint: NATIVE_MINT,
      quote: quoteKey,
      merchantTokenAccount: merchantWsolAta,
      vault: solVaultKey,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .transaction();
  const issueSig = await sendAndConfirmHttp(connection, issueTx, [deployer, merchant]);

  const issued = await program.account.quoteRecord.fetch(quoteKey);
  const tokenAmount = BigInt(issued.tokenAmount.toString());

  const paymentInstruction = createTransferInstruction(deployerWsolAta, merchantWsolAta, deployer.publicKey, tokenAmount, [], TOKEN_PROGRAM_ID);
  paymentInstruction.keys.push({ pubkey: quoteKey, isSigner: false, isWritable: false });
  const payTx = new Transaction().add(paymentInstruction);
  const paymentSig = await sendAndConfirmHttp(connection, payTx, [deployer]);

  const paymentTxBytes = Array.from(anchor.utils.bytes.bs58.decode(paymentSig));
  const registerTx = await program.methods
    .registerPayment(deployer.publicKey, new BN(tokenAmount.toString()), paymentTxBytes)
    .accounts({ registrar: deployer.publicKey, pool: solPoolKey, quote: quoteKey })
    .transaction();
  const registerSig = await sendAndConfirmHttp(connection, registerTx, [deployer]);

  console.log(
    JSON.stringify(
      {
        quote: quoteKey.toBase58(),
        quoteId,
        quoteRateNgn: simple.ngn,
        tokenAmount: tokenAmount.toString(),
        bandBps,
        windowSeconds,
        windowEndIso: new Date(Number(issued.windowEnd.toString()) * 1000).toISOString(),
        signatures: { issueQuote: issueSig, payment: paymentSig, registerPayment: registerSig },
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(`proof_quote fatal: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  process.exit(1);
});
