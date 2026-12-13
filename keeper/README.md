# Caparra keeper

One wallet, one tight loop (design: `prep/KEEPER.md` in the project notes).
The keeper watches every QuoteRecord in the Caparra program and is the only
actor that settles quotes:

- **Open demo quotes** before `window_end` are checked for buyer payments
  carrying the quote PDA as their single transfer reference. The keeper
  verifies the confirmed transaction, buyer signature, token ownership,
  exact amount, merchant credit and window using the same policy as the
  checkout API, then registers it. Automatic registration is limited to
  quotes whose merchant is the pool keeper or the single explicitly approved
  `CAPARRA_DEMO_MERCHANT`. This preserves an existing app service merchant's
  payment links when its wallet is distinct from the keeper. Arbitrary legacy
  merchants need a separately authorised issuance/attestation workflow.
- **Open** quotes past `window_end` are expired (permissionless; releases
  the quote's reserved pool exposure).
- **Paid** quotes past `window_end` are settled. The rate is read twice:
  CoinGecko `/simple/price` and the CoinGecko onchain token price (deepest
  Solana pool, via the onchain API, with GeckoTerminal as the public
  fallback for the same data). If the two sources differ by more than
  1 percent, the keeper does **not** pay: the quote is marked held in the
  snapshot record with both snapshots published, and retried next pass.
  After `window_end` plus a 24h grace with sources still diverged, a
  `grace_elapsed_held` alert is recorded and retries continue. The quote
  remains Paid onchain and its cover stays reserved. A local log entry
  cannot close it or release exposure; recovery must still allow settlement.
  If the sources agree, `auto_payout` is called with the midpoint rate and
  the SHA-256 hash of the combined snapshot; the program's deterministic
  maths decides the payout.
- Every action and deliberate non-action is appended as one JSON line to
  the snapshot file. Complete rate evidence and the SHA-256 commitment are
  flushed to disk as `settlement_intent` **before** transmission; a confirmed
  result adds `settlement` and its transaction signature. An intent alone
  is not proof of settlement. The expected payout uses both onchain caps
  and integer rounding. A quote is never settled on a missing rate.

The keeper is a trusted attestor for quote rates, payment observations and
settlement rates. Its source checks run offchain; the program does not
authenticate CoinGecko responses. The two price reads share the CoinGecko
ecosystem and the USDC/NGN conversion reference, so they are a cross-check,
not independent oracle consensus. A snapshot hash commits to recorded data,
not its truth. The operator must publish and retain the local JSONL evidence
alongside receipts; writing this gitignored file does not publish it.

Simple prices require asset and USD-reference `last_updated_at` timestamps
no more than five minutes old (up to 30 seconds future clock skew). Reads
have 20-second HTTP timeouts; HTTP Date/Age, when returned, must also be
fresh. Onchain pool responses do not provide an authenticated market-update
timestamp: the keeper records retrieval time, headers and raw payload,
checks exact asset identity and positive finite prices/liquidity, and
cross-checks the fresh simple price. This does not prove oracle freshness.

Settlement uses the current agreed rate when the keeper eventually submits,
not a historical rate fixed at `window_end`. An outage or prolonged source
disagreement can therefore change the economic outcome after the nominal
window, in either direction. Continuing after grace avoids abandoning paid
cover, but does not solve that timing risk. Production terms need a fixed
observation-time rule and an authenticated historical-price/dispute path.

## Run

```sh
cd keeper
npm ci
KEEPER_KEYPAIR_PATH=/path/to/keeper-keypair.json npm start
```

## Config (environment only, never in the repo)

| Variable | Meaning | Default |
|---|---|---|
| `KEEPER_KEYPAIR_PATH` | Keeper keypair JSON file (path only) | required |
| `CAPARRA_DEMO_MERCHANT` | Approved app service merchant's public key, if distinct from keeper; never a secret key | keeper-owned quotes only |
| `COINGECKO_API_KEY` | CoinGecko Analyst key. With it, the Pro host is used; without it, the public keyless host | none |
| `SOLANA_RPC_URL` | RPC endpoint | `https://api.devnet.solana.com` |
| `CAPARRA_PROGRAM_ID` | Program id | devnet deployment |
| `CAPARRA_IDL_PATH` | Path to the program IDL | `../target/idl/caparra.json` |
| `KEEPER_POLL_MS` | Loop interval | `30000` (the design's 30 seconds) |
| `KEEPER_GRACE_SECONDS` | Time after window end before a held alert; retries continue | `86400` |
| `KEEPER_SNAPSHOTS_PATH` | Snapshot JSONL file | `./snapshots/snapshots.jsonl` (gitignored) |
| `KEEPER_TOKEN_REGISTRY_JSON` | Extra mint -> price-source mappings, merged over the built-in registry | none |
| `KEEPER_MAX_PASSES` | Stop after N passes (testing) | `0` = forever |

Transactions are confirmed by polling signature status over HTTPS
(`src/solana_send.ts`), not by websocket subscription, so the keeper works
behind HTTP-only proxies. Submission retries reuse the same signed bytes.
After a lost response, the sender checks its locally derived signature,
including historical status. It never re-signs with a new blockhash on an
ambiguous result; expiry/timeout errors include the signature for
reconciliation. On the next pass, onchain state prevents another payout.

Use Node 20.10 or later (the evidence journal uses synchronous flush).
Deploy the matching program and regenerated IDL before running these
clients: `issueQuote` now requires the pool keeper signer, and
`registerPayment` requires the pool account and keeper signer. Existing
account layouts and receipts are unchanged. The keeper wallet must equal
`pool.keeper`; no private key is stored in the repository.
If the app's service merchant differs from that keeper, retain its existing
`CAPARRA_SERVICE_KEYPAIR` and configure the app's separate
`CAPARRA_KEEPER_KEYPAIR` (or `CAPARRA_KEEPER_KEYPAIR_PATH`) for attestation.
Set this keeper process's `CAPARRA_DEMO_MERCHANT` to that service wallet's
public key. Do not rotate the merchant identity merely to satisfy keeper
authorization, and do not put arbitrary merchant addresses on this allowlist.

## Test

```sh
npm test
npm run typecheck
```

Tests use synthetic RPC and price responses without sending transactions.
They cover rate validation/fallback, exact-mint identity, both payout caps,
integer limits, source recovery after grace, evidence-before-send ordering,
reference-bound payment discovery, and same-signature retry/expiry handling.
They do not verify a live CoinGecko response or replace program integration
tests. Reference discovery scans the 20 most recent signatures per quote
per pass; the explicit-signature checkout API can reconcile an older
payment. Production indexing needs durable cursors and abuse controls.

## Scripts

- `scripts/proof_setup.ts`: Day 3 devnet staging (seed pools, issue and
  pay a short-window quote). Never settles anything; that is the keeper's
  job, which is the point of the proof.
- `scripts/proof_quote.ts`: issue and pay one more quote on the existing
  wSOL pool.
- `scripts/job_a_stage.ts`: a **trusted-keeper-only rehearsal** in which
  the buyer and merchant can be the same wallet. It bypasses the public
  payment-verification API and is not evidence of an independent buyer
  payment. The public API and automatic keeper discovery reject self-transfers.

Staging scripts now derive scaled notional values using the mint's 9-decimal
wSOL units. The program applies the actual mint decimals to new quotes;
previously issued amounts are not rewritten.
