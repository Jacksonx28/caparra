import fs from "node:fs";
import path from "node:path";

/**
 * Snapshot store: one JSON object per line, appended as the keeper acts.
 * This file is the local evidence trail operators must publish for receipts:
 * both source rates, the divergence check, the decision, the snapshot hash
 * and the transaction for every action the keeper took or deliberately did
 * not take. The snapshots directory is gitignored (see repo .gitignore).
 */
export type SnapshotEvent =
  | "settlement"
  | "payment_registration"
  | "settlement_intent"
  | "held_divergence"
  | "grace_expired_unpaid"
  | "grace_elapsed_held"
  | "expiry"
  | "rates_unavailable"
  | "no_price_source"
  | "error";

/** A snapshot record always carries the common fields (ts, pass, quote,
 *  quoteId, merchant, pool, mint) plus whatever evidence the event needs. */
export type SnapshotRecord = Record<string, unknown> & { event: SnapshotEvent };

export class SnapshotStore {
  constructor(private readonly filePath: string) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }

  append(record: SnapshotRecord): void {
    fs.appendFileSync(this.filePath, JSON.stringify(record) + "\n", { encoding: "utf8", flush: true });
  }
}
