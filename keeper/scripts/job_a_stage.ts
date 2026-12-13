/**
 * Job A staging (Day 5): issue + pay + register one quote on the existing
 * wSOL pool, then STOP. Settlement is the running keeper's job alone; this
 * script never calls auto_payout or expire_quote.
 *
 * Rehearsal shape, stated plainly: merchant = deployer and buyer = deployer
 * (one wallet plays both sides, as sanctioned for this devnet rehearsal).
 * The quote rate is the LIVE CoinGecko /simple/price SOL/NGN read at issue
 * time; the endpoint and the raw response are printed so the Day 5 log can
 * record the exact source response behind the rate.
 *
 * Env: BAND_BPS (default 10), WINDOW_SECONDS (default 3600),
 * TARGET_TOKEN_AMOUNT (default 10000), PREMIUM_BPS (default 250), plus the
 * keypair/RPC env of the keeper config.
 */
import fs from "node:fs";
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
  // One wallet, both sides of this rehearsal.
  const deployer = loadKeypair(cfg.keypairPath);
  const merchant = deployer;
  const buyer = deployer;
  const bandBps = Number(process.env.BAND_BPS ?? 10);
  const premiumBps = Number(process.env.PREMIUM_BPS ?? 250);
  const windowSeconds = Number(process.env.WINDOW_SECONDS ?? 3600);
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
  const vaultBefore = await connection.getTokenAccountBalance(solVaultKey);
  const deployerWsolAta = getAssociatedTokenAddressSync(NATIVE_MINT, deployer.publicKey);
  const merchantWsolAta = deployerWsolAta; // merchant is the deployer in this rehearsal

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
  const issueSig = await sendAndConfirmHttp(connection, issueTx, [deployer]);

  const issued = await program.account.quoteRecord.fetch(quoteKey);
  const tokenAmount = BigInt(issued.tokenAmount.toString());

  // Buyer (deployer) -> merchant (deployer) payment of exactly token_amount.
  // Same ATA on both sides in this rehearsal; the transfer lands and is the
  // payment register_payment records.
  const paymentInstruction = createTransferInstruction(deployerWsolAta, merchantWsolAta, buyer.publicKey, tokenAmount, [], TOKEN_PROGRAM_ID);
  paymentInstruction.keys.push({ pubkey: quoteKey, isSigner: false, isWritable: false });
  const payTx = new Transaction().add(paymentInstruction);
  const paymentSig = await sendAndConfirmHttp(connection, payTx, [buyer]);

  const paymentTxBytes = Array.from(anchor.utils.bytes.bs58.decode(paymentSig));
  const registerTx = await program.methods
    .registerPayment(buyer.publicKey, new BN(tokenAmount.toString()), paymentTxBytes)
    .accounts({ registrar: deployer.publicKey, pool: solPoolKey, quote: quoteKey })
    .transaction();
  const registerSig = await sendAndConfirmHttp(connection, registerTx, [deployer]);

  const after = await program.account.quoteRecord.fetch(quoteKey);

  console.log(
    JSON.stringify(
      {
        rehearsal: "merchant = buyer = deployer wallet (devnet rehearsal, one wallet both sides)",
        pool: solPoolKey.toBase58(),
        vault: solVaultKey.toBase58(),
        vaultBalanceBeforeRaw: vaultBefore.value.amount,
        poolOpenExposureBefore: solPool.openExposure.toString(),
        quote: quoteKey.toBase58(),
        quoteId,
        quoteRateNgn: simple.ngn,
        quoteRateScaled: quoteRateScaled.toString(),
        rateSource: { endpoint: simple.endpoint, raw: simple.raw },
        notionalNgn: notionalNgn.toString(),
        tokenAmount: tokenAmount.toString(),
        premiumBps,
        bandBps,
        floorRateNgn: simple.ngn * (1 - bandBps / 10_000),
        windowSeconds,
        windowStartIso: new Date((Number(after.windowEnd.toString()) - windowSeconds) * 1000).toISOString(),
        windowEndIso: new Date(Number(after.windowEnd.toString()) * 1000).toISOString(),
        stateAfterRegister: JSON.stringify(after.state),
        signatures: { issueQuote: issueSig, payment: paymentSig, registerPayment: registerSig },
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(`job_a_stage fatal: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  process.exit(1);
});
