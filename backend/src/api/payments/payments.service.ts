// The rules for paying through Deckflip.
// Data flow: payments.controller.ts -> here (who may do what) -> payments.repo.ts and integrations/stripe-connect.ts
//
// The rules:
//   - A seller connects a Stripe account once (Integrations screen). Stripe collects their identity and bank details
//   - After a seller accepts an offer, the buyer can pay that amount, and only that amount, on Stripe's page
//   - The money goes straight to the seller's Stripe account. Deckflip keeps PLATFORM_FEE_PERCENT of it, 0 unless set
//   - A payment counts as paid when Stripe says so (the webhook, or the buyer coming back to the page), never because
//     the browser says it
//
// Throws PaymentError for anything the user can act on. Anything else is a bug or a database failure (the controller answers 500)
import Stripe from 'stripe';
import { config } from '../../core/config.ts';
import { logger } from '../../core/logger.ts';
import {
  can_receive_payments, create_checkout_session, create_dashboard_link, create_onboarding_link, create_seller_account,
  MIN_CHARGE_CENTS, retrieve_checkout_session, stripe_configured,
} from '../../integrations/stripe-connect.ts';
import { db_get_offer } from '../offers/offers.repo.ts';
import {
  db_create_payment, db_end_payment, db_end_payment_by_session, db_get_account, db_get_contact, db_get_payment_by_session,
  db_get_pending_payment, db_has_paid_payment, db_mark_paid, db_save_account, db_set_account_ready, db_set_payment_session,
} from './payments.repo.ts';

const log = logger('payments');

// Postgres's code for a unique violation: here, payments_one_pending or payments_one_paid
const UNIQUE_VIOLATION = '23505';

export class PaymentError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'PaymentError';
    this.status = status;
  }
}

function require_stripe(): void {
  if (!stripe_configured()) throw new PaymentError(503, 'Payments are not set up on this server yet.');
}

// Stripe refused or was unreachable. The user can only try again, so say that and log what Stripe said
function stripe_failed(what: string, err: unknown): PaymentError {
  log.error(`Stripe failed to ${what}`, err);
  if (err instanceof Stripe.errors.StripeError) return new PaymentError(502, `Stripe could not ${what}. Try again in a moment.`);
  throw err;
}

//-----------------
// The seller's side: connecting a Stripe account
//-----------------

export interface AccountStatus {
  available: boolean;    // This server has Stripe keys
  connected: boolean;    // The seller started setting up an account
  ready: boolean;        // Stripe will accept money for them
  feePercent: number;    // What Deckflip keeps of each sale
}

export async function get_account_status(userId: number): Promise<AccountStatus> {
  const feePercent = config.platformFeePercent;
  if (!stripe_configured()) return { available: false, connected: false, ready: false, feePercent };

  const account = await db_get_account(userId);
  if (!account) return { available: true, connected: false, ready: false, feePercent };
  if (account.ready) return { available: true, connected: true, ready: true, feePercent };

  // Not ready the last time we looked. The seller may have just finished Stripe's form, so ask Stripe again
  try {
    const ready = await can_receive_payments(account.stripeAccountId);
    if (ready) await db_set_account_ready(userId, true);
    return { available: true, connected: true, ready, feePercent };
  }
  catch (err) {
    log.error('Could not check the seller account with Stripe', err);
    return { available: true, connected: true, ready: false, feePercent };
  }
}

// The address of Stripe's sign-up form for this seller, making their account first if this is their first time
export async function start_onboarding(userId: number): Promise<string> {
  require_stripe();
  try {
    let account = await db_get_account(userId);
    if (!account) {
      const contact = await db_get_contact(userId);
      if (!contact) throw new PaymentError(404, 'User not found.');
      const stripeAccountId = await create_seller_account(contact);
      account = await db_save_account(userId, stripeAccountId);
      log.info('Seller payment account created', { userId, stripeAccountId: account.stripeAccountId });
    }
    return await create_onboarding_link(account.stripeAccountId);
  }
  catch (err) {
    if (err instanceof PaymentError) throw err;
    throw stripe_failed('open the sign-up form', err);
  }
}

// The address of the seller's Stripe dashboard, where they see payouts and change their bank account
export async function open_dashboard(userId: number): Promise<string> {
  require_stripe();
  const account = await db_get_account(userId);
  if (!account) throw new PaymentError(409, 'Set up payments first.');
  try {
    return await create_dashboard_link(account.stripeAccountId);
  }
  catch (err) {
    throw stripe_failed('open your dashboard', err);
  }
}

//-----------------
// The buyer's side: paying an accepted offer
//-----------------

export interface PaymentSummary {
  status: 'pending' | 'paid';
  amount: number;       // Dollars
  paidAt: Date | null;
}

// What Stripe's Checkout page shows the buyer
function checkout_title(card: { cardName: string; printing: string }): string {
  return `${card.cardName} (${card.printing})`.slice(0, 250);
}

// The part of a sale Deckflip keeps, in cents
function fee_for(amountCents: number): number {
  const fee = Math.round(amountCents * config.platformFeePercent / 100);
  return Math.min(fee, amountCents - 1);
}

/*
 * The address of Stripe's payment page for an accepted offer, for the buyer to open.
 * The amount is the accepted offer's, read here from the database. Nothing about the price comes from the browser.
 *
 * @param {number} offerId The accepted offer, which is the newest in its negotiation
 */
export async function start_checkout(buyerId: number, offerId: number): Promise<string> {
  require_stripe();
  const offer = await db_get_offer(offerId);
  if (!offer || offer.buyerId !== buyerId) throw new PaymentError(404, 'Offer not found.');
  if (offer.status !== 'accepted') throw new PaymentError(409, 'You can pay once the seller accepts your offer.');

  const amountCents = Math.round(offer.amount * 100);
  if (amountCents < MIN_CHARGE_CENTS) throw new PaymentError(400, 'Card payments start at $0.50. Agree on a higher price, or pay another way.');
  if (await db_has_paid_payment(offerId)) throw new PaymentError(409, 'This offer is already paid.');

  const account = await db_get_account(offer.sellerId);
  if (!account) throw new PaymentError(409, `${offer.sellerUsername} hasn't set up payments. Ask them for another way to pay in the chat.`);
  try {
    // Asked every time, not just when the seller connected: an account can be restricted later
    if (!await can_receive_payments(account.stripeAccountId)) {
      await db_set_account_ready(offer.sellerId, false);
      throw new PaymentError(409, `${offer.sellerUsername} hasn't finished setting up payments. Ask them for another way to pay in the chat.`);
    }
  }
  catch (err) {
    if (err instanceof PaymentError) throw err;
    throw stripe_failed('check the seller\'s account', err);
  }

  // A payment page may already be open for this offer. Hand it back instead of opening a second one, unless Stripe says it's over
  const waiting = await db_get_pending_payment(offerId);
  if (waiting?.stripeSessionId) {
    try {
      const session = await retrieve_checkout_session(waiting.stripeSessionId);
      if (session.status === 'open' && session.url) return session.url;
      if (session.status === 'complete') {
        // Paid, and the webhook hasn't got here yet. Settle it now, and don't take a second payment
        await settle_checkout_session(session);
        throw new PaymentError(409, session.payment_status === 'paid' ? 'This offer is already paid.' : 'Your payment is still being processed by your bank.');
      }
      await db_end_payment(waiting.id, 'expired');
    }
    catch (err) {
      if (err instanceof PaymentError) throw err;
      throw stripe_failed('check your payment', err);
    }
  }

  const buyer = await db_get_contact(buyerId);
  if (!buyer) throw new PaymentError(404, 'User not found.');

  let paymentId: number;
  try {
    paymentId = await db_create_payment(offerId, offer.sellerId, buyerId, amountCents, fee_for(amountCents));
  }
  catch (err) {
    if ((err as { code?: unknown }).code === UNIQUE_VIOLATION) throw new PaymentError(409, 'A payment is already being set up for this offer. Try again in a moment.');
    throw err;
  }

  try {
    const session = await create_checkout_session({
      paymentId,
      offerId,
      sellerAccountId: account.stripeAccountId,
      title: checkout_title(offer),
      amountCents,
      feeCents: fee_for(amountCents),
      buyerEmail: buyer.email,
    });
    await db_set_payment_session(paymentId, session.id);
    log.info('Payment started', { paymentId, offerId, amountCents });
    return session.url;
  }
  catch (err) {
    await db_end_payment(paymentId, 'failed');
    throw stripe_failed('start the payment', err);
  }
}

// Just what settling needs from a Stripe Checkout session
export interface CheckoutSessionLike {
  id: string;
  status?: string | null;
  payment_status: string;
  payment_intent?: string | { id: string } | null;
}

/*
 * Records a finished Checkout session. Called by the webhook, and by the buyer coming back from Stripe's page.
 * Does nothing for a session that isn't one of ours (the Pricing screen's checkout), or one that isn't paid yet.
 * A bank transfer can take days: the session completes first with payment_status 'unpaid', and a later webhook says paid.
 */
export async function settle_checkout_session(session: CheckoutSessionLike): Promise<void> {
  if (session.payment_status !== 'paid') return;
  const intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null;
  try {
    const paid = await db_mark_paid(session.id, intent);
    if (paid) log.info('Payment received', { paymentId: paid.id, offerId: paid.offerId, amountCents: paid.amountCents });
  }
  catch (err) {
    if ((err as { code?: unknown }).code === UNIQUE_VIOLATION) {
      // Two different payments for one offer both went through. The database refused the second. It needs refunding by hand in Stripe
      log.error('DUPLICATE PAYMENT: an offer was paid twice. Refund the second payment in Stripe', { sessionId: session.id, paymentIntent: intent });
      return;
    }
    throw err;
  }
}

// A Checkout session ended without payment: it ran out of time (expired), or a delayed payment method failed (failed)
export async function end_checkout_session(sessionId: string, status: 'expired' | 'failed'): Promise<void> {
  if (await db_end_payment_by_session(sessionId, status)) log.info(`Payment ${status}`, { sessionId });
}

/*
 * Checks with Stripe on a payment waiting on the buyer. The screen calls this when the buyer comes back from Stripe's
 * page, so they see "Paid" straight away instead of waiting for the webhook.
 */
export async function sync_payment(userId: number, offerId: number): Promise<void> {
  require_stripe();
  const offer = await db_get_offer(offerId);
  if (!offer || (offer.buyerId !== userId && offer.sellerId !== userId)) throw new PaymentError(404, 'Offer not found.');

  const waiting = await db_get_pending_payment(offerId);
  if (!waiting?.stripeSessionId) return;
  try {
    const session = await retrieve_checkout_session(waiting.stripeSessionId);
    if (session.status === 'complete') await settle_checkout_session(session);
    else if (session.status === 'expired') await db_end_payment(waiting.id, 'expired');
  }
  catch (err) {
    throw stripe_failed('check your payment', err);
  }
}
