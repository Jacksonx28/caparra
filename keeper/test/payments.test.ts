import { test } from "node:test";
import assert from "node:assert/strict";
import * as anchor from "@coral-xyz/anchor";
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { createTransferInstruction, getAssociatedTokenAddressSync, NATIVE_MINT } from "@solana/spl-token";
import { registerObservedPayment } from "../src/payments.js";

function fixture(merchantKey?: PublicKey) {
  const keeper = Keypair.generate();
  const merchant = merchantKey ?? keeper.publicKey;
  const buyer = Keypair.generate();
  const quoteKey = Keypair.generate().publicKey;
  const poolKey = Keypair.generate().publicKey;
  const source = getAssociatedTokenAddressSync(NATIVE_MINT, buyer.publicKey);
  const destination = getAssociatedTokenAddressSync(NATIVE_MINT, merchant);
  const transfer = createTransferInstruction(source, destination, buyer.publicKey, 1000n);
  transfer.keys.push({ pubkey: quoteKey, isSigner: false, isWritable: false });
  const tx = new Transaction({ feePayer: buyer.publicKey, recentBlockhash: Keypair.generate().publicKey.toBase58() }).add(transfer);
  const message = tx.compileMessage();
  const keys = message.getAccountKeys();
  const indexOf = (key: typeof quoteKey) => Array.from({ length: keys.length }, (_, i) => keys.get(i)!.toBase58()).indexOf(key.toBase58());
  const balance = (key: typeof quoteKey, owner: typeof quoteKey, amount: string) => ({
    accountIndex: indexOf(key), owner: owner.toBase58(), mint: NATIVE_MINT.toBase58(), uiTokenAmount: { amount, decimals: 9, uiAmount: null },
  });
  const now = Math.floor(Date.now() / 1000);
  const signature = anchor.utils.bytes.bs58.encode(new Uint8Array(64).fill(1));
  const response = {
    blockTime: now - 1,
    transaction: { signatures: [signature], message },
    meta: { err: null, innerInstructions: [],
      preTokenBalances: [balance(source, buyer.publicKey, "2000"), balance(destination, merchant, "0")],
      postTokenBalances: [balance(source, buyer.publicKey, "1000"), balance(destination, merchant, "1000")] },
  };
  let sent = 0;
  let lookups = 0;
  const program = {
    provider: { connection: {
      getSignaturesForAddress: async () => { lookups++; return [{ signature, err: null }]; },
      getTransaction: async () => response,
    } },
    methods: { registerPayment: (observedBuyer: typeof quoteKey, amount: anchor.BN) => {
      assert.equal(observedBuyer.toBase58(), buyer.publicKey.toBase58());
      assert.equal(amount.toString(), "1000");
      return { accounts: (accounts: { registrar: typeof quoteKey; pool: typeof quoteKey }) => {
        assert.ok(accounts.registrar.equals(keeper.publicKey));
        assert.ok(accounts.pool.equals(poolKey));
        return { transaction: async () => new Transaction() };
      } };
    } },
  };
  const args = { program, quoteKey, quote: { merchant, mint: NATIVE_MINT, tokenAmount: 1000, windowEnd: now + 60 },
    poolKey, keeper, demoMerchant: undefined as PublicKey | undefined, now,
    sendTransaction: async () => { sent++; return "registered"; } };
  return { args, response, sent: () => sent, lookups: () => lookups };
}

test("keeper discovers and registers a confirmed reference-bound buyer payment", async () => {
  const f = fixture();
  const result = await registerObservedPayment(f.args);
  assert.equal(result?.registrationSignature, "registered");
  assert.equal(f.sent(), 1);
});

test("keeper does not attest arbitrary legacy merchants", async () => {
  const f = fixture();
  f.args.quote.merchant = Keypair.generate().publicKey;
  assert.equal(await registerObservedPayment(f.args), null);
  assert.equal(f.lookups(), 0);
  assert.equal(f.sent(), 0);
});

test("explicitly approved service merchant can retain its legacy payment links", async () => {
  const merchant = Keypair.generate().publicKey;
  const f = fixture(merchant);
  f.args.demoMerchant = merchant;
  assert.equal((await registerObservedPayment(f.args))?.registrationSignature, "registered");
  assert.equal(f.sent(), 1);
});

test("configuring one service merchant does not authorise other merchants", async () => {
  const f = fixture(Keypair.generate().publicKey);
  f.args.demoMerchant = Keypair.generate().publicKey;
  assert.equal(await registerObservedPayment(f.args), null);
  assert.equal(f.lookups(), 0);
  assert.equal(f.sent(), 0);
});

test("reference for another quote and absent credit are not registered", async () => {
  const wrongQuote = fixture();
  wrongQuote.args.quoteKey = Keypair.generate().publicKey;
  assert.equal(await registerObservedPayment(wrongQuote.args), null);
  const missingCredit = fixture();
  missingCredit.response.meta.postTokenBalances[1].uiTokenAmount.amount = "0";
  assert.equal(await registerObservedPayment(missingCredit.args), null);
  assert.equal(wrongQuote.sent() + missingCredit.sent(), 0);
});

test("expired quote is not scanned or registered", async () => {
  const f = fixture();
  f.args.quote.windowEnd = f.args.now;
  assert.equal(await registerObservedPayment(f.args), null);
  assert.equal(f.lookups(), 0);
});
