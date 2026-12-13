/**
 * Payment policy shared by the API and keeper. RPC adapters supply the
 * confirmed transaction; no claim in an HTTP request is treated as evidence.
 * This is a trusted-verifier policy, not an onchain oracle.
 */
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

export interface ProofInstruction {
  programId: string;
  accounts: number[];
  data: Uint8Array;
}

export interface ProofBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string; decimals: number };
}

export interface PaymentProof {
  signature: string;
  blockTime: number | null;
  error: unknown;
  keys: { address: string; signer: boolean; writable: boolean }[];
  instructions: ProofInstruction[];
  innerInstructions: ProofInstruction[];
  preTokenBalances: ProofBalance[];
  postTokenBalances: ProofBalance[];
}

export interface ExpectedPayment {
  signature: string;
  quote: string;
  merchant: string;
  mint: string;
  merchantTokenAccount: string;
  amount: bigint;
  windowEnd: number;
  now: number;
}

export class InvalidPaymentError extends Error {}

function requireProof(condition: unknown, message: string): asserts condition {
  if (!condition) throw new InvalidPaymentError(message);
}

function isTransfer(ix: ProofInstruction): boolean {
  return ix.programId === TOKEN_PROGRAM && (ix.data[0] === 3 || ix.data[0] === 12);
}

/**
 * Accept one direct SPL transfer with the quote PDA as its only reference.
 * A signature cannot fund a different quote: its single transfer is bound to
 * exactly one reference. The program's Open -> Paid transition closes the
 * same-quote replay race. Multisig/CPI/compound payments are deliberately not
 * accepted by the public demo verifier.
 */
export function validatePaymentProof(proof: PaymentProof, expected: ExpectedPayment) {
  requireProof(proof.signature === expected.signature, "Payment signature does not match the transaction.");
  requireProof(proof.error === null, "The payment transaction failed.");
  requireProof(Number.isSafeInteger(proof.blockTime) && proof.blockTime !== null, "Payment confirmation time is unavailable.");
  requireProof(proof.blockTime > 0, "Payment confirmation time is invalid.");
  requireProof(proof.blockTime < expected.windowEnd, "The payment arrived after the quote window closed.");
  requireProof(proof.blockTime <= expected.now + 60, "The payment timestamp is invalid.");
  requireProof(expected.now < expected.windowEnd, "The quote window has closed.");
  requireProof(expected.amount > BigInt(0), "The quote amount is invalid.");

  const transfers = proof.instructions.filter(isTransfer);
  requireProof(transfers.length === 1, "A payment must contain exactly one direct token transfer.");
  requireProof(!proof.innerInstructions.some(isTransfer), "Compound token transfers are not supported.");
  const ix = transfers[0];
  const checked = ix.data[0] === 12;
  const authorityPosition = checked ? 3 : 2;
  const referencePosition = checked ? 4 : 3;
  const destinationPosition = checked ? 2 : 1;
  requireProof(ix.data.length === (checked ? 10 : 9), "The token transfer is malformed.");
  requireProof(ix.accounts.length === referencePosition + 1, "The transfer must have exactly one quote reference.");
  const sourceIndex = ix.accounts[0];
  const destinationIndex = ix.accounts[destinationPosition];
  const source = proof.keys[sourceIndex];
  const destination = proof.keys[destinationIndex];
  const authority = proof.keys[ix.accounts[authorityPosition]];
  const reference = proof.keys[ix.accounts[referencePosition]];
  requireProof(source && destination && authority && reference, "Transfer accounts are missing.");
  requireProof(source.writable && destination.writable, "Payment token accounts must be writable.");
  requireProof(reference.address === expected.quote && !reference.signer && !reference.writable, "The payment is not bound to this quote.");
  requireProof(authority.signer, "The buyer did not sign the payment.");
  requireProof(authority.address !== expected.merchant && source.address !== destination.address, "A self-transfer is not a buyer payment.");
  requireProof(destination.address === expected.merchantTokenAccount, "The payment recipient does not match the merchant.");
  const amount = new DataView(ix.data.buffer, ix.data.byteOffset, ix.data.byteLength).getBigUint64(1, true);
  requireProof(amount === expected.amount, "The payment amount does not match the quote.");

  const before = proof.preTokenBalances.find((b) => b.accountIndex === destinationIndex);
  const after = proof.postTokenBalances.find((b) => b.accountIndex === destinationIndex);
  const sourceAfter = proof.postTokenBalances.find((b) => b.accountIndex === sourceIndex);
  requireProof(after && sourceAfter, "Token balance evidence is unavailable.");
  requireProof(after.mint === expected.mint && sourceAfter.mint === expected.mint, "The payment token does not match the quote.");
  requireProof(after.owner === expected.merchant && sourceAfter.owner === authority.address, "Payment token ownership does not match.");
  requireProof(!before || (before.owner === expected.merchant && before.mint === expected.mint), "The recipient account changed ownership.");
  requireProof(/^\d+$/.test(after.uiTokenAmount.amount) && (!before || /^\d+$/.test(before.uiTokenAmount.amount)), "Token balances are malformed.");
  const received = BigInt(after.uiTokenAmount.amount) - BigInt(before?.uiTokenAmount.amount ?? "0");
  requireProof(received === amount, "The merchant did not receive the quoted amount.");
  if (checked) {
    requireProof(proof.keys[ix.accounts[1]]?.address === expected.mint, "The transfer mint is incorrect.");
    requireProof(ix.data[9] === after.uiTokenAmount.decimals, "The token decimals are incorrect.");
  }
  return { buyer: authority.address, amount };
}
