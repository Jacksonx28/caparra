/**
 * Day 3 live-proof staging (devnet). This script performs the MANUAL steps
 * that happen before a quote's window closes: seed the USDC pool, create
 * and seed the wSOL (SOL) pool, issue a fresh short-window quote, pay it,
 * and register the payment. It deliberately does NOT settle anything:
 * after it exits, the keeper process is the only actor that can settle
 * the quote, which is the unattended proof Day 3 exists to make.
 *
 * All transactions are sent with sendAndConfirmHttp (HTTPS polling), the
 * same sender the keeper uses; see src/solana_send.ts for why.
 *
 * Keypairs come from file paths in the environment and are never printed:
 *   KEEPER_KEYPAIR_PATH    deployer / keeper / buyer wallet
 *   MERCHANT_KEYPAIR_PATH  rehearsal merchant (default: the Day 2 test
 *                          buyer keypair in ~/workspace/caparra-build)
 *   USDC_SEED_TX           if the USDC vault is already seeded, the
 *                          signature of the seed transfer to record
 * Prints a JSON summary of addresses and transaction signatures.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as anchor from "@coral-xyz/anchor";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  Transaction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  createSyncNativeInstruction,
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

const USDC_MINT = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const USDC_SEED = 10_000_000n; // 10 USDC into the pool vault; 10 USDC stays in the wallet
const WSOL_WRAP_LAMPORTS = 3_000_000; // 0.003 SOL wrapped by the deployer
const WSOL_VAULT_SEED = 1_000_000n; // raw wSOL units seeded into the SOL pool vault
const WSOL_MERCHANT_FUND = 10_000n; // raw wSOL units so the merchant can pay the premium
const MERCHANT_SOL_TOPUP = 50_000_000; // lamports, if the merchant is low
const TARGET_TOKEN_AMOUNT = 10_000; // raw wSOL units the buyer will pay
const BAND_BPS = 10; // tightest band: a normal small SOL move breaches it
const PREMIUM_BPS = 250; // measured SOL default (SWITCHING_VALUE.md)
const WINDOW_SECONDS = 240;

function loadKeypair(filePath: string): Keypair {
  const secret = JSON.parse(fs.readFileSync(filePath, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(secret));
}

function pda(seeds: (Buffer | Uint8Array)[], programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, programId)[0];
}

async function tokenBalance(connection: Connection, account: PublicKey): Promise<bigint> {
  const res = await connection.getTokenAccountBalance(account, "confirmed");
  return BigInt(res.value.amount);
}

async function ensureAta(
  connection: Connection,
  payer: Keypair,
  mint: PublicKey,
  owner: PublicKey,
): Promise<PublicKey> {
  const ata = getAssociatedTokenAddressSync(mint, owner, false, TOKEN_PROGRAM_ID);
  const info = await connection.getAccountInfo(ata, "confirmed");
  if (!info) {
    const tx = new Transaction().add(
      createAssociatedTokenAccountInstruction(payer.publicKey, ata, owner, mint, TOKEN_PROGRAM_ID),
    );
    await sendAndConfirmHttp(connection, tx, [payer]);
  }
  return ata;
}

async function splTransfer(
  connection: Connection,
  authority: Keypair,
  source: PublicKey,
  destination: PublicKey,
  amount: bigint,
  quoteReference?: PublicKey,
): Promise<string> {
  const ix = createTransferInstruction(source, destination, authority.publicKey, amount, [], TOKEN_PROGRAM_ID);
  if (quoteReference) ix.keys.push({ pubkey: quoteReference, isSigner: false, isWritable: false });
  const tx = new Transaction().add(ix);
  return sendAndConfirmHttp(connection, tx, [authority]);
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  const deployer = loadKeypair(cfg.keypairPath);
  const merchantPath =
    process.env.MERCHANT_KEYPAIR_PATH ??
    path.join(os.homedir(), "workspace", "caparra-build", "test_buyer_keypair.json");
  const merchant = loadKeypair(merchantPath);

  const connection = new Connection(cfg.rpcUrl, "confirmed");
  const wallet = new anchor.Wallet(deployer);
  const provider = new anchor.AnchorProvider(connection, wallet, { commitment: "confirmed" });
  const idl = JSON.parse(fs.readFileSync(cfg.idlPath, "utf8"));
  idl.address = cfg.programId.toBase58();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const program: any = new anchor.Program(idl as anchor.Idl, provider);
  const programId = cfg.programId;

  const out: Record<string, unknown> = {
    deployer: deployer.publicKey.toBase58(),
    merchant: merchant.publicKey.toBase58(),
    program: programId.toBase58(),
  };
  const sigs: Record<string, string> = {};
  out.signatures = sigs;

  // ---- 1. Seed the USDC pool vault with 10 of the wallet's 20 USDC -------
  const usdcPoolKey = pda([Buffer.from("pool"), USDC_MINT.toBuffer()], programId);
  const usdcPool = await program.account.pool.fetch(usdcPoolKey);
  const usdcVault = usdcPool.vault as PublicKey;
  const deployerUsdcAta = getAssociatedTokenAddressSync(USDC_MINT, deployer.publicKey);
  const vaultBefore = await tokenBalance(connection, usdcVault);
  if (vaultBefore >= USDC_SEED) {
    sigs.seedUsdcVault = process.env.USDC_SEED_TX ?? "skipped: vault already seeded";
    out.usdcSeedNote = `vault already held ${vaultBefore.toString()} raw USDC; seed transfer recorded from USDC_SEED_TX`;
  } else {
    sigs.seedUsdcVault = await splTransfer(connection, deployer, deployerUsdcAta, usdcVault, USDC_SEED);
  }
  out.usdcPool = usdcPoolKey.toBase58();
  out.usdcVault = usdcVault.toBase58();
  out.usdcSeeded = USDC_SEED.toString();

  // ---- 2. wSOL pool: initialize if missing --------------------------------
  const solPoolKey = pda([Buffer.from("pool"), NATIVE_MINT.toBuffer()], programId);
  const solVaultKey = pda([Buffer.from("vault"), solPoolKey.toBuffer()], programId);
  let solPool = await program.account.pool.fetchNullable(solPoolKey);
  if (!solPool) {
    const initTx = await program.methods
      .initializePool()
      .accounts({
        authority: deployer.publicKey,
        keeper: deployer.publicKey,
        mint: NATIVE_MINT,
        pool: solPoolKey,
        vault: solVaultKey,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        rent: SYSVAR_RENT_PUBKEY,
      })
      .transaction();
    sigs.initializeSolPool = await sendAndConfirmHttp(connection, initTx, [deployer]);
    solPool = await program.account.pool.fetch(solPoolKey);
  }
  out.solPool = solPoolKey.toBase58();
  out.solVault = solVaultKey.toBase58();

  // ---- 3. Wrap SOL and fund the wSOL accounts ------------------------------
  const deployerWsolAta = await ensureAta(connection, deployer, NATIVE_MINT, deployer.publicKey);
  const wrapTx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: deployer.publicKey,
      toPubkey: deployerWsolAta,
      lamports: WSOL_WRAP_LAMPORTS,
    }),
    createSyncNativeInstruction(deployerWsolAta),
  );
  sigs.wrapSol = await sendAndConfirmHttp(connection, wrapTx, [deployer]);

  const merchantWsolAta = await ensureAta(connection, deployer, NATIVE_MINT, merchant.publicKey);
  sigs.seedSolVault = await splTransfer(connection, deployer, deployerWsolAta, solVaultKey, WSOL_VAULT_SEED);
  sigs.fundMerchantWsol = await splTransfer(
    connection,
    deployer,
    deployerWsolAta,
    merchantWsolAta,
    WSOL_MERCHANT_FUND,
  );

  // Merchant pays quote rent and fees; top up if low.
  const merchantBalance = await connection.getBalance(merchant.publicKey);
  if (merchantBalance < MERCHANT_SOL_TOPUP) {
    const topupTx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: deployer.publicKey,
        toPubkey: merchant.publicKey,
        lamports: MERCHANT_SOL_TOPUP,
      }),
    );
    sigs.merchantSolTopup = await sendAndConfirmHttp(connection, topupTx, [deployer]);
  }

  // ---- 4. Issue the fresh short-window quote at the live CoinGecko rate ----
  const rates = new CoinGeckoRates(cfg.coingeckoApiKey);
  const simple = await rates.simplePriceNgn("solana");
  const quoteRateScaled = toScaledRate(simple.ngn);
  const notionalNgn = (BigInt(TARGET_TOKEN_AMOUNT) * quoteRateScaled + 999_999_999n) / 1_000_000_000n;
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
      BAND_BPS,
      PREMIUM_BPS,
      new BN(WINDOW_SECONDS),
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
  sigs.issueQuote = await sendAndConfirmHttp(connection, issueTx, [deployer, merchant]);

  const issued = await program.account.quoteRecord.fetch(quoteKey);
  const tokenAmount = BigInt(issued.tokenAmount.toString());
  out.quote = quoteKey.toBase58();
  out.quoteId = quoteId;
  out.quoteRateNgn = simple.ngn;
  out.quoteRateScaled = quoteRateScaled.toString();
  out.notionalNgn = notionalNgn.toString();
  out.tokenAmount = tokenAmount.toString();
  out.bandBps = BAND_BPS;
  out.premiumBps = PREMIUM_BPS;
  out.windowSeconds = WINDOW_SECONDS;
  out.windowEnd = Number(issued.windowEnd.toString());
  out.windowEndIso = new Date(Number(issued.windowEnd.toString()) * 1000).toISOString();

  // ---- 5. Buyer pays the merchant the exact token_amount -------------------
  sigs.payment = await splTransfer(connection, deployer, deployerWsolAta, merchantWsolAta, tokenAmount, quoteKey);

  // ---- 6. Register the payment (the last manual step) -----------------------
  const paymentTxBytes = Array.from(anchor.utils.bytes.bs58.decode(sigs.payment));
  if (paymentTxBytes.length !== 64) {
    throw new Error(`payment signature decoded to ${paymentTxBytes.length} bytes, expected 64`);
  }
  const registerTx = await program.methods
    .registerPayment(deployer.publicKey, new BN(tokenAmount.toString()), paymentTxBytes)
    .accounts({ registrar: deployer.publicKey, pool: solPoolKey, quote: quoteKey })
    .transaction();
  sigs.registerPayment = await sendAndConfirmHttp(connection, registerTx, [deployer]);

  const registered = await program.account.quoteRecord.fetch(quoteKey);
  out.stateAfterRegistration = Object.keys(registered.state)[0];

  console.log(JSON.stringify(out, null, 2));
}

main().catch((err) => {
  console.error(`proof_setup fatal: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  process.exit(1);
});
