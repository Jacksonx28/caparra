// Reads every Pool and QuoteRecord on devnet through the Anchor IDL and
// returns plain JSON for the API routes.

import * as anchor from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { getConnection, getProgram } from "./program";
import { tokenMeta } from "../constants";
import type { ChainJson, PoolJson, QuoteJson, QuoteStateName } from "../types";

// The Day 2 USDC dust quote was written with whole-unit amounts (notional
// 10,000 NGN for a token_amount of 7), unlike every other quote, which uses
// the program unit system (x 1e6). Its record displays at scale 1 so the
// receipt reads the way the rehearsal log recorded it.
const QUOTE_SCALE_OVERRIDES: Record<string, number> = {
  CAQmLeS5FgtEziMh4KekSjV3ViJgepWrrocYRNJczAtG: 1,
};

function bytesToHex(bytes: number[] | Uint8Array): string {
  return Buffer.from(bytes as Uint8Array).toString("hex");
}

function stateName(state: Record<string, unknown>): QuoteStateName {
  const key = Object.keys(state)[0] ?? "open";
  return key.toLowerCase() as QuoteStateName;
}

export async function fetchChain(): Promise<ChainJson> {
  const program = getProgram();
  const conn = getConnection();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const accounts = program.account as any;
  const [poolAll, quoteAll] = await Promise.all([
    accounts.pool.all(),
    accounts.quoteRecord.all(),
  ]);

  const pools: PoolJson[] = await Promise.all(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    poolAll.map(async (p: any) => {
      const vault = p.account.vault as PublicKey;
      let vaultBalance = 0;
      try {
        const bal = await conn.getTokenAccountBalance(vault);
        vaultBalance = Number(bal.value.amount);
      } catch {
        vaultBalance = 0;
      }
      return {
        pubkey: p.publicKey.toBase58(),
        authority: (p.account.authority as PublicKey).toBase58(),
        keeper: (p.account.keeper as PublicKey).toBase58(),
        mint: (p.account.mint as PublicKey).toBase58(),
        vault: vault.toBase58(),
        vaultBalance,
        openExposure: Number(p.account.openExposure),
        totalQuotes: Number(p.account.totalQuotes),
        totalPaidOut: Number(p.account.totalPaidOut),
      } satisfies PoolJson;
    }),
  );

  const quotes: QuoteJson[] = quoteAll.map(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (q: any): QuoteJson => {
      const a = q.account;
      const paymentTxBytes = a.paymentTx as number[];
      const registered = Boolean(a.paymentRegistered);
      return {
        pubkey: q.publicKey.toBase58(),
        merchant: (a.merchant as PublicKey).toBase58(),
        buyer: (a.buyer as PublicKey).toBase58(),
        mint: (a.mint as PublicKey).toBase58(),
        pool: (a.pool as PublicKey).toBase58(),
        quoteId: (a.quoteId as anchor.BN).toString(),
        notionalNgn: Number(a.notionalNgn),
        tokenAmount: Number(a.tokenAmount),
        quoteRateScaled: Number(a.quoteRateScaled),
        bandBps: Number(a.bandBps),
        premiumBps: Number(a.premiumBps),
        premiumAmount: Number(a.premiumAmount),
        windowEnd: Number(a.windowEnd),
        paymentRegistered: registered,
        paymentTx: registered ? bs58.encode(Uint8Array.from(paymentTxBytes)) : null,
        quoteSnapshotHash: bytesToHex(a.quoteSnapshotHash as number[]),
        settlementRateScaled: Number(a.settlementRateScaled),
        settlementSnapshotHash: bytesToHex(a.settlementSnapshotHash as number[]),
        state: stateName(a.state as Record<string, unknown>),
        displayScale:
          QUOTE_SCALE_OVERRIDES[q.publicKey.toBase58()] ??
          tokenMeta((a.mint as PublicKey).toBase58()).displayScale,
      };
    },
  );

  // newest first by issue time (quoteId is the issue timestamp), so a fresh
  // short-window quote leads the receipts instead of sinking below older
  // long-window ones
  quotes.sort((a, b) => Number(b.quoteId) - Number(a.quoteId) || b.windowEnd - a.windowEnd);
  return { pools, quotes, fetchedAt: Math.floor(Date.now() / 1000) };
}

/**
 * One quote by PDA, with the read time. Retries a failed chain read before
 * giving up, and keeps "the chain could not be read" distinct from "no such
 * quote" so pages never answer a transient RPC failure with a 404.
 */
export async function fetchQuote(
  pda: string,
): Promise<{ quote: ChainJson["quotes"][number]; now: number } | "missing" | "unavailable"> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const chain = await fetchChain();
      const quote = chain.quotes.find((q) => q.pubkey === pda);
      return quote ? { quote, now: chain.fetchedAt } : "missing";
    } catch {
      if (attempt < 2) await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
  }
  return "unavailable";
}
