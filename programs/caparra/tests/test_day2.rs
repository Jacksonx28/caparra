//! Day 2 tests: register_payment, auto_payout and expire_quote.
//! Covers PROGRAM_WORKLIST.md tests 2 to 7 plus the Day 2 done-state cases:
//! full lifecycle with exact payout maths, no-breach close-out, payout
//! before window close, non-keeper payout, double payout, the 10 percent
//! slip cap, gate exposure released after settlement, and unpaid expiry.

use std::str::FromStr;

use {
    anchor_lang::{
        prelude::Pubkey,
        solana_program::{clock::Clock, instruction::Instruction, system_program},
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

fn mint_data(decimals: u8) -> Vec<u8> {
    let mut data = vec![0u8; 82];
    data[44] = decimals;
    data[45] = 1;
    data
}

fn token_account_data(mint: &Pubkey, owner: &Pubkey, amount: u64) -> Vec<u8> {
    let mut data = vec![0u8; 165];
    data[0..32].copy_from_slice(mint.as_ref());
    data[32..64].copy_from_slice(owner.as_ref());
    data[64..72].copy_from_slice(&amount.to_le_bytes());
    data[108] = 1;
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

/// Move the LiteSVM clock to an absolute unix timestamp.
fn set_clock(svm: &mut LiteSVM, unix_timestamp: i64) {
    let mut clock: Clock = svm.get_sysvar();
    clock.unix_timestamp = unix_timestamp;
    svm.set_sysvar(&clock);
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
    // LiteSVM's blockhash does not advance on its own, so a repeated
    // identical instruction would collide with the first one's signature
    // and be rejected as already processed. Expire it so every send here
    // is a genuinely new transaction.
    svm.expire_blockhash();
    let blockhash = svm.latest_blockhash();
    let msg = Message::new_with_blockhash(&[ix], Some(&payer.pubkey()), &blockhash);
    let mut signers: Vec<&Keypair> = vec![payer];
    signers.extend_from_slice(extra_signers);
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), &signers).unwrap();
    svm.send_transaction(tx).map(|_| ())
}

/// All tests start their clocks here so window maths is deterministic.
const T0: i64 = 1_700_000_000;
const WINDOW: i64 = 3600;

fn setup(vault_funding: u64) -> Setup {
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
    // The keeper signs register_payment, auto_payout and expire_quote, so
    // it needs lamports for fees.
    svm.airdrop(&keeper.pubkey(), 5_000_000_000).unwrap();
    set_clock(&mut svm, T0);

    svm.set_account(
        mint,
        Account {
            lamports: 10_000_000,
            data: mint_data(6),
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

fn make_wallet_with_tokens(
    svm: &mut LiteSVM,
    mint: &Pubkey,
    balance: u64,
) -> (Keypair, Pubkey) {
    let wallet = Keypair::new();
    let token_account = Keypair::new().pubkey();
    svm.airdrop(&wallet.pubkey(), 5_000_000_000).unwrap();
    svm.set_account(
        token_account,
        Account {
            lamports: 10_000_000,
            data: token_account_data(mint, &wallet.pubkey(), balance),
            owner: token_program_id(),
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
    (wallet, token_account)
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
    let quote = quote_pda(&s.program_id, &merchant.pubkey(), quote_id);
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

fn register_ix(
    s: &Setup,
    merchant: &Pubkey,
    quote_id: u64,
    buyer: Pubkey,
    amount_paid: u64,
) -> Instruction {
    let quote = quote_pda(&s.program_id, merchant, quote_id);
    Instruction::new_with_bytes(
        s.program_id,
        &caparra::instruction::RegisterPayment {
            buyer,
            amount_paid,
            payment_tx: [9u8; 64],
        }
        .data(),
        caparra::accounts::RegisterPayment {
            registrar: s.keeper.pubkey(),
            pool: s.pool,
            quote,
        }
        .to_account_metas(None),
    )
}

fn payout_ix(
    s: &Setup,
    merchant: &Pubkey,
    merchant_token_account: Pubkey,
    quote_id: u64,
    settlement_rate_scaled: u64,
) -> Instruction {
    let quote = quote_pda(&s.program_id, merchant, quote_id);
    Instruction::new_with_bytes(
        s.program_id,
        &caparra::instruction::AutoPayout {
            settlement_rate_scaled,
            settlement_snapshot_hash: [3u8; 32],
        }
        .data(),
        caparra::accounts::AutoPayout {
            keeper: s.keeper.pubkey(),
            pool: s.pool,
            mint: s.mint,
            quote,
            vault: s.vault,
            merchant_token_account,
            token_program: token_program_id(),
        }
        .to_account_metas(None),
    )
}

fn expire_ix(s: &Setup, merchant: &Pubkey, quote_id: u64) -> Instruction {
    let quote = quote_pda(&s.program_id, merchant, quote_id);
    Instruction::new_with_bytes(
        s.program_id,
        &caparra::instruction::ExpireQuote {}.data(),
        caparra::accounts::ExpireQuote {
            caller: s.keeper.pubkey(),
            pool: s.pool,
            quote,
        }
        .to_account_metas(None),
    )
}

fn assert_error(
    res: Result<(), litesvm::types::FailedTransactionMetadata>,
    expected: &str,
) {
    let err = res.expect_err(&format!("expected failure with {expected}"));
    assert!(
        err.meta.logs.iter().any(|l| l.contains(expected)),
        "expected {expected} in logs, got: {:?}",
        err.meta.logs
    );
}

// Fixture: 100 NGN per token (scaled by 1e6). Notional 100,000 micro-NGN
// gives 1,000 raw units of this six-decimal mint; premium at 250 bps is 25,
// worst case is 100.
// Band 200 bps: floor rate 98,000,000. Slip cap rate: 90,000,000.
const RATE: u64 = 100_000_000;
const NOTIONAL: u64 = 100_000;
const TOKEN_AMOUNT: u64 = 1_000;
const PREMIUM: u64 = 25;
const WORST_CASE: u64 = 100;
const FLOOR_RATE: u64 = 98_000_000;

/// Issue the standard fixture quote and return its address.
fn issue_fixture(s: &mut Setup, merchant: &Keypair, merchant_ta: Pubkey, quote_id: u64) -> Pubkey {
    let ix = issue_ix(
        s,
        merchant,
        merchant_ta,
        quote_id,
        NOTIONAL,
        RATE,
        200,
        250,
        WINDOW,
    );
    send(&mut s.svm, ix, merchant, &[&s.keeper]).expect("fixture issue_quote should succeed");
    quote_pda(&s.program_id, &merchant.pubkey(), quote_id)
}

/// Issue and pay the standard fixture quote.
fn paid_fixture(s: &mut Setup, merchant: &Keypair, merchant_ta: Pubkey, quote_id: u64) -> Pubkey {
    let quote_addr = issue_fixture(s, merchant, merchant_ta, quote_id);
    let buyer = Keypair::new().pubkey();
    let ix = register_ix(s, &merchant.pubkey(), quote_id, buyer, TOKEN_AMOUNT);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("fixture register_payment should succeed");
    quote_addr
}

#[test]
fn test_register_payment_success() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);
    let quote_addr = issue_fixture(&mut s, &merchant, merchant_ta, 1);

    let buyer = Keypair::new().pubkey();
    let ix = register_ix(&s, &merchant.pubkey(), 1, buyer, TOKEN_AMOUNT);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("register_payment should succeed");

    let quote = read_quote(&s.svm, &quote_addr);
    assert_eq!(quote.state, caparra::state::QuoteState::Paid);
    assert_eq!(quote.buyer, buyer);
    assert!(quote.payment_registered);
    assert_eq!(quote.payment_tx, [9u8; 64]);
    // Exposure is still reserved until settlement.
    assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, WORST_CASE);
}

#[test]
fn test_register_payment_mismatch() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);
    let quote_addr = issue_fixture(&mut s, &merchant, merchant_ta, 1);
    let buyer = Keypair::new().pubkey();

    // Worklist test 2: a mismatched amount fails with PaymentMismatch and
    // leaves the quote untouched.
    let ix = register_ix(&s, &merchant.pubkey(), 1, buyer, TOKEN_AMOUNT - 1);
    let res = send(&mut s.svm, ix, &s.keeper, &[]);
    assert_error(res, "PaymentMismatch");
    let quote = read_quote(&s.svm, &quote_addr);
    assert_eq!(quote.state, caparra::state::QuoteState::Open);
    assert!(!quote.payment_registered);
    assert_eq!(quote.buyer, Pubkey::default());

    // The exact amount succeeds, and a second registration then fails.
    let ix = register_ix(&s, &merchant.pubkey(), 1, buyer, TOKEN_AMOUNT);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("exact amount should succeed");
    let ix = register_ix(&s, &merchant.pubkey(), 1, buyer, TOKEN_AMOUNT);
    let res = send(&mut s.svm, ix, &s.keeper, &[]);
    assert_error(res, "PaymentMismatch");
    assert_eq!(
        read_quote(&s.svm, &quote_addr).state,
        caparra::state::QuoteState::Paid
    );
}

#[test]
fn test_register_payment_requires_the_pool_verifier() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);
    let quote_addr = issue_fixture(&mut s, &merchant, merchant_ta, 1);
    let buyer = Keypair::new().pubkey();
    let mut ix = register_ix(&s, &merchant.pubkey(), 1, buyer, TOKEN_AMOUNT);
    // Neither the merchant nor the pool administrator may register a
    // claimed transfer without the configured keeper's signature.
    ix.accounts[0].pubkey = s.authority.pubkey();
    assert_error(send(&mut s.svm, ix, &s.authority, &[]), "WrongKeeper");
    let quote = read_quote(&s.svm, &quote_addr);
    assert_eq!(quote.state, caparra::state::QuoteState::Open);
    assert!(!quote.payment_registered);
    assert_eq!(quote.payment_tx, [0u8; 64]);
    assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, WORST_CASE);
}

#[test]
fn test_register_payment_rejects_empty_evidence_and_buyer() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);
    let quote_addr = issue_fixture(&mut s, &merchant, merchant_ta, 1);
    for (buyer, payment_tx) in [(Pubkey::default(), [9u8; 64]), (Keypair::new().pubkey(), [0u8; 64])] {
        let mut ix = register_ix(&s, &merchant.pubkey(), 1, buyer, TOKEN_AMOUNT);
        ix.data = caparra::instruction::RegisterPayment { buyer, amount_paid: TOKEN_AMOUNT, payment_tx }.data();
        assert_error(send(&mut s.svm, ix, &s.keeper, &[]), "PaymentMismatch");
        assert_eq!(read_quote(&s.svm, &quote_addr).state, caparra::state::QuoteState::Open);
    }
}

#[test]
fn test_registration_window_boundary_and_expired_quote() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);
    let q1 = issue_fixture(&mut s, &merchant, merchant_ta, 1);
    let q2 = issue_fixture(&mut s, &merchant, merchant_ta, 2);
    let buyer = Keypair::new().pubkey();

    set_clock(&mut s.svm, T0 + WINDOW - 1);
    let ix = register_ix(&s, &merchant.pubkey(), 1, buyer, TOKEN_AMOUNT);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("registration before window close succeeds");
    assert_eq!(read_quote(&s.svm, &q1).state, caparra::state::QuoteState::Paid);

    for timestamp in [T0 + WINDOW, T0 + WINDOW + 1] {
        set_clock(&mut s.svm, timestamp);
        let ix = register_ix(&s, &merchant.pubkey(), 2, buyer, TOKEN_AMOUNT);
        assert_error(send(&mut s.svm, ix, &s.keeper, &[]), "WindowClosed");
        assert_eq!(read_quote(&s.svm, &q2).state, caparra::state::QuoteState::Open);
        assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, 2 * WORST_CASE);
    }

    let ix = expire_ix(&s, &merchant.pubkey(), 2);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("unregistered quote expires");
    let ix = register_ix(&s, &merchant.pubkey(), 2, buyer, TOKEN_AMOUNT);
    assert_error(send(&mut s.svm, ix, &s.keeper, &[]), "AlreadySettled");
    assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, WORST_CASE);
}

#[test]
fn test_registration_rejects_a_different_pool() {
    let mut s = setup(1_000_000);
    let other = setup(1_000_000);
    s.svm.set_account(other.pool, other.svm.get_account(&other.pool).unwrap()).unwrap();
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);
    let quote_addr = issue_fixture(&mut s, &merchant, merchant_ta, 1);
    let mut ix = register_ix(&s, &merchant.pubkey(), 1, Keypair::new().pubkey(), TOKEN_AMOUNT);
    ix.accounts[1].pubkey = other.pool;
    assert_error(send(&mut s.svm, ix, &s.keeper, &[]), "PaymentMismatch");
    assert_eq!(read_quote(&s.svm, &quote_addr).state, caparra::state::QuoteState::Open);
}

#[test]
fn test_full_lifecycle_breach_payout_exact_maths() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);
    let quote_addr = paid_fixture(&mut s, &merchant, merchant_ta, 1);

    // Settlement 95 NGN per token: below the 98 floor, above the 90 cap.
    // shortfall per token = 3,000,000 (scaled); payout = 1,000 x 3,000,000 /
    // 95,000,000 = 31 (integer division of 31.57...).
    set_clock(&mut s.svm, T0 + WINDOW);
    let merchant_before = token_amount_of(&s.svm, &merchant_ta);
    let ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 1, 95_000_000);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("auto_payout should succeed");

    assert_eq!(token_amount_of(&s.svm, &merchant_ta), merchant_before + 31);
    assert_eq!(token_amount_of(&s.svm, &s.vault), 1_000_000 + PREMIUM - 31);

    let quote = read_quote(&s.svm, &quote_addr);
    assert_eq!(quote.state, caparra::state::QuoteState::Settled);
    assert_eq!(quote.settlement_rate_scaled, 95_000_000);
    assert_eq!(quote.settlement_snapshot_hash, [3u8; 32]);

    let pool = read_pool(&s.svm, &s.pool);
    assert_eq!(pool.total_paid_out, 31);
    assert_eq!(pool.open_exposure, 0);
}

#[test]
fn test_no_breach_closeout_pays_zero() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);

    // Worklist test 3: settlement inside the band pays zero and closes.
    let q1 = paid_fixture(&mut s, &merchant, merchant_ta, 1);
    // Settlement exactly at the floor also pays zero (at or above floor).
    let q2 = paid_fixture(&mut s, &merchant, merchant_ta, 2);
    assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, 2 * WORST_CASE);

    set_clock(&mut s.svm, T0 + WINDOW + 1);
    let merchant_before = token_amount_of(&s.svm, &merchant_ta);

    let ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 1, 99_000_000);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("inside-band settlement should succeed");
    let ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 2, FLOOR_RATE);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("at-floor settlement should succeed");

    assert_eq!(token_amount_of(&s.svm, &merchant_ta), merchant_before);
    assert_eq!(token_amount_of(&s.svm, &s.vault), 1_000_000 + 2 * PREMIUM);
    assert_eq!(read_quote(&s.svm, &q1).state, caparra::state::QuoteState::Closed);
    assert_eq!(read_quote(&s.svm, &q2).state, caparra::state::QuoteState::Closed);
    let pool = read_pool(&s.svm, &s.pool);
    assert_eq!(pool.total_paid_out, 0);
    assert_eq!(pool.open_exposure, 0);
}

#[test]
fn test_payout_before_window_close_rejected() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);
    let quote_addr = paid_fixture(&mut s, &merchant, merchant_ta, 1);

    // Clock is still at T0; the window ends at T0 + WINDOW.
    let ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 1, 95_000_000);
    let res = send(&mut s.svm, ix, &s.keeper, &[]);
    assert_error(res, "WindowNotClosed");
    assert_eq!(
        read_quote(&s.svm, &quote_addr).state,
        caparra::state::QuoteState::Paid
    );
}

#[test]
fn test_wrong_keeper_rejected() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);
    let quote_addr = paid_fixture(&mut s, &merchant, merchant_ta, 1);

    // Worklist test 7: anyone other than the recorded keeper fails, even
    // the pool authority, and nothing moves.
    set_clock(&mut s.svm, T0 + WINDOW);
    let mut ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 1, 95_000_000);
    ix.accounts[0].pubkey = s.authority.pubkey(); // keeper account slot
    let res = send(&mut s.svm, ix, &s.authority, &[]);
    assert_error(res, "WrongKeeper");
    assert_eq!(
        read_quote(&s.svm, &quote_addr).state,
        caparra::state::QuoteState::Paid
    );
    assert_eq!(token_amount_of(&s.svm, &s.vault), 1_000_000 + PREMIUM);
}

#[test]
fn test_double_payout_rejected() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);

    // Worklist test 6: a second auto_payout fails on a Settled quote...
    let q1 = paid_fixture(&mut s, &merchant, merchant_ta, 1);
    // ...and on a Closed (no-breach) quote.
    let q2 = paid_fixture(&mut s, &merchant, merchant_ta, 2);

    set_clock(&mut s.svm, T0 + WINDOW);
    let ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 1, 95_000_000);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("first payout should succeed");
    let ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 2, 99_000_000);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("first close-out should succeed");
    assert_eq!(read_quote(&s.svm, &q1).state, caparra::state::QuoteState::Settled);
    assert_eq!(read_quote(&s.svm, &q2).state, caparra::state::QuoteState::Closed);

    let ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 1, 95_000_000);
    let res = send(&mut s.svm, ix, &s.keeper, &[]);
    assert_error(res, "AlreadySettled");
    let ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 2, 95_000_000);
    let res = send(&mut s.svm, ix, &s.keeper, &[]);
    assert_error(res, "AlreadySettled");

    // Exactly one payout happened across both quotes.
    assert_eq!(read_pool(&s.svm, &s.pool).total_paid_out, 31);
}

#[test]
fn test_cap_case_pays_at_cap_not_beyond() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);
    let quote_addr = paid_fixture(&mut s, &merchant, merchant_ta, 1);

    // Worklist test 5: settlement 80 NGN per token is below the 90 cap
    // rate. Covered rate floors at 90,000,000: shortfall per token =
    // 98,000,000 - 90,000,000 = 8,000,000; payout = 1,000 x 8,000,000 /
    // 90,000,000 = 88. An uncapped computation would pay
    // 1,000 x 18,000,000 / 80,000,000 = 225, more than double.
    set_clock(&mut s.svm, T0 + WINDOW);
    let merchant_before = token_amount_of(&s.svm, &merchant_ta);
    let ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 1, 80_000_000);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("cap-case payout should succeed");

    assert_eq!(token_amount_of(&s.svm, &merchant_ta), merchant_before + 88);
    let quote = read_quote(&s.svm, &quote_addr);
    assert_eq!(quote.state, caparra::state::QuoteState::Settled);
    assert_eq!(quote.settlement_rate_scaled, 80_000_000);
    let pool = read_pool(&s.svm, &s.pool);
    assert_eq!(pool.total_paid_out, 88);
    assert!(pool.total_paid_out <= WORST_CASE);
    assert_eq!(pool.open_exposure, 0);
}

#[test]
fn test_tight_band_payout_never_exceeds_reserved_exposure() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);
    let ix = issue_ix(&s, &merchant, merchant_ta, 1, NOTIONAL, RATE, 10, 250, WINDOW);
    send(&mut s.svm, ix, &merchant, &[&s.keeper]).expect("tight-band issue succeeds");
    let ix = register_ix(&s, &merchant.pubkey(), 1, Keypair::new().pubkey(), TOKEN_AMOUNT);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("registration succeeds");
    set_clock(&mut s.svm, T0 + WINDOW);
    let before = token_amount_of(&s.svm, &merchant_ta);
    // At this band, the rate-cap formula would owe 110 raw units, while
    // underwriting reserved 100. The independent token cap must apply.
    let ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 1, 1);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("extreme decline settles at token cap");
    assert_eq!(token_amount_of(&s.svm, &merchant_ta), before + WORST_CASE);
    assert_eq!(read_pool(&s.svm, &s.pool).total_paid_out, WORST_CASE);
    assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, 0);
}

#[test]
fn test_payout_rejects_wrong_recipient_and_mint() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);
    let quote_addr = paid_fixture(&mut s, &merchant, merchant_ta, 1);
    let (_, wrong_owner_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 0);
    let (_, wrong_mint_ta) = make_wallet_with_tokens(&mut s.svm, &Keypair::new().pubkey(), 0);
    // Keep the merchant owner correct so this case isolates the mint
    // constraint rather than failing the ownership check first.
    let mut wrong_mint_account = s.svm.get_account(&wrong_mint_ta).unwrap();
    wrong_mint_account.data[32..64].copy_from_slice(merchant.pubkey().as_ref());
    s.svm.set_account(wrong_mint_ta, wrong_mint_account).unwrap();
    set_clock(&mut s.svm, T0 + WINDOW);
    let ix = payout_ix(&s, &merchant.pubkey(), wrong_owner_ta, 1, 95_000_000);
    assert_error(send(&mut s.svm, ix, &s.keeper, &[]), "PaymentMismatch");
    let ix = payout_ix(&s, &merchant.pubkey(), wrong_mint_ta, 1, 95_000_000);
    assert_error(send(&mut s.svm, ix, &s.keeper, &[]), "ConstraintTokenMint");
    assert_eq!(read_quote(&s.svm, &quote_addr).state, caparra::state::QuoteState::Paid);
    assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, WORST_CASE);
}

#[test]
fn test_failed_token_transfer_preserves_quote_and_reservation_for_retry() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);
    let quote_addr = paid_fixture(&mut s, &merchant, merchant_ta, 1);
    set_clock(&mut s.svm, T0 + WINDOW);
    let before = token_amount_of(&s.svm, &merchant_ta);
    set_token_balance(&mut s.svm, &s.vault, 0);
    let ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 1, 95_000_000);
    assert!(send(&mut s.svm, ix, &s.keeper, &[]).is_err(), "empty vault must fail atomically");
    let quote = read_quote(&s.svm, &quote_addr);
    assert_eq!(quote.state, caparra::state::QuoteState::Paid);
    assert_eq!(quote.settlement_rate_scaled, 0);
    assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, WORST_CASE);
    assert_eq!(read_pool(&s.svm, &s.pool).total_paid_out, 0);
    assert_eq!(token_amount_of(&s.svm, &merchant_ta), before);
    set_token_balance(&mut s.svm, &s.vault, 1_000_000);
    let ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 1, 95_000_000);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("funded retry succeeds once");
    assert_eq!(token_amount_of(&s.svm, &merchant_ta), before + 31);
    assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, 0);
}

#[test]
fn test_paid_quote_cannot_expire_or_release_exposure_early() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);
    let quote_addr = paid_fixture(&mut s, &merchant, merchant_ta, 1);
    set_clock(&mut s.svm, T0 + WINDOW);
    let ix = expire_ix(&s, &merchant.pubkey(), 1);
    assert_error(send(&mut s.svm, ix, &s.keeper, &[]), "QuoteNotOpen");
    assert_eq!(read_quote(&s.svm, &quote_addr).state, caparra::state::QuoteState::Paid);
    assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, WORST_CASE);
}

#[test]
fn test_gate_exposure_released_after_settlement() {
    // Vault 200: gate limit 160. Quote 1 reserves 100; quote 2 would take
    // exposure to 200 and fails. After quote 1 settles, its exposure is
    // released and the same quote 2 succeeds.
    let mut s = setup(200);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);

    let q1 = paid_fixture(&mut s, &merchant, merchant_ta, 1);
    let ix = issue_ix(&s, &merchant, merchant_ta, 2, NOTIONAL, RATE, 200, 250, WINDOW);
    let res = send(&mut s.svm, ix, &merchant, &[&s.keeper]);
    assert_error(res, "GateExceeded");

    set_clock(&mut s.svm, T0 + WINDOW);
    let ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 1, 95_000_000);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("settlement should succeed");
    assert_eq!(read_quote(&s.svm, &q1).state, caparra::state::QuoteState::Settled);
    assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, 0);

    let ix = issue_ix(&s, &merchant, merchant_ta, 2, NOTIONAL, RATE, 200, 250, WINDOW);
    send(&mut s.svm, ix, &merchant, &[&s.keeper]).expect("quote 2 should now pass the gate");
    let pool = read_pool(&s.svm, &s.pool);
    assert_eq!(pool.open_exposure, WORST_CASE);
    assert_eq!(pool.total_quotes, 2);
}

#[test]
fn test_expire_unpaid_quote() {
    let mut s = setup(1_000_000);
    let (merchant, merchant_ta) = make_wallet_with_tokens(&mut s.svm, &s.mint, 10_000_000);
    let quote_addr = issue_fixture(&mut s, &merchant, merchant_ta, 1);
    assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, WORST_CASE);

    // Expiry before the window ends is rejected.
    let ix = expire_ix(&s, &merchant.pubkey(), 1);
    let res = send(&mut s.svm, ix, &s.keeper, &[]);
    assert_error(res, "WindowNotClosed");

    set_clock(&mut s.svm, T0 + WINDOW);

    // auto_payout on a quote with no registered payment fails with NotPaid.
    let ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 1, 95_000_000);
    let res = send(&mut s.svm, ix, &s.keeper, &[]);
    assert_error(res, "NotPaid");

    // Expiry closes it, releases the exposure, and no payout can ever be
    // made on it afterwards.
    let ix = expire_ix(&s, &merchant.pubkey(), 1);
    send(&mut s.svm, ix, &s.keeper, &[]).expect("expire_quote should succeed");
    let quote = read_quote(&s.svm, &quote_addr);
    assert_eq!(quote.state, caparra::state::QuoteState::Closed);
    assert!(!quote.payment_registered);
    assert_eq!(read_pool(&s.svm, &s.pool).open_exposure, 0);
    assert_eq!(token_amount_of(&s.svm, &s.vault), 1_000_000 + PREMIUM);

    let ix = payout_ix(&s, &merchant.pubkey(), merchant_ta, 1, 95_000_000);
    let res = send(&mut s.svm, ix, &s.keeper, &[]);
    assert_error(res, "AlreadySettled");
    let ix = expire_ix(&s, &merchant.pubkey(), 1);
    let res = send(&mut s.svm, ix, &s.keeper, &[]);
    assert_error(res, "AlreadySettled");
}
