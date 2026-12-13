import { test } from "node:test";
import assert from "node:assert/strict";
import { validatePaymentProof, TOKEN_PROGRAM, type PaymentProof, type ExpectedPayment } from "../../shared/payment-proof.ts";

function fixture(checked = false, amount = BigInt(1000)): { proof: PaymentProof; expected: ExpectedPayment } {
  const data = new Uint8Array(checked ? 10 : 9);
  data[0] = checked ? 12 : 3;
  new DataView(data.buffer).setBigUint64(1, amount, true);
  if (checked) data[9] = 9;
  const balance = (accountIndex: number, owner: string, value: bigint) => ({
    accountIndex, mint: "mint", owner, uiTokenAmount: { amount: value.toString(), decimals: 9 },
  });
  return {
    proof: {
      signature: "signature", blockTime: 100, error: null,
      keys: [
        { address: "buyer", signer: true, writable: true },
        { address: "buyer-ata", signer: false, writable: true },
        { address: "merchant-ata", signer: false, writable: true },
        { address: "quote", signer: false, writable: false },
        { address: "mint", signer: false, writable: false },
      ],
      instructions: [{ programId: TOKEN_PROGRAM, accounts: checked ? [1, 4, 2, 0, 3] : [1, 2, 0, 3], data }],
      innerInstructions: [],
      preTokenBalances: [balance(1, "buyer", amount * BigInt(2)), balance(2, "merchant", BigInt(0))],
      postTokenBalances: [balance(1, "buyer", amount), balance(2, "merchant", amount)],
    },
    expected: { signature: "signature", quote: "quote", merchant: "merchant", mint: "mint", merchantTokenAccount: "merchant-ata", amount, windowEnd: 200, now: 110 },
  };
}

test("accepts the exact referenced SPL transfer and TransferChecked", () => {
  for (const checked of [false, true]) {
    const { proof, expected } = fixture(checked);
    assert.deepEqual(validatePaymentProof(proof, expected), { buyer: "buyer", amount: BigInt(1000) });
  }
});

test("retains exact u64 amounts above JavaScript's safe integer range", () => {
  const amount = BigInt("9007199254740993");
  const { proof, expected } = fixture(true, amount);
  assert.equal(validatePaymentProof(proof, expected).amount, amount);
});

const invalid: [string, (proof: PaymentProof, expected: ExpectedPayment) => void][] = [
  ["missing payment signature", (p) => { p.signature = "other"; }],
  ["failed onchain transaction", (p) => { p.error = { InstructionError: [0, "invalid"] }; }],
  ["missing confirmation metadata", (p) => { p.error = undefined; }],
  ["missing block timestamp", (p) => { p.blockTime = null; }],
  ["zero timestamp", (p) => { p.blockTime = 0; }],
  ["payment at window boundary", (p) => { p.blockTime = 200; }],
  ["registration at window boundary", (_, e) => { e.now = 200; }],
  ["future timestamp", (p) => { p.blockTime = 171; }],
  ["another quote's signature replay", (_, e) => { e.quote = "another-quote"; }],
  ["no reference", (p) => { p.instructions[0].accounts.pop(); }],
  ["multiple quote references", (p) => { p.instructions[0].accounts.push(4); }],
  ["writable reference", (p) => { p.keys[3].writable = true; }],
  ["unsigned buyer", (p) => { p.keys[0].signer = false; }],
  ["wrong amount", (_, e) => { e.amount = BigInt(999); }],
  ["wrong merchant account", (_, e) => { e.merchantTokenAccount = "wrong-ata"; }],
  ["wrong token", (_, e) => { e.mint = "wrong-mint"; }],
  ["wrong token owner", (p) => { p.postTokenBalances[0].owner = "attacker"; }],
  ["wrong merchant owner", (p) => { p.postTokenBalances[1].owner = "attacker"; }],
  ["missing balance evidence", (p) => { p.postTokenBalances = []; }],
  ["insufficient merchant receipt", (p) => { p.postTokenBalances[1].uiTokenAmount.amount = "999"; }],
  ["self transfer", (p, e) => { p.keys[0].address = e.merchant; }],
  ["no-op transfer", (p) => { p.instructions[0].accounts[0] = 2; }],
  ["extra direct transfer", (p) => { p.instructions.push(p.instructions[0]); }],
  ["inner transfer", (p) => { p.innerInstructions.push(p.instructions[0]); }],
  ["spoofed token program", (p) => { p.instructions[0].programId = "attacker"; }],
  ["malformed instruction", (p) => { p.instructions[0].data = new Uint8Array([3]); }],
];
for (const [reason, change] of invalid) test(`rejects ${reason}`, () => {
  const { proof, expected } = fixture();
  change(proof, expected);
  assert.throws(() => validatePaymentProof(proof, expected));
});

test("checked transfers reject mismatched decimals", () => {
  const { proof, expected } = fixture(true);
  proof.instructions[0].data[9] = 6;
  assert.throws(() => validatePaymentProof(proof, expected), /decimals/);
});
