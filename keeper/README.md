# Caparra keeper

One wallet, one tight loop (design: `prep/KEEPER.md` in the project notes).
The keeper watches every QuoteRecord in the Caparra program and is the only
actor that settles quotes:

- **Open** quotes past `window_end` are expired (permissionless; releases
  the quote's reserved pool exposure).
- **Paid** quotes past `window_end` are settled. The rate is read twice:
  CoinGecko `/simple/price` and the CoinGecko onchain token price (deepest
  Solana pool, via the onchain API, with GeckoTerminal as the public
  fallback for the same data). If the two sources differ by more than
  1 percent, the keeper does **not** pay: the quote is marked held in the
  snapshot record with both snapshots published, and retried next pass.
  After `window_end` plus a 24h grace with sources still diverged, the
  quote is recorded closed unpaid and the keeper stops retrying it.
  If the sources agree, `auto_payout` is called with the midpoint rate and
  the SHA-256 hash of the combined snapshot; the program's deterministic
  maths decides the payout.
- Every action and deliberate non-action is appended as one JSON line to
  the snapshot file, with both source rates, the divergence figure, the
  decision, the snapshot hash and the transaction signature. A quote is
  never settled on a missing rate.

The keeper is a trusted attestor for the rate; its defence is that every
snapshot it used is published next to the payout maths, so anyone can
re-fetch the CoinGecko history and re-check the call.

## Run

```sh
cd keeper
npm install
KEEPER_KEYPAIR_PATH=/path/to/keeper-keypair.json npm start
```

## Config (environment only, never in the repo)

| Variable | Meaning | Default |
|---|---|---|
| `KEEPER_KEYPAIR_PATH` | Keeper keypair JSON file (path only) | required |
| `COINGECKO_API_KEY` | CoinGecko Analyst key. With it, the Pro host is used; without it, the public keyless host | none |
| `SOLANA_RPC_URL` | RPC endpoint | `https://api.devnet.solana.com` |
| `CAPARRA_PROGRAM_ID` | Program id | devnet deployment |
| `CAPARRA_IDL_PATH` | Path to the program IDL | `../target/idl/caparra.json` |
| `KEEPER_POLL_MS` | Loop interval | `30000` (the design's 30 seconds) |
| `KEEPER_GRACE_SECONDS` | Divergence grace after window end | `86400` |
| `KEEPER_SNAPSHOTS_PATH` | Snapshot JSONL file | `./snapshots/snapshots.jsonl` (gitignored) |
| `KEEPER_TOKEN_REGISTRY_JSON` | Extra mint -> price-source mappings, merged over the built-in registry | none |
| `KEEPER_MAX_PASSES` | Stop after N passes (testing) | `0` = forever |

Transactions are confirmed by polling signature status over HTTPS
(`src/solana_send.ts`), not by websocket subscription, so the keeper works
behind HTTP-only proxies.

## Test

```sh
npm test
```

Unit tests cover the pure logic only: the divergence rule (agree, diverge,
and the exact 1 percent boundary), the settlement decision (breach, no
breach, exactly at the floor) using the program's own integer maths, and
rate scaling to the onchain scaled-integer format.

## Scripts

- `scripts/proof_setup.ts`: Day 3 devnet staging (seed pools, issue and
  pay a short-window quote). Never settles anything; that is the keeper's
  job, which is the point of the proof.
- `scripts/proof_quote.ts`: issue and pay one more quote on the existing
  wSOL pool.
