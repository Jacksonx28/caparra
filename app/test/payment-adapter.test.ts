import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AddressLookupTableAccount,
  Keypair,
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
  type VersionedTransactionResponse,
} from "@solana/web3.js";
import {
  createTransferCheckedInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import bs58 from "bs58";
import {
  paymentProofFromTransaction,
  verifyTransactionPayment,
} from "../src/lib/server/payment-verification.ts";

const fixtureKey = (value: number) => Keypair.fromSeed(new Uint8Array(32).fill(value));

/** Compile and wire-round-trip actual SDK messages, including real ALT indices. */
function transactionFixture(version: "legacy" | 0, checked = true, amount = BigInt(1_000_000)) {
  const buyer = fixtureKey(1);
  const merchant = fixtureKey(2).publicKey;
  const mint = fixtureKey(3).publicKey;
  const quote = PublicKey.findProgramAddressSync(
    [Buffer.from("quote"), merchant.toBuffer(), Buffer.alloc(8, 4)],
    fixtureKey(5).publicKey,
  )[0];
  const source = getAssociatedTokenAddressSync(mint, buyer.publicKey);
  const destination = getAssociatedTokenAddressSync(mint, merchant);
  const instruction = checked
    ? createTransferCheckedInstruction(source, mint, destination, buyer.publicKey, amount, 9)
    : createTransferInstruction(source, destination, buyer.publicKey, amount);
  instruction.keys.push({ pubkey: quote, isSigner: false, isWritable: false });
  const lookup = new AddressLookupTableAccount({
    key: fixtureKey(6).publicKey,
    state: {
      deactivationSlot: BigInt("18446744073709551615"),
      lastExtendedSlot: 1,
      lastExtendedSlotStartIndex: 0,
      authority: merchant,
      addresses: [source, destination, mint, quote],
    },
  });
  const builder = new TransactionMessage({
    payerKey: buyer.publicKey,
    recentBlockhash: fixtureKey(7).publicKey.toBase58(),
    instructions: [instruction],
  });
  const message = version === 0 ? builder.compileToV0Message([lookup]) : builder.compileToLegacyMessage();
  const loadedAddresses = message.version === 0
    ? message.resolveAddressTableLookups([lookup])
    : { writable: [], readonly: [] };
  const signed = new VersionedTransaction(message);
  signed.sign([buyer]);
  const decoded = VersionedTransaction.deserialize(signed.serialize());
  const keys = decoded.message.getAccountKeys({ accountKeysFromLookups: loadedAddresses });
  const addresses = Array.from({ length: keys.length }, (_, index) => keys.get(index)!.toBase58());
  const indexOf = (key: PublicKey) => {
    const index = addresses.indexOf(key.toBase58());
    assert.ok(index >= 0, "fixture account must be in the compiled message");
    return index;
  };
  const balance = (key: PublicKey, owner: PublicKey, value: bigint) => ({
    accountIndex: indexOf(key),
    mint: mint.toBase58(),
    owner: owner.toBase58(),
    programId: TOKEN_PROGRAM_ID.toBase58(),
    uiTokenAmount: { amount: value.toString(), decimals: 9, uiAmount: null },
  });
  const signature = bs58.encode(decoded.signatures[0]);
  const now = Math.floor(Date.now() / 1000);
  const tx: VersionedTransactionResponse = {
    slot: 123,
    version,
    blockTime: now - 2,
    transaction: { message: decoded.message, signatures: [signature] },
    meta: {
      err: null,
      fee: 5000,
      preBalances: Array(keys.length).fill(1_000_000),
      postBalances: Array(keys.length).fill(1_000_000),
      loadedAddresses,
      innerInstructions: [],
      preTokenBalances: [balance(source, buyer.publicKey, amount * BigInt(2)), balance(destination, merchant, BigInt(10))],
      postTokenBalances: [balance(source, buyer.publicKey, amount), balance(destination, merchant, amount + BigInt(10))],
    },
  };
  return {
    tx,
    expected: { signature, quote, merchant, mint, amount, windowEnd: now + 300 },
    buyer: buyer.publicKey,
    source,
    destination,
    instruction,
    indexOf,
  };
}

for (const version of ["legacy", 0] as const) {
  for (const checked of [false, true]) {
    test(`normalizes and verifies compiled ${version} ${checked ? "TransferChecked" : "Transfer"}`, () => {
      const { tx, expected, buyer, instruction } = transactionFixture(version, checked);
      const proof = paymentProofFromTransaction(tx);
      assert.equal(proof.signature, expected.signature);
      assert.equal(proof.instructions[0].programId, TOKEN_PROGRAM_ID.toBase58());
      assert.deepEqual(Array.from(proof.instructions[0].data), Array.from(instruction.data));
      assert.deepEqual(verifyTransactionPayment(tx, expected), { buyer: buyer.toBase58(), amount: expected.amount });
    });
  }
}

test("v0 ALT resolves writable token accounts and the readonly quote reference at their real indices", () => {
  const { tx, expected, buyer, source, destination, indexOf } = transactionFixture(0);
  const proof = paymentProofFromTransaction(tx);
  const staticCount = tx.transaction.message.staticAccountKeys.length;
  for (const key of [source, destination, expected.mint, expected.quote]) {
    assert.ok(indexOf(key) >= staticCount, "fixture must exercise an address loaded from the ALT");
  }
  assert.deepEqual(proof.keys[indexOf(buyer)], { address: buyer.toBase58(), signer: true, writable: true });
  assert.deepEqual(proof.keys[indexOf(destination)], { address: destination.toBase58(), signer: false, writable: true });
  assert.deepEqual(proof.keys[indexOf(expected.quote)], { address: expected.quote.toBase58(), signer: false, writable: false });
  assert.equal(proof.postTokenBalances.find((entry) => entry.accountIndex === indexOf(destination))?.owner, expected.merchant.toBase58());
});

test("v0 rejects a substituted ALT recipient despite otherwise matching token balance metadata", () => {
  const { tx, expected, destination } = transactionFixture(0);
  tx.meta!.loadedAddresses!.writable = tx.meta!.loadedAddresses!.writable.map((key) =>
    key.equals(destination) ? fixtureKey(8).publicKey : key);
  assert.throws(() => verifyTransactionPayment(tx, expected), /recipient/);
});

test("v0 rejects a substituted ALT quote reference", () => {
  const { tx, expected } = transactionFixture(0);
  tx.meta!.loadedAddresses!.readonly = tx.meta!.loadedAddresses!.readonly.map((key) =>
    key.equals(expected.quote) ? fixtureKey(8).publicKey : key);
  assert.throws(() => verifyTransactionPayment(tx, expected), /bound to this quote/);
});

test("uses the RPC transaction's first signature, never an arbitrary later signature", () => {
  const { tx, expected } = transactionFixture("legacy");
  tx.transaction.signatures = [bs58.encode(new Uint8Array(64).fill(8)), expected.signature];
  assert.throws(() => verifyTransactionPayment(tx, expected), /signature does not match/);
});

test("v0 rejects incorrect recipient ownership and mint at a loaded account index", () => {
  for (const field of ["owner", "mint"] as const) {
    const { tx, expected, destination, indexOf } = transactionFixture(0);
    const recipient = tx.meta!.postTokenBalances!.find((entry) => entry.accountIndex === indexOf(destination))!;
    recipient[field] = fixtureKey(8).publicKey.toBase58();
    assert.throws(() => verifyTransactionPayment(tx, expected), /ownership|token does not match/);
  }
});

test("decodes base58 inner instructions and rejects a second CPI token transfer", () => {
  const { tx, expected, instruction } = transactionFixture(0);
  const direct = tx.transaction.message.compiledInstructions[0];
  tx.meta!.innerInstructions = [{
    index: 0,
    instructions: [{ programIdIndex: direct.programIdIndex, accounts: [...direct.accountKeyIndexes], data: bs58.encode(direct.data) }],
  }];
  const proof = paymentProofFromTransaction(tx);
  assert.deepEqual(Array.from(proof.innerInstructions[0].data), Array.from(instruction.data));
  assert.equal(proof.innerInstructions[0].programId, TOKEN_PROGRAM_ID.toBase58());
  assert.throws(() => verifyTransactionPayment(tx, expected), /Compound token transfers/);
});

test("does not treat failed or missing RPC metadata as confirmed payment evidence", () => {
  for (const missing of [false, true]) {
    const { tx, expected } = transactionFixture("legacy");
    if (missing) tx.meta = null;
    else tx.meta!.err = { InstructionError: [0, "InvalidAccountData"] };
    assert.throws(() => verifyTransactionPayment(tx, expected), /payment transaction failed/);
  }
});

test("fails closed when v0 lookup addresses are missing", () => {
  const { tx, expected } = transactionFixture(0);
  delete tx.meta!.loadedAddresses;
  assert.throws(() => verifyTransactionPayment(tx, expected), /address table lookups|account keys/i);
});

test("wire compilation and RPC normalization preserve u64 amounts above Number.MAX_SAFE_INTEGER", () => {
  const amount = BigInt("9007199254740993");
  const { tx, expected } = transactionFixture(0, true, amount);
  assert.equal(verifyTransactionPayment(tx, expected).amount, amount);
});
