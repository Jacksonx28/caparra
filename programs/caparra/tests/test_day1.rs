//! Day 1 tests: initialize_pool and issue_quote, including every validation
//! and the underwriting gate. register_payment and auto_payout land on Day 2;
//! their worklist cases (tests 2 to 7 in PROGRAM_WORKLIST.md) come with them.

use std::str::FromStr;

use {
    anchor_lang::{
        prelude::Pubkey,
        solana_program::{instruction::Instruction, system_program},
        AccountDeserialize, InstructionData, ToAccountMetas,
    },
    litesvm::LiteSVM,
    solana_account::Account,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
};

fn token_program_id() -> Pubkey {
    Pubkey::from_str("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA").unwrap()
}

fn rent_sysvar_id() -> Pubkey {
    Pubkey::from_str("SysvarRent111111111111111111111111111111111").unwrap()
}

/// SPL mint account data (82 bytes), initialized, no authorities.
fn mint_data(decimals: u8) -> Vec<u8> {
    let mut data = vec![0u8; 82];
    data[44] = decimals;
    data[45] = 1; // is_initialized
    data
}

/// SPL token account data (165 bytes), initialized.
fn token_account_data(mint: &Pubkey, owner: &Pubkey, amount: u64) -> Vec<u8> {
    let mut data = vec![0u8; 165];
    data[0..32].copy_from_slice(mint.as_ref());
    data[32..64].copy_from_slice(owner.as_ref());
    data[64..72].copy_from_slice(&amount.to_le_bytes());
    data[108] = 1; // state: initialized
    data
}

fn token_amount_of(svm: &LiteSVM, address: &Pubkey) -> u64 {
    let account = svm.get_account(address).unwrap();
    u64::from_le_bytes(account.data[64..72].try_into().unwrap())
}

fn set_token_balance(svm: &mut LiteSVM, address: &Pubkey, amount: u64) {
    let mut account = svm.get_account(address).unwrap();
    account.data[64..72].copy_from_slice(&amount.to_le_bytes());
    svm.set_account(*address, account).unwrap();
}

struct Setup {
    svm: LiteSVM,
    program_id: Pubkey,
    authority: Keypair,
    keeper: Keypair,
    mint: Pubkey,
    pool: Pubkey,
    vault: Pubkey,
}

fn send(
    svm: &mut LiteSVM,
    ix: Instruction,
    payer: &Keypair,
    extra_signers: &[&Keypair],
) -> Result<(), litesvm::types::FailedTransactionMetadata> {
    let blockhash = svm.latest_blockhash();
    let msg = Message::new_with_blockhash(&[ix], Some(&payer.pubkey()), &blockhash);
    let mut signers: Vec<&Keypair> = vec![payer];
    signers.extend_from_slice(extra_signers);
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), &signers).unwrap();
    svm.send_transaction(tx).map(|_| ())
}

/// Fresh SVM with the program loaded, a crafted mint, and an initialized pool
/// whose vault holds `vault_funding` token units.
fn setup(vault_funding: u64) -> Setup {
    setup_with_decimals(vault_funding, 6)
}

fn setup_with_decimals(vault_funding: u64, decimals: u8) -> Setup {
    let program_id = caparra::id();
    let authority = Keypair::new();
    let keeper = Keypair::new();
    let mint_keypair = Keypair::new();
    let mint = mint_keypair.pubkey();

    let mut svm = LiteSVM::new();
    let bytes = include_bytes!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../target/deploy/caparra.so"
    ));
    svm.add_program(program_id, bytes).unwrap();
    svm.airdrop(&authority.pubkey(), 10_000_000_000).unwrap();
    svm.airdrop(&keeper.pubkey(), 5_000_000_000).unwrap();

    // Craft the mint account directly (LiteSVM lets us write account state).
    svm.set_account(
        mint,
        Account {
            lamports: 10_000_000,
            data: mint_data(decimals),
            owner: token_program_id(),
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();

    let pool = Pubkey::find_program_address(
        &[caparra::constants::POOL_SEED, mint.as_ref()],
        &program_id,
    )
    .0;
    let vault = Pubkey::find_program_address(
        &[caparra::constants::VAULT_SEED, pool.as_ref()],
        &program_id,
    )
    .0;

    let ix = Instruction::new_with_bytes(
        program_id,
        &caparra::instruction::InitializePool {}.data(),
        caparra::accounts::InitializePool {
            authority: authority.pubkey(),
            keeper: keeper.pubkey(),
            mint,
            pool,
            vault,
            token_program: token_program_id(),
            system_program: system_program::ID,
            rent: rent_sysvar_id(),
        }
        .to_account_metas(None),
    );
    send(&mut svm, ix, &authority, &[]).expect("initialize_pool should succeed");

    if vault_funding > 0 {
        set_token_balance(&mut svm, &vault, vault_funding);
    }

    Setup {
        svm,
        program_id,
        authority,
        keeper,
        mint,
        pool,
        vault,
    }
}

/// A merchant with SOL for rent and a crafted token account holding `balance`.
fn make_merchant(svm: &mut LiteSVM, mint: &Pubkey, balance: u64) -> (Keypair, Pubkey) {
    let merchant = Keypair::new();
    let token_account = Keypair::new().pubkey();
    svm.airdrop(&merchant.pubkey(), 5_000_000_000).unwrap();
    svm.set_account(
        token_account,
        Account {
            lamports: 10_000_000,
            data: token_account_data(mint, &merchant.pubkey(), balance),
            owner: token_program_id(),
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
    (merchant, token_account)
}

fn issue_ix(
    s: &Setup,
    merchant: &Keypair,
    merchant_token_account: Pubkey,
    quote_id: u64,
    notional_ngn: u64,
    quote_rate_scaled: u64,
    band_bps: u16,
    premium_bps: u16,
    window_seconds: i64,
) -> Instruction {
    let quote = Pubkey::find_program_address(
        &[
            caparra::constants::QUOTE_SEED,
            merchant.pubkey().as_ref(),
            &quote_id.to_le_bytes(),
        ],
        &s.program_id,
    )
    .0;
    Instruction::new_with_bytes(
        s.program_id,
        &caparra::instruction::IssueQuote {
            quote_id,
            notional_ngn,
            quote_rate_scaled,
            band_bps,
            premium_bps,
            window_seconds,
            quote_snapshot_hash: [7u8; 32],
        }
        .data(),
        caparra::accounts::IssueQuote {
            keeper: s.keeper.pubkey(),
            merchant: merchant.pubkey(),
            pool: s.pool,
            mint: s.mint,
            quote,
            merchant_token_account,
            vault: s.vault,
            token_program: token_program_id(),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    )
}

fn read_pool(svm: &LiteSVM, pool: &Pubkey) -> caparra::state::Pool {
    let account = svm.get_account(pool).unwrap();
    let mut data: &[u8] = &account.data;
    caparra::state::Pool::try_deserialize(&mut data).unwrap()
}

fn read_quote(svm: &LiteSVM, quote: &Pubkey) -> caparra::state::QuoteRecord {
    let account = svm.get_account(quote).unwrap();
    let mut data: &[u8] = &account.data;
    caparra::state::QuoteRecord::try_deserialize(&mut data).unwrap()
}

fn quote_pda(program_id: &Pubkey, merchant: &Pubkey, quote_id: u64) -> Pubkey {
    Pubkey::find_program_address(
        &[
            caparra::constants::QUOTE_SEED,
            merchant.as_ref(),
            &quote_id.to_le_bytes(),
        ],
        program_id,
    )
    .0
}

// SOL/NGN 84,641 NGN per SOL, scaled by 1e6.
const RATE_SOL_NGN: u64 = 84_641_000_000;
// 84,641,000 micro-NGN at that rate is exactly 1,000 raw token units for
// this six-decimal mint (notional_scaled x 10^6 / quote_rate_scaled).
const NOTIONAL: u64 = 84_641_000;
const TOKEN_AMOUNT: u64 = 1_000;
const WORST_CASE: u64 = 100; // 10 percent slip cap

#[test]
fn test_initialize_pool() {
    let s = setup(0);
    let pool = read_pool(&s.svm, &s.pool);
    assert_eq!(pool.authority, s.authority.pubkey());
    assert_eq!(pool.keeper, s.keeper.pubkey());
    assert_eq!(pool.mint, s.mint);
    assert_eq!(pool.vault, s.vault);
    assert_eq!(pool.open_exposure, 0);
    assert_eq!(pool.total_quotes, 0);
    assert_eq!(pool.total_paid_out, 0);
    // The vault token account exists and starts empty.
    assert_eq!(token_amount_of(&s.svm, &s.vault), 0);
}

#[test]
fn test_issue_quote_inside_gate() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_merchant(&mut s.svm, &s.mint, 10_000_000);

    let ix = issue_ix(
        &s,
        &merchant,
        merchant_ta,
        1,
        NOTIONAL,
        RATE_SOL_NGN,
        200,
        250,
        72 * 3600,
    );
    send(&mut s.svm, ix, &merchant, &[&s.keeper]).expect("issue inside the gate should succeed");

    let quote_addr = quote_pda(&s.program_id, &merchant.pubkey(), 1);
    let quote = read_quote(&s.svm, &quote_addr);
    assert_eq!(quote.merchant, merchant.pubkey());
    assert_eq!(quote.buyer, Pubkey::default());
    assert_eq!(quote.mint, s.mint);
    assert_eq!(quote.pool, s.pool);
    assert_eq!(quote.quote_id, 1);
    assert_eq!(quote.notional_ngn, NOTIONAL);
    assert_eq!(quote.token_amount, TOKEN_AMOUNT);
    assert_eq!(quote.quote_rate_scaled, RATE_SOL_NGN);
    assert_eq!(quote.band_bps, 200);
    assert_eq!(quote.premium_bps, 250);
    // Premium: 250 bps of 1,000 = 25.
    assert_eq!(quote.premium_amount, 25);
    assert!(quote.window_end >= 72 * 3600);
    assert!(!quote.payment_registered);
    assert_eq!(quote.payment_tx, [0u8; 64]);
    assert_eq!(quote.quote_snapshot_hash, [7u8; 32]);
    assert_eq!(quote.settlement_rate_scaled, 0);
    assert_eq!(quote.state, caparra::state::QuoteState::Open);

    let pool = read_pool(&s.svm, &s.pool);
    assert_eq!(pool.open_exposure, WORST_CASE);
    assert_eq!(pool.total_quotes, 1);

    // Premium moved from the merchant into the vault.
    assert_eq!(token_amount_of(&s.svm, &s.vault), 1_000_000 + 25);
    assert_eq!(token_amount_of(&s.svm, &merchant_ta), 10_000_000 - 25);
}

#[test]
fn test_issue_quote_gate_exceeded() {
    // Vault holds 100, so the gate limit is 80; the quote's worst case is
    // 100. It must fail with GateExceeded and change nothing.
    let mut s = setup(100);
    let (merchant, merchant_ta) = make_merchant(&mut s.svm, &s.mint, 10_000_000);

    let ix = issue_ix(
        &s,
        &merchant,
        merchant_ta,
        1,
        NOTIONAL,
        RATE_SOL_NGN,
        200,
        250,
        72 * 3600,
    );
    let res = send(&mut s.svm, ix, &merchant, &[&s.keeper]);
    let err = res.expect_err("issue past the gate should fail");
    assert!(
        err.meta.logs.iter().any(|l| l.contains("GateExceeded")),
        "expected GateExceeded in logs, got: {:?}",
        err.meta.logs
    );

    let pool = read_pool(&s.svm, &s.pool);
    assert_eq!(pool.open_exposure, 0);
    assert_eq!(pool.total_quotes, 0);
    assert_eq!(token_amount_of(&s.svm, &s.vault), 100);
}

#[test]
fn test_issue_quote_gate_is_cumulative() {
    // Vault holds 200, gate limit 160. One quote (worst case 100) fits; a
    // second identical quote would take exposure to 200 and fails.
    let mut s = setup(200);
    let (merchant, merchant_ta) = make_merchant(&mut s.svm, &s.mint, 10_000_000);

    let ix = issue_ix(
        &s,
        &merchant,
        merchant_ta,
        1,
        NOTIONAL,
        RATE_SOL_NGN,
        200,
        250,
        72 * 3600,
    );
    send(&mut s.svm, ix, &merchant, &[&s.keeper]).expect("first quote should succeed");

    let ix = issue_ix(
        &s,
        &merchant,
        merchant_ta,
        2,
        NOTIONAL,
        RATE_SOL_NGN,
        200,
        250,
        72 * 3600,
    );
    let res = send(&mut s.svm, ix, &merchant, &[&s.keeper]);
    assert!(res.is_err(), "second quote should breach the gate");

    let pool = read_pool(&s.svm, &s.pool);
    assert_eq!(pool.open_exposure, WORST_CASE);
    assert_eq!(pool.total_quotes, 1);
}

#[test]
fn test_issue_quote_validations() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_merchant(&mut s.svm, &s.mint, 10_000_000);

    // Premium below the floor (25 bps).
    let ix = issue_ix(&s, &merchant, merchant_ta, 11, NOTIONAL, RATE_SOL_NGN, 200, 24, 3600);
    let err = send(&mut s.svm, ix, &merchant, &[&s.keeper]).expect_err("premium 24 bps should fail");
    assert!(err.meta.logs.iter().any(|l| l.contains("BadPremiumBounds")), "logs: {:?}", err.meta.logs);

    // Premium above the cap (500 bps).
    let ix = issue_ix(&s, &merchant, merchant_ta, 12, NOTIONAL, RATE_SOL_NGN, 200, 501, 3600);
    assert!(send(&mut s.svm, ix, &merchant, &[&s.keeper]).is_err());

    // Premium at both bounds succeeds (fresh quote ids, small notional to stay
    // well inside the gate).
    for (id, premium) in [(13u64, 25u16), (14u64, 500u16)] {
        let ix = issue_ix(&s, &merchant, merchant_ta, id, 84_641, RATE_SOL_NGN, 200, premium, 3600);
        send(&mut s.svm, ix, &merchant, &[&s.keeper]).expect("boundary premium should succeed");
    }

    // Band below the floor (10 bps) and above the cap (1000 bps).
    let ix = issue_ix(&s, &merchant, merchant_ta, 15, NOTIONAL, RATE_SOL_NGN, 9, 250, 3600);
    let err = send(&mut s.svm, ix, &merchant, &[&s.keeper]).expect_err("band 9 bps should fail");
    assert!(err.meta.logs.iter().any(|l| l.contains("BadBandBounds")), "logs: {:?}", err.meta.logs);
    let ix = issue_ix(&s, &merchant, merchant_ta, 16, NOTIONAL, RATE_SOL_NGN, 1001, 250, 3600);
    assert!(send(&mut s.svm, ix, &merchant, &[&s.keeper]).is_err());

    // Tight band at the floor (10 bps) is a feature, not an error.
    let ix = issue_ix(&s, &merchant, merchant_ta, 17, 84_641, RATE_SOL_NGN, 10, 250, 3600);
    send(&mut s.svm, ix, &merchant, &[&s.keeper]).expect("band 10 bps should succeed");

    // Zero rate, zero notional, zero window.
    let ix = issue_ix(&s, &merchant, merchant_ta, 18, NOTIONAL, 0, 200, 250, 3600);
    assert!(send(&mut s.svm, ix, &merchant, &[&s.keeper]).is_err());
    let ix = issue_ix(&s, &merchant, merchant_ta, 19, 0, RATE_SOL_NGN, 200, 250, 3600);
    assert!(send(&mut s.svm, ix, &merchant, &[&s.keeper]).is_err());
    let ix = issue_ix(&s, &merchant, merchant_ta, 20, NOTIONAL, RATE_SOL_NGN, 200, 250, 0);
    assert!(send(&mut s.svm, ix, &merchant, &[&s.keeper]).is_err());
}

#[test]
fn test_issue_quote_requires_the_pool_rate_attestor() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_merchant(&mut s.svm, &s.mint, 10_000_000);
    let mut ix = issue_ix(&s, &merchant, merchant_ta, 1, NOTIONAL, RATE_SOL_NGN, 200, 250, 3600);
    // A merchant cannot approve a fabricated quote rate, even though they
    // sign the premium transfer and pay the quote account's rent.
    ix.accounts[0].pubkey = merchant.pubkey();
    let err = send(&mut s.svm, ix, &merchant, &[]).expect_err("merchant cannot attest rate");
    assert!(err.meta.logs.iter().any(|l| l.contains("WrongKeeper")), "logs: {:?}", err.meta.logs);
    assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, 0);
    assert_eq!(read_pool(&s.svm, &s.pool).total_quotes, 0);
    assert_eq!(token_amount_of(&s.svm, &merchant_ta), 10_000_000);
    assert!(s.svm.get_account(&quote_pda(&s.program_id, &merchant.pubkey(), 1)).is_none());
}

#[test]
fn test_issue_quote_uses_mint_decimals_for_raw_token_amount() {
    for (decimals, expected_tokens) in [(6u8, 1_000_000u64), (9u8, 1_000_000_000u64)] {
        let mut s = setup_with_decimals(10_000_000_000, decimals);
        let (merchant, merchant_ta) = make_merchant(&mut s.svm, &s.mint, 10_000_000_000);
        // 100 NGN, stored in micro-NGN, at 100 NGN per whole token is one
        // token: 1e6 raw units for USDC, 1e9 for WSOL.
        let ix = issue_ix(&s, &merchant, merchant_ta, 1, 100_000_000, 100_000_000, 200, 250, 3600);
        send(&mut s.svm, ix, &merchant, &[&s.keeper]).expect("decimal-aware quote succeeds");
        let quote = read_quote(&s.svm, &quote_pda(&s.program_id, &merchant.pubkey(), 1));
        assert_eq!(quote.token_amount, expected_tokens);
        assert_eq!(quote.premium_amount, expected_tokens / 40);
        assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, expected_tokens / 10);
        assert_eq!(token_amount_of(&s.svm, &merchant_ta), 10_000_000_000 - expected_tokens / 40);
    }
}

#[test]
fn test_issue_quote_rejects_unrepresentable_mint_decimals() {
    let mut s = setup_with_decimals(1_000_000, 255);
    let (merchant, merchant_ta) = make_merchant(&mut s.svm, &s.mint, 10_000_000);
    let ix = issue_ix(&s, &merchant, merchant_ta, 1, NOTIONAL, RATE_SOL_NGN, 200, 250, 3600);
    let err = send(&mut s.svm, ix, &merchant, &[&s.keeper]).expect_err("overflow must fail");
    assert!(err.meta.logs.iter().any(|l| l.contains("MathOverflow")), "logs: {:?}", err.meta.logs);
    assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, 0);
}
