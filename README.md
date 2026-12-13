# Caparra

Caparra is an NGN priced checkout on Solana with a rate guarantee pool: a Nigerian merchant quotes a price in naira, the buyer pays instantly in SOL or USDC, and if the exchange rate slips past the merchant's chosen band before conversion, the pool pays a bounded top-up automatically. The protected quantity is the NGN value, not an exact USDC amount.

Live site: https://caparra.vercel.app
Built for the Superteam Long Tail hackathon (CoinGecko API on Solana), Consumer Apps track. Everything runs on Solana devnet.

## How it works

1. The merchant creates a payment link priced in naira, choosing the token (SOL or USDC), a rate band (default 2 percent) and a claim window (default 72 hours).
2. The app fetches the live CoinGecko NGN rate and the 7 day volatility, derives the premium from that volatility, and shows the derivation on one plain line.
3. The pool keeper attests the rate and premium by co-signing issuance, and the program creates a QuoteRecord onchain. An underwriting gate refuses the quote if the pool's open worst case exposure plus this quote's worst case would exceed 80 percent of the pool vault.
4. The buyer pays the merchant directly, in full, at checkout, by wallet transfer, Solana Pay QR or Blink. Nothing is locked up and nothing waits. The authorised verifier checks a successful, confirmed transfer, its exact amount, mint, recipient and unique quote reference before registering it. The browser and keeper can discover referenced QR/Blink payments.
5. A keeper watches the rate. At window close it reads the rate from two CoinGecko sources, checks they agree, and calls the payout instruction. If the settlement rate fell below the band floor, the program pays the naira shortfall out of the pool, converted back to tokens at the settlement rate, with the covered fall capped at 10 percent of the quote rate. The merchant files no claim.
6. Every quote has a public receipt showing the quote rate, the settlement rate, both rate snapshots and the payout maths, recomputed in the browser.

## Repository layout

- `programs/caparra/`: the Anchor program (Rust).
- `keeper/`: the TypeScript keeper service that settles quotes (see `keeper/README.md`).
- `app/`: the Next.js app (checkout, receipts, pool pages, API routes, Blink endpoint).
- `shared/`: dependency-free payment-proof policy used by both app and keeper.
- `docs/TECHNICAL_HARDENING.md`: fixes, test evidence, compatibility requirements and release checklist.

## Setup

Prerequisites: Rust with the Solana toolchain, Anchor CLI (this build used Anchor 1.2.2), Node.js 22.18 or newer (Node 24 was used for the hardening checks), and a Solana wallet funded with devnet SOL for deploys and fees.

Clone the repo:

```sh
git clone https://github.com/Jacksonx28/caparra.git
cd caparra
```

### 1. Program: build, test, deploy

```sh
anchor build
cargo test
```

`cargo test` runs the LiteSVM test suite in `programs/caparra/tests/` (26 tests: pool initialisation, underwriting, authorised issuance/registration, expiry boundaries, 6/9-decimal token amounts, payout caps, account substitution and rollback after insufficient liquidity).

Program upgrades are a separate owner-approved action. Follow `docs/TECHNICAL_HARDENING.md` before upgrading an existing deployment; do not deploy this program and an old client interface together. For a configured development deployment:

```sh
anchor deploy --provider.cluster devnet
```

The deployed program id on devnet is `GYHZyx4WvJbbEiMjg2PQji6wf2jaSdzjNFhUfHd3hf8j` (also recorded in `Anchor.toml`). A pool is created per token mint with the `initialize_pool` instruction, which records the pool authority, the keeper wallet and the pool vault PDA.

### 2. Keeper: install, test, run

The keeper needs a keypair file for the wallet recorded as keeper on the pools it settles. The keypair stays outside the repo and is referenced by path only.

```sh
cd keeper
npm install
npm test
KEEPER_KEYPAIR_PATH=/path/to/keeper-keypair.json npm start
```

`npm test` runs the unit tests for the divergence rule, the settlement decision and rate scaling. Configuration is environment only; every variable is documented in `keeper/README.md`. With no `COINGECKO_API_KEY` set, the keeper reads CoinGecko keyless on the public host.

### 3. App: install and run

```sh
cd app
npm install
npm run dev
```

Create `.env.local` using the configuration table in `docs/TECHNICAL_HARDENING.md`. The CoinGecko key and the service keypair are server side only and must never be prefixed `NEXT_PUBLIC`. For production, `npm run build` then `npm start`. The deployed site signs quote issuance server side with a dedicated service wallet whose keypair is supplied through the `CAPARRA_SERVICE_KEYPAIR` environment variable (a JSON array string), with `KEEPER_KEYPAIR_PATH` as the local development fallback. Keep this merchant identity unchanged to preserve existing links. If the pool keeper is a different wallet, also configure `CAPARRA_KEEPER_KEYPAIR` (or `CAPARRA_KEEPER_KEYPAIR_PATH`) for quote/payment attestation, and set the keeper process's `CAPARRA_DEMO_MERCHANT` to the service merchant public key. These keys stay server-side.

## How CoinGecko API is used

CoinGecko data is the product's pricing and settlement layer, not decoration:

- `/simple/price` (NGN per SOL and per USDC, with 24 hour change): the live rate at quote time in the app, and the first settlement source in the keeper.
- `/coins/{id}/market_chart` (7 days, NGN): the volatility input for the live premium derivation on the quote screen, and the data behind the real 7 day SOL/NGN chart on the homepage.
- CoinGecko onchain token price (`/onchain/networks/solana/tokens/{address}/pools`, deepest Solana pool): the keeper's second settlement source. These are separate CoinGecko data paths, not independent cryptographic oracles. The sources must agree within 1 percent and pass identity/freshness checks or the keeper does not pay. It records a hold in its local journal, keeps the quote Paid onchain and retries; the 24-hour grace threshold adds an alert instead of permanently abandoning the quote. Snapshots are durably journaled before settlement and must be published by the operator for public review. Delayed settlement uses the current agreed rate, not a reconstructed historical close. On the keyless public host the onchain read is served by GeckoTerminal, CoinGecko's public onchain API, and the endpoint that served each read is recorded in the published snapshot.
- Keyless fallback: with no API key configured, both the app and the keeper use the public CoinGecko host. With a key, the Pro host is used. Rates shown on the site carry CoinGecko attribution.

The measured evidence behind the defaults also comes from CoinGecko: 90 days of hourly SOL/NGN and USDC/NGN prices. Over that data, 44.4 percent of 72 hour SOL/NGN windows breached a 2 percent band at close (average shortfall beyond the band 4.05 percent), while USDC/NGN breached in 0 percent of windows. That is why the SOL premium default is 250 bps and the USDC premium default is 25 bps, inside program validated bounds of 25 to 500 bps.

## How Solana is used

- One Anchor program with five instructions: `initialize_pool`, `issue_quote` (with the onchain underwriting gate), `register_payment` (authorised keeper attests a verified payment, bound to the quote and exact amount), `auto_payout` (keeper called, deterministic payout maths enforced by the program, exactly one settlement per quote) and `expire_quote` (unpaid quotes past their window).
- PDAs: one Pool PDA per mint (seeds `pool` + mint) holding the vault, open exposure and totals; one QuoteRecord PDA per quote (seeds `quote` + merchant + quote id) holding the quote rate, band, premium, window, payment reference and, after settlement, the settlement rate and snapshot hash.
- Payments: buyers pay the merchant directly with a normal SPL token transfer. The checkout offers wallet connect, a Solana Pay QR code, and a Blink (Solana Actions) endpoint at `/api/actions/pay/[pda]` that builds the same transfer.
- Rates and naira notionals are stored at a scale of 1,000,000; token quantities use the mint's own raw units (9 decimals for wrapped SOL, 6 for USDC). Percentages are in basis points, so the payout maths is deterministic and auditable from the receipt page.

## What makes Caparra different

Other NGN priced checkouts in this field remove the risk by removing the window: atomic swaps that convert at the moment of payment, buffer pricing, or custodial rate locks. Caparra takes the other side of that trade. The merchant keeps the window, because converting later is often the point, and the window is insured instead: a public, premium funded guarantee pool with a merchant chosen band, an onchain underwriting gate, automatic payout with no claim to file, and a public receipt for every guarantee event.

## The keeper, honestly

In v1 the keeper is a trusted quote, payment and settlement attestor. Its software verifies confirmed payment evidence and cross-checks fresh market data before signing. The Anchor program independently enforces signer authority, account bindings, payment/settlement state, integer payout arithmetic, caps and reserved exposure.

A compromised authorised keeper can submit false attestations. A snapshot hash commits to data; it does not authenticate CoinGecko or prove a historical payment. The two price reads reduce ordinary source errors but do not remove this trust assumption. Rate evidence is stored in a local journal until the operator publishes it. The code is a devnet prototype, not an audited production financial system.

Gross protection is subject to the selected band, the 10% covered-rate decline limit, the additional 10% token-amount payout cap and integer rounding. Premiums and transaction fees reduce net merchant proceeds. Payment and registration are separate transactions; both must complete before the window closes. See the release report for operational limits and historical-quote handling.

## Addresses (devnet)

- Program: `GYHZyx4WvJbbEiMjg2PQji6wf2jaSdzjNFhUfHd3hf8j`
- SOL pool (wrapped SOL mint): `9c5jATphU8P8jPSeUBy9aJZ8avXuZi3pu9p932ZsLpry`, vault `D4YTt6fJxpRZE42pMuTHnjywkNCGi9777DXQPWFbTV2K`
- USDC pool (devnet USDC mint): `6n6HY8YXbhiTNwTymnGptZmPiadeQ5dPXJ2yGoRoUYK`, vault `DxntTwjr1ZGTbXLXA5EZLu92RRV2zLMWEyQFWQfdgy8J`

## Links

- Live site: https://caparra.vercel.app
- Demo video: [link to be added]
- Hackathon: https://superteam.fun/earn/hackathon/long-tail

Market data by CoinGecko.
