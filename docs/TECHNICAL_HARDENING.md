# Caparra technical hardening and release report

Prepared 13 December 2026. Reviewed baseline: `cca2402dab8fe897bec89f623d03406496bdda01`. Work branch: `fix/pre-submission-hardening`. Concurrent main updates through `ef79fc8563436f01cdf4a1c79bd93dfe46f009d7` were subsequently integrated; the new branded shareable receipt feature is preserved, with its three token-value fields using the corrected mint scale.

## Outcome and scope

This patch addresses confirmed security, accounting and reliability issues without redesigning the product. The homepage, hero implementation, animation timeline, 3D scene, CSS and public assets are byte-for-byte unchanged from the baseline. Changes inside checkout, pool and receipt components correct data units and transaction/retry behaviour; their layout and styling are preserved.

The changes have been implemented and tested locally. This report does **not** claim that the live devnet program or Vercel deployment has been upgraded. Merge and deployment remain separate owner-approved actions.

`app/vercel.json` disables automatic Git deployments for this review branch only. Other branches retain Vercel's normal default behaviour. This prevents the branch frontend from being preview-deployed against the old program before the coordinated release. See [Vercel's branch deployment configuration](https://vercel.com/docs/project-configuration/git-configuration).

## Confirmed findings and implemented changes

| Finding | Implemented fix | Practical effect |
| --- | --- | --- |
| Any signer could mark a quote Paid using invented payment details. | Pool-bound keeper-only registration, expiry checks and nonempty payment evidence; API and keeper verify confirmed RPC transaction data before signing. | A public caller cannot obtain cover simply by inventing a signature, buyer or amount. |
| A merchant could choose an arbitrary reference rate and premium against pool reserves. | The configured pool keeper must co-sign `issue_quote`. | Quote pricing is explicitly an authorised offchain attestation. |
| All mints were treated as having six decimal places. | Quote issuance uses `10^mint.decimals`; token display and wallet URLs use mint-specific scales while NGN stays at 1e6. | New WSOL quotes transfer real nine-decimal raw units; USDC six-decimal behaviour remains consistent. |
| Payments lacked a unique verified binding to a quote. | One direct SPL Transfer/TransferChecked, exactly one quote reference, buyer signer/ownership checks, correct mint/recipient and exact recipient balance increase. | Reusing a payment for another quote, self/no-op transfers and ambiguous compound payments are rejected. |
| QR/Blink payments were not automatically observed. | Shared verifier plus reference discovery in the browser/API and keeper. | Valid referenced external-wallet payments can be registered while the window is open. |
| HTTP/RPC uncertainty could lead to fresh transaction signatures or duplicate premiums. | Server and keeper resend identical signed bytes; quote creation uses a stable per-request ID; checkout retains known payment signatures across refresh. | Ambiguous submissions are reconciled instead of blindly creating another quote or transfer. |
| Checkout used stale cached state and registration errors could strand the retry button. | Wallet payments use the fresh Action builder; paid/expired/near-expiry quotes are rejected; retry state is restored after errors. | The existing checkout remains usable through ordinary confirmation failures. |
| JavaScript payout multiplication could round differently from Rust. | Exact BigInt intermediate arithmetic and golden boundary tests. | Receipts reproduce the program's integer payout and both caps. |
| Rate inputs lacked freshness and robust asset validation. | Finite positive prices, safe scaling, timestamps, exact mint identity, bounded HTTP requests and complete volatility data. | Invalid or stale prices do not authorise new quotes/settlements. |
| Divergent rates could permanently abandon a paid quote after grace. | Continue to hold and retry, with an alert past grace; journal full source evidence before settlement. | Recovery remains possible and reserve release occurs when settlement succeeds. |
| Public signing routes accepted weak input and unbounded requests. | Bounded JSON bodies, integer/range validation, same-origin checks, local request throttles and sanitised failure responses. | Better demo abuse resistance without exposing server error details. |

The program also enforces explicit vault/mint/owner constraints, rejects expiry of paid quotes, checks the payment flag at settlement, and preserves atomic rollback when a payout cannot transfer.

## Verification

| Check | Result |
| --- | --- |
| Rust `cargo check --locked --lib` | Passed on pinned Rust 1.89.0 |
| Fresh SBF build | Passed, SBPFv3 artifact, approximately 255 KB |
| Anchor IDL generation | Passed; bundled app IDL structurally equals generated IDL |
| LiteSVM integration tests | 26 passed, none ignored |
| Keeper tests | 45 passed |
| App/shared policy tests | 57 passed |
| App and keeper TypeScript checks | Passed |
| App ESLint | Passed |
| Next.js production build | Passed |
| Production-server HTTP smoke checks | 9/9 passed: principal pages, invalid payment/quote input, cross-origin rejection and oversized bodies |
| Diff whitespace checks | Passed |
| Homepage/hero/animation/CSS/public asset integrity | Unchanged from baseline |

There are 128 passing tests across the three suites. Tests include real Solana SDK transaction compilation/serialization for legacy and v0/ALT messages, payment/reference substitution attempts, stale/malformed data, exact high-value integer calculations, duplicate-state rejection and ambiguous transaction submission. No user wallet keys, paid RPC requests or live payments were required.

The baseline keeper had 13 passing tests. The baseline app had one existing ESLint error in the chain mapping; it is corrected. One first-run Rust negative test combined a wrong owner and wrong mint, so the correct owner rejection arrived before the expected mint error; the fixture was separated and the complete suite passed. No failing test was hidden or ignored. A repository-wide Rust formatting check reports pre-existing style differences; broad formatting churn was intentionally avoided.

Tools used: Node 24.24.0, Rust 1.89.0 for the program host checks, Anchor 1.2.2, cargo-build-sbf 4.5.0, platform-tools v1.57. A newer host Rust installed the build tool; the project Rust pin and lockfiles were not upgraded. The app's native TypeScript test runner needs Node 22.18+; Node 24 is recommended for reproducing these checks.

### Reproduce

```sh
# From repository root, with the pinned Rust/Anchor/Solana tools installed:
cargo build-sbf --manifest-path programs/caparra/Cargo.toml --arch v3 --tools-version v1.57 -- --locked
cargo test --locked
anchor idl build -p caparra --out target/idl/caparra.json -- --lib --locked

cd keeper
npm ci
npm run typecheck
npm test

cd ../app
PUPPETEER_SKIP_DOWNLOAD=true npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

## Compatibility and configuration

`Pool` and `QuoteRecord` fields, types, order, account sizes, PDAs and the program address are unchanged. Existing receipts remain readable. The instruction interface changes:

- `issue_quote`: adds a read-only `keeper` signer before `merchant`.
- `register_payment`: adds the read-only `pool` account after `registrar`.
- New error `WindowClosed` is appended as code 6013; existing codes retain their values.

Deploy the program, app and keeper with the same generated IDL. An old instruction client is not compatible with the new account metas. The root `shared/` directory must accompany both services; Next.js tracing and Turbopack roots include the repository root.

| Setting | Where | Requirement |
| --- | --- | --- |
| `CAPARRA_SERVICE_KEYPAIR` | App server | Existing demo merchant keypair, JSON array; retain this identity for old merchant links. `KEEPER_KEYPAIR_PATH` remains the local merchant fallback. |
| `CAPARRA_KEEPER_KEYPAIR` | App server | Pool keeper/attestor keypair, JSON array, when different from the merchant. Use `CAPARRA_KEEPER_KEYPAIR_PATH` for a local file. If absent, the app tries the service key and still verifies it against the pool keeper. |
| `KEEPER_KEYPAIR_PATH` | Keeper process | Existing pool keeper keypair file. |
| `CAPARRA_DEMO_MERCHANT` | Keeper process | Public key of the existing app service merchant if it differs from the keeper. Only this approved identity and the keeper's own merchant identity are auto-attested. |
| `SOLANA_RPC_URL` | Both servers | Matching devnet RPC, with working confirmed transaction/history reads. No keys in public environment variables. |
| `NEXT_PUBLIC_RPC_URL` | Browser | Devnet endpoint usable by wallets; same cluster as servers. |
| `CAPARRA_PROGRAM_ID` / `NEXT_PUBLIC_CAPARRA_PROGRAM_ID` | Server/browser | Keep `GYHZyx4WvJbbEiMjg2PQji6wf2jaSdzjNFhUfHd3hf8j` unless deliberately provisioning a separate deployment. |
| `CAPARRA_IDL_PATH` | Keeper/local app | Newly generated IDL; hosted app has the matching bundled fallback. |
| `COINGECKO_API_KEY` | Servers | Optional existing Pro API credential. Never prefix it `NEXT_PUBLIC`. |

Do not paste private keys into a PR, issue, report or browser field. Configure existing secrets through the hosting environment.

### Historical quotes and correct token units

Past quotes retain the raw amounts recorded when they were issued. The patch does not rewrite them or pretend the old WSOL transfer was 1,000 times larger. Historical WSOL token displays now reflect actual raw mint units; NGN notionals retain their original meaning. Historical rehearsal scale overrides remain intact.

Corrected new SOL quotes require 1,000 times the raw WSOL premium and cover capacity that the undercharged implementation used for the same displayed naira amount. Review the service merchant's WSOL balance and pool capacity using a representative new quote after the approved release. A proper underwriting rejection is preferable to retaining incorrect units. No pool funding has been performed by this patch.

The verifier restricts automatic registration to configured demo merchant identities, protecting against arbitrary forged-rate Open quotes created before the upgrade. Already-Paid historical records remain a legacy trust assumption and must be inventoried before enabling a new keeper. Existing links without a quote reference in an already-signed payment cannot be safely auto-attested; never ask a buyer to pay again solely to add a reference.

## Release checklist

1. Review this branch and retain the previous program artifact, generated IDL and frontend deployment reference. Inventory Open/Paid devnet quotes and their provenance.
2. Confirm the original program upgrade authority and merchant/keeper public keys. Never use a fresh build-generated program keypair or run `anchor keys sync` against the existing deployment.
3. Configure the separate app attestor secret if needed and the keeper's approved merchant public key. Check devnet fee balances, WSOL premium funding and pool cover capacity.
4. Pause new issuance/payment entry during the coordinated interface cutover. Stop the old keeper. Do not run the new app against the old program or vice versa.
5. After explicit owner approval, upgrade the existing devnet program with its existing upgrade authority, then release the matching app/IDL and keeper. The patch itself performs none of these actions.
6. Smoke-test a new small USDC quote and WSOL quote, wallet/QR/Blink registration, a controlled settlement, unpaid expiry and an existing receipt. Verify the transaction and amounts in the explorer. Confirm evidence publication and RPC/CoinGecko configuration.
7. Reopen the demo only when the coordinated checks pass. On failure, pause writes and revert compatible code/artifacts together. Program rollback cannot reverse already-written state or transfers.

## Remaining limits and what was not claimed

- **Trusted attestations:** authorised keeper compromise can fabricate quote, payment or settlement evidence. Program authority and deterministic arithmetic do not authenticate CoinGecko data or historical transactions.
- **Separate payment/registration:** a buyer transfer and its registration are different transactions. Both must finish before expiry. The fresh wallet/Blink builder refuses entry within 45 seconds of expiry, but an external QR wallet or a delayed wallet approval can still pay too late. Two independent buyers can also transfer against the same unpaid quote before registration wins. Atomic payment/registration is a future design change.
- **Wallet support:** wallets with `signTransaction` persist the local signature before broadcast. A send-only wallet that broadcasts and throws before returning a signature remains an ambiguous case; inspect reference/history before retrying. External QR wallets may require prewrapped WSOL; wallet/Blink builders wrap native SOL explicitly.
- **Discovery limits:** the API examines the latest 12 reference signatures and the keeper the latest 20 per pass. Spam or old payments may require explicit-signature reconciliation. Production needs durable indexing/cursors.
- **Rate timing:** settlement after an outage uses the current agreed rate. It does not reproduce the original `window_end` price. CoinGecko/GeckoTerminal are related data paths; freshness and agreement are offchain policy.
- **Evidence publication:** JSONL snapshots are durably stored locally. They are not automatically public until the operator publishes them.
- **Demo abuse limits:** request throttles are process-local defence in depth, not a durable distributed quota. Add hosting-edge/global controls before exposing a funded production service.
- **Financial scope:** the gross floor is bounded by the tolerance band, covered-rate limit, token cap and rounding. Premiums/fees reduce net proceeds; this patch does not redesign the financial disclosure UI.
- **Verification scope:** there was no production/devnet upgrade, real wallet signing, live merchant payment, cross-device animation audit or full independent security audit. These tests do not establish zero-regression or production readiness.

## Muse / Dot handoff

Review the final pull request and this report. The implementation is complete when the PR description records the tested commit and release status. A completion notification is separate from merge/deploy approval. The original UI/UX should remain in place; use the configuration and release checklist above before approving a deployment.
