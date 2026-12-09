/**
 * Caparra keeper: one wallet, one tight loop (KEEPER.md).
 *
 * Each pass:
 *  - Open quotes past window_end are expired (permissionless onchain).
 *  - Paid quotes past window_end are settled: the rate is read twice
 *    (CoinGecko /simple/price and the CoinGecko onchain token price), the
 *    divergence rule is applied (more than 1 percent apart: do not pay,
 *    mark the quote held in the snapshot record, retry next pass), and on
 *    agreement auto_payout is called with the midpoint rate and the hash
 *    of the combined snapshot.
 *  - A quote still diverging after window_end + grace is recorded as
 *    closed unpaid with the reason published, and the keeper stops
 *    retrying it. (No onchain instruction closes a Paid quote unpaid;
 *    the published snapshot record is the close-out, per KEEPER.md.)
 *  - Every action, and every deliberate non-action, is written to the
 *    snapshot store with its evidence. A quote is never settled on a
 *    missing rate.
 */
import fs from "node:fs";
import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { sendAndConfirmHttp } from "./solana_send.js";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { loadConfig, loadTokenRegistry, type TokenSource } from "./config.js";
import { CoinGeckoRates } from "./rates.js";
import { SnapshotStore, type SnapshotRecord } from "./snapshots.js";
import {
  divergencePct,
  evaluateSettlement,
  fromScaledRate,
  isDiverged,
  midpoint,
  snapshotHash,
  toScaledRate,
} from "./logic.js";

const { BN } = anchor;

function log(message: string): void {
  console.log(`[${new Date().toISOString()}] ${message}`);
}

function stateName(state: Record<string, unknown>): string {
  return Object.keys(state)[0] ?? "unknown";
}

interface HeldInfo {
  firstHeldAt: number;
  graceReported: boolean;
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  const registry = loadTokenRegistry();
  const secret = JSON.parse(fs.readFileSync(cfg.keypairPath, "utf8")) as number[];
  const keeperKeypair = Keypair.fromSecretKey(Uint8Array.from(secret));
  const connection = new Connection(cfg.rpcUrl, "confirmed");
  const wallet = new anchor.Wallet(keeperKeypair);
  const provider = new anchor.AnchorProvider(connection, wallet, {
    commitment: "confirmed",
  });
  const idl = JSON.parse(fs.readFileSync(cfg.idlPath, "utf8"));
  idl.address = cfg.programId.toBase58();
  // The account and method namespaces are built from the IDL at runtime;
  // a loose type keeps the compiler out of Anchor's dynamic surface.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const program: any = new anchor.Program(idl as anchor.Idl, provider);
  const snapshots = new SnapshotStore(cfg.snapshotsPath);
  const rates = new CoinGeckoRates(cfg.coingeckoApiKey);
  const held = new Map<string, HeldInfo>();

  log(
    `keeper up: wallet ${keeperKeypair.publicKey.toBase58()}, program ${cfg.programId.toBase58()}, ` +
      `poll ${cfg.pollMs}ms, coingecko ${cfg.coingeckoApiKey ? "pro (key from env)" : "public (keyless)"}, ` +
      `snapshots -> ${cfg.snapshotsPath}`,
  );

  let stopping = false;
  process.on("SIGINT", () => (stopping = true));
  process.on("SIGTERM", () => (stopping = true));

  let pass = 0;
  while (!stopping) {
    pass += 1;
    try {
      await runPass({ program, snapshots, rates, registry, cfg, keeperKeypair, held, pass });
    } catch (err) {
      // RPC down or account fetch failed: skip the pass, log it, try again
      // next pass (KEEPER.md failure behaviour).
      log(`pass ${pass} skipped: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (cfg.maxPasses > 0 && pass >= cfg.maxPasses) break;
    if (stopping) break;
    await new Promise((resolve) => setTimeout(resolve, cfg.pollMs));
  }
  log("keeper stopped");
}

interface PassContext {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  program: any;
  snapshots: SnapshotStore;
  rates: CoinGeckoRates;
  registry: Record<string, TokenSource>;
  cfg: ReturnType<typeof loadConfig>;
  keeperKeypair: Keypair;
  held: Map<string, HeldInfo>;
  pass: number;
}

async function runPass(ctx: PassContext): Promise<void> {
  const { program, snapshots, keeperKeypair, pass } = ctx;
  const now = Math.floor(Date.now() / 1000);

  const pools = await program.account.pool.all();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const poolByKey = new Map<string, { pubkey: PublicKey; account: any }>(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pools.map((p: any) => [p.publicKey.toBase58(), { pubkey: p.publicKey, account: p.account }]),
  );

  const quotes = await program.account.quoteRecord.all();
  for (const entry of quotes) {
    const quote = entry.account;
    const quoteKey = entry.publicKey.toBase58();
    const state = stateName(quote.state);
    const windowEnd = Number(quote.windowEnd.toString());
    if (windowEnd > now) continue;
    const poolEntry = poolByKey.get(quote.pool.toBase58());
    if (!poolEntry) continue;

    const base = {
      ts: new Date().toISOString(),
      pass,
      quote: quoteKey,
      quoteId: quote.quoteId.toString(),
      merchant: quote.merchant.toBase58(),
      pool: quote.pool.toBase58(),
      mint: quote.mint.toBase58(),
    };

    try {
      if (state === "open") {
        const expireTx = await program.methods
          .expireQuote()
          .accounts({
            caller: keeperKeypair.publicKey,
            pool: poolEntry.pubkey,
            quote: entry.publicKey,
          })
          .transaction();
        const tx = await sendAndConfirmHttp(program.provider.connection, expireTx, [
          keeperKeypair,
        ]);
        snapshots.append({ ...base, event: "expiry", tx, detail: "window closed with no payment registered" });
        log(`pass ${pass}: expired unpaid quote ${quote.quoteId.toString()} on pool ${quote.pool.toBase58()} tx ${tx}`);
        continue;
      }
      if (state !== "paid") continue;

      // Settlement is the recorded keeper's job, and only theirs.
      if (poolEntry.account.keeper.toBase58() !== keeperKeypair.publicKey.toBase58()) continue;

      const heldInfo = ctx.held.get(quoteKey);
      if (heldInfo && now > windowEnd + ctx.cfg.graceSeconds) {
        if (!heldInfo.graceReported) {
          heldInfo.graceReported = true;
          snapshots.append({
            ...base,
            event: "grace_expired_unpaid",
            detail:
              "sources still diverged after window_end + grace; quote closed unpaid in the published record, keeper stops retrying",
            firstHeldAt: new Date(heldInfo.firstHeldAt * 1000).toISOString(),
          });
          log(`pass ${pass}: quote ${quote.quoteId.toString()} grace expired while held; recorded closed unpaid`);
        }
        continue;
      }

      const source = ctx.registry[quote.mint.toBase58()];
      if (!source) {
        snapshots.append({
          ...base,
          event: "no_price_source",
          detail: "mint has no CoinGecko price source in the keeper registry; cannot settle",
        });
        log(`pass ${pass}: quote ${quote.quoteId.toString()} mint ${quote.mint.toBase58()} has no price source; skipped`);
        continue;
      }

      let simple;
      let onchain;
      try {
        simple = await ctx.rates.simplePriceNgn(source.coingeckoId);
        onchain = await ctx.rates.onchainPriceNgn(source.onchainAddress, simple.usdNgn);
      } catch (err) {
        // CoinGecko down or rate limited: never settle on a missing rate.
        snapshots.append({
          ...base,
          event: "rates_unavailable",
          detail: err instanceof Error ? err.message : String(err),
        });
        log(`pass ${pass}: quote ${quote.quoteId.toString()} rates unavailable: ${err instanceof Error ? err.message : String(err)}`);
        continue;
      }

      const divergence = divergencePct(simple.ngn, onchain.ngn);
      const evidence = {
        quote: quoteKey,
        quoteId: quote.quoteId.toString(),
        simplePrice: { endpoint: simple.endpoint, ngn: simple.ngn, raw: simple.raw },
        onchainPrice: {
          endpoint: onchain.endpoint,
          ngn: onchain.ngn,
          usd: onchain.usd,
          poolAddress: onchain.poolAddress,
          reserveUsd: onchain.reserveUsd,
        },
        divergencePct: divergence,
      };

      if (isDiverged(simple.ngn, onchain.ngn)) {
        if (!heldInfo) ctx.held.set(quoteKey, { firstHeldAt: now, graceReported: false });
        snapshots.append({
          ...base,
          event: "held_divergence",
          simplePriceNgn: simple.ngn,
          onchainPriceNgn: onchain.ngn,
          divergencePct: divergence,
          detail: "sources differ by more than 1 percent; not paying this pass, will retry",
          evidence,
        });
        log(
          `pass ${pass}: quote ${quote.quoteId.toString()} HELD, sources diverge ${divergence.toFixed(3)}% ` +
            `(simple ${simple.ngn.toFixed(2)}, onchain ${onchain.ngn.toFixed(2)})`,
        );
        continue;
      }

      const rateUsed = midpoint(simple.ngn, onchain.ngn);
      const settlementScaled = toScaledRate(rateUsed);
      const quoteRateScaled = BigInt(quote.quoteRateScaled.toString());
      const evaluation = evaluateSettlement(quoteRateScaled, Number(quote.bandBps), settlementScaled);
      const hash = snapshotHash({ ...evidence, rateUsedNgn: rateUsed });

      const merchantTokenAccount = getAssociatedTokenAddressSync(
        quote.mint,
        quote.merchant,
        false,
        TOKEN_PROGRAM_ID,
      );
      const payoutTx = await program.methods
        .autoPayout(new BN(settlementScaled.toString()), Array.from(hash.bytes))
        .accounts({
          keeper: keeperKeypair.publicKey,
          pool: poolEntry.pubkey,
          mint: quote.mint,
          quote: entry.publicKey,
          vault: poolEntry.account.vault,
          merchantTokenAccount,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .transaction();
      const tx = await sendAndConfirmHttp(program.provider.connection, payoutTx, [
        keeperKeypair,
      ]);

      ctx.held.delete(quoteKey);
      snapshots.append({
        ...base,
        event: "settlement",
        simplePriceNgn: simple.ngn,
        onchainPriceNgn: onchain.ngn,
        divergencePct: divergence,
        rateUsedNgn: rateUsed,
        quoteRateNgn: fromScaledRate(quoteRateScaled),
        floorRateNgn: fromScaledRate(evaluation.floorRateScaled),
        settlementRateScaled: settlementScaled.toString(),
        decision: evaluation.decision,
        snapshotHash: hash.hex,
        tx,
        evidence,
      });
      log(
        `pass ${pass}: settled quote ${quote.quoteId.toString()} (${evaluation.decision}) ` +
          `at ${rateUsed.toFixed(2)} NGN (quote ${fromScaledRate(quoteRateScaled).toFixed(2)}, floor ${fromScaledRate(evaluation.floorRateScaled).toFixed(2)}) tx ${tx}`,
      );
    } catch (err) {
      snapshots.append({
        ...base,
        event: "error",
        detail: err instanceof Error ? err.message : String(err),
      });
      log(`pass ${pass}: quote ${quote.quoteId.toString()} error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

main().catch((err) => {
  console.error(`keeper fatal: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  process.exit(1);
});
