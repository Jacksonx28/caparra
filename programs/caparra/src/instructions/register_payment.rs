use anchor_lang::prelude::*;

use crate::{
    constants::*,
    error::CaparraError,
    state::{QuoteRecord, QuoteState},
};

#[derive(Accounts)]
pub struct RegisterPayment<'info> {
    /// Anyone may register an observed payment; in practice this is the
    /// buyer's checkout flow or the keeper, which watches for the buyer's
    /// transfer and registers it so the merchant never files anything
    /// (KEEPER.md). The registrar only attests that the transfer happened;
    /// the binding checks in the handler are what the program enforces.
    pub registrar: Signer<'info>,

    #[account(
        mut,
        seeds = [QUOTE_SEED, quote.merchant.as_ref(), quote.quote_id.to_le_bytes().as_ref()],
        bump = quote.bump
    )]
    pub quote: Account<'info, QuoteRecord>,
}

/// Bind a buyer payment to an open quote.
///
/// The payment itself is a plain buyer-to-merchant token transfer in the
/// quote's mint (Solana Pay, outside this program). Registration records who
/// paid, how much, and the payment transaction reference, and moves the
/// quote to Paid. The program enforces the binding: the quote must still be
/// Open and the paid amount must equal the quote's token_amount exactly, so
/// a payment observed for the wrong amount or the wrong quote can never be
/// registered against it.
pub fn handle_register_payment(
    ctx: Context<RegisterPayment>,
    buyer: Pubkey,
    amount_paid: u64,
    payment_tx: [u8; 64],
) -> Result<()> {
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
        amount_paid == quote.token_amount,
        CaparraError::PaymentMismatch
    );
    require!(buyer != Pubkey::default(), CaparraError::PaymentMismatch);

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
