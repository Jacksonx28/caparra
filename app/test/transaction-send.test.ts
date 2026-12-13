import { test } from "node:test";
import assert from "node:assert/strict";
import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, SystemProgram, Transaction } from "@solana/web3.js";
import { sendAndConfirmHttp } from "../src/lib/server/transaction-send.ts";

function fixture(statuses: (null | { err: unknown; confirmationStatus: string })[]) {
  const signer = Keypair.generate();
  const bytes: Buffer[] = [];
  let blockhashCalls = 0;
  const conn = {
    async getLatestBlockhash() { blockhashCalls++; return { blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 100 }; },
    async sendRawTransaction(raw: Buffer) { bytes.push(Buffer.from(raw)); return "ignored-rpc-return"; },
    async getSignatureStatuses(_s: string[], options: { searchTransactionHistory: boolean }) {
      assert.equal(options.searchTransactionHistory, true);
      return { value: [statuses.shift() ?? null] };
    },
    async getBlockHeight() { return 1; },
  };
  const tx = new Transaction().add(SystemProgram.transfer({
    fromPubkey: signer.publicKey, toPubkey: Keypair.generate().publicKey, lamports: 1,
  }));
  return { signer, conn, tx, bytes, blockhashCalls: () => blockhashCalls };
}

test("transaction retries use identical bytes and the local signature", async () => {
  const f = fixture([null, { err: null, confirmationStatus: "confirmed" }]);
  const signature = await sendAndConfirmHttp(f.conn as unknown as Connection, f.tx, [f.signer], { pollMs: 0, timeoutMs: 1000 });
  assert.equal(f.bytes.length, 2);
  assert.deepEqual(f.bytes[0], f.bytes[1]);
  assert.equal(f.blockhashCalls(), 1);
  assert.equal(signature, anchor.utils.bytes.bs58.encode(f.tx.signature!));
});

test("lost submission response reconciles the signature already sent", async () => {
  const f = fixture([{ err: null, confirmationStatus: "finalized" }]);
  f.conn.sendRawTransaction = async () => { throw new Error("connection reset after submission"); };
  assert.ok(await sendAndConfirmHttp(f.conn as unknown as Connection, f.tx, [f.signer], { pollMs: 0, timeoutMs: 1000 }));
  assert.equal(f.blockhashCalls(), 1);
});

test("expired transaction checks history and is never re-signed", async () => {
  const f = fixture([null, null]);
  f.conn.getBlockHeight = async () => 101;
  await assert.rejects(sendAndConfirmHttp(f.conn as unknown as Connection, f.tx, [f.signer], { pollMs: 0, timeoutMs: 1000 }), /expired.*reconcile/);
  assert.equal(f.blockhashCalls(), 1);
  assert.equal(f.bytes.length, 1);
});

test("historical confirmation wins over apparent blockhash expiry", async () => {
  const f = fixture([null, { err: null, confirmationStatus: "confirmed" }]);
  f.conn.getBlockHeight = async () => 101;
  assert.ok(await sendAndConfirmHttp(f.conn as unknown as Connection, f.tx, [f.signer], { pollMs: 0, timeoutMs: 1000 }));
  assert.equal(f.blockhashCalls(), 1);
});

test("onchain errors fail immediately", async () => {
  const f = fixture([{ err: { InstructionError: [0, "InvalidArgument"] }, confirmationStatus: "confirmed" }]);
  await assert.rejects(sendAndConfirmHttp(f.conn as unknown as Connection, f.tx, [f.signer], { pollMs: 0, timeoutMs: 1000 }), /failed onchain/);
  assert.equal(f.bytes.length, 1);
});

test("hung RPC requests obey the total confirmation deadline", async () => {
  const f = fixture([]);
  f.conn.getSignatureStatuses = async () => new Promise(() => {});
  await assert.rejects(sendAndConfirmHttp(f.conn as unknown as Connection, f.tx, [f.signer], { timeoutMs: 30, pollMs: 0 }), /not confirmed.*reconcile/);
});
