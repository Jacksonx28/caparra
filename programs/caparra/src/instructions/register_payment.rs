use anchor_lang::prelude::*;

use crate::{
    constants::*,
    error::CaparraError,
    state::{Pool, QuoteRecord, QuoteState},
};

#[derive(Accounts)]
pub struct RegisterPayment<'info> {
    /// The pool's trusted payment verifier. It must verify the successful
    /// transfer and its unique quote reference offchain before signing.
    pub registrar: Signer<'info>,

    #[account(
        seeds = [POOL_SEED, pool.mint.as_ref()],
        bump = pool.bump
    )]
    pub pool: Account<'info, Pool>,

    #[account(
        mut,
        seeds = [QUOTE_SEED, quote.merchant.as_ref(), quote.quote_id.to_le_bytes().as_ref()],
        bump = quote.bump,
        constraint = quote.pool == pool.key() @ CaparraError::PaymentMismatch,
        constraint = quote.mint == pool.mint @ CaparraError::PaymentMismatch
    )]
    pub quote: Account<'info, QuoteRecord>,
}

/// Bind a buyer payment to an open quote.
///
/// The payment itself is a plain buyer-to-merchant token transfer in the
/// quote's mint (Solana Pay, outside this program). Registration records who
/// paid, how much, and the payment transaction reference, and moves the
/// quote to Paid. The program authenticates the verifier, enforces the open
/// payment window and exact amount, and prevents a second registration.
/// Transaction authenticity and cross-quote reference binding are trusted
/// verifier responsibilities; a signature alone is not an onchain proof.
pub fn handle_register_payment(
    ctx: Context<RegisterPayment>,
    buyer: Pubkey,
    amount_paid: u64,
    payment_tx: [u8; 64],
) -> Result<()> {
    require_keys_eq!(
        ctx.accounts.registrar.key(),
        ctx.accounts.pool.keeper,
        CaparraError::WrongKeeper
    );

    let quote = &mut ctx.accounts.quote;

    match quote.state {
        QuoteState::Open => {}
        QuoteState::Settled | QuoteState::Closed => {
            return err!(CaparraError::AlreadySettled)
        }
        // Already paid (or held): a second registration cannot match an
        // open quote, so it is a payment mismatch.
        QuoteState::Paid | QuoteState::Held => {
            return err!(CaparraError::PaymentMismatch)
        }
    }

    require!(
        Clock::get()?.unix_timestamp < quote.window_end,
        CaparraError::WindowClosed
    );
    require!(!quote.payment_registered, CaparraError::PaymentMismatch);
    require!(
        amount_paid == quote.token_amount,
        CaparraError::PaymentMismatch
    );
    require!(buyer != Pubkey::default(), CaparraError::PaymentMismatch);
    require!(payment_tx != [0u8; 64], CaparraError::PaymentMismatch);

    quote.buyer = buyer;
    quote.payment_tx = payment_tx;
    quote.payment_registered = true;
    quote.state = QuoteState::Paid;

    msg!(
        "Payment registered for quote {}: buyer {} paid {} units of mint {}",
        quote.quote_id,
        buyer,
        amount_paid,
        quote.mint
    );
    Ok(())
}
