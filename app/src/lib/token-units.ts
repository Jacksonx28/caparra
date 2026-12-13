/** Exact decimal spelling for wallet URLs, without floating-point rounding. */
export function tokenDecimalAmount(raw: number | bigint, decimals: number): string {
  if ((typeof raw === "number" && !Number.isSafeInteger(raw)) || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new RangeError("Invalid token amount or decimals");
  }
  const units = BigInt(raw);
  if (units < BigInt(0)) throw new RangeError("Token amount must not be negative");
  const scale = BigInt(10) ** BigInt(decimals);
  const fraction = (units % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${units / scale}${fraction ? `.${fraction}` : ""}`;
}
