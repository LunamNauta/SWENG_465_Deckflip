// Stripe Connect: pay sellers for sales made through Deckflip. Used by api/payments/.
// How the money moves (a "destination charge"): the buyer pays on a Stripe-hosted Checkout page, the charge lands on
// Deckflip's own Stripe account, and Stripe moves the seller's share to the seller's connected account straight away.
// Card numbers are typed on Stripe's page, never on ours, so Deckflip stays out of card-handling rules (PCI).
// The seller's account is an Express account: Stripe hosts the sign-up form (identity, bank account) and a small dashboard.
//
// Everything that talks to Stripe about Connect is in this file, so if Stripe changes its API it's one place to fix.
// Written for the Accounts v2 API, which Stripe asks new Connect platforms to use (stripe.v2.core.accounts)
import { config } from '../core/config.ts';
import { stripe_client } from './stripe.ts';

// Where new sellers are based. Stripe can only pay out to a connected account in the same region as the platform
// unless cross-border payouts are set up, so this is US for now, matching the US-only eBay support
const SELLER_COUNTRY = 'US';
// Deckflip's sellers are people selling their own cards, so the sign-up form starts as an individual's. Sellers who
// sell as a business can say so on Stripe's form
const SELLER_ENTITY_TYPE = 'individual';

export const MIN_CHARGE_CENTS = 50; // Stripe won't charge less than $0.50

// The words "stripe is not set up" in one place, for callers to check
export function stripe_configured(): boolean {
  return config.stripeSecretKey !== '';
}

// Makes the seller's Stripe account. Nothing is charged, and the seller can't be paid until they finish Stripe's sign-up form.
// Returns the account id (acct_...), which is the only thing Deckflip keeps
export async function create_seller_account(input: { username: string; email: string }): Promise<string> {
  const account = await stripe_client().v2.core.accounts.create({
    display_name: input.username,
    contact_email: input.email,
    dashboard: 'express',
    defaults: {
      // Deckflip, not Stripe, answers to the seller's fees and for any negative balance (refunds and disputes come out
      // of Deckflip's balance first). Needed for destination charges
      responsibilities: { fees_collector: 'application', losses_collector: 'application' },
    },
    identity: { country: SELLER_COUNTRY, entity_type: SELLER_ENTITY_TYPE },
    configuration: {
      // A "recipient" only receives transfers. It isn't asked for card-payment verification it doesn't need
      recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } },
    },
  });
  return account.id;
}

// Stripe's sign-up form for a seller, as a one-time link. It expires in minutes, so make it when the seller presses the button.
// Stripe sends the seller to return_url when they leave the form, finished or not, and to refresh_url when the link ran out
export async function create_onboarding_link(accountId: string): Promise<string> {
  const origin = config.frontendOrigin;
  const link = await stripe_client().v2.core.accountLinks.create({
    account: accountId,
    use_case: {
      type: 'account_onboarding',
      // No `configurations` here: API 2026-09-30.endive removed it, and Stripe now works out which ones to collect
      account_onboarding: {
        refresh_url: `${origin}/integrations?payments=refresh`,
        return_url: `${origin}/integrations?payments=return`,
      },
    },
  });
  return link.url;
}

// A one-time link to the seller's Stripe Express dashboard, where they see payouts and update their bank account
export async function create_dashboard_link(accountId: string): Promise<string> {
  // The account_dashboard link type was added in API version 2026-11-18.endive, newer than the version the rest of the
  // app is pinned to, so this one request asks for it. Moving everything to that version also needs Node SDK 23.2.0+
  const link = await stripe_client().v2.core.accountLinks.create(
    {
      account: accountId,
      use_case: {
        type: 'account_dashboard',
        account_dashboard: { refresh_url: `${config.frontendOrigin}/integrations?payments=refresh` },
      },
    },
    { apiVersion: '2026-11-18.endive' },
  );
  return link.url;
}

// Whether Stripe says the account can receive transfers. Ask Stripe, don't trust the return from the sign-up form:
// leaving the form early looks the same as finishing it
export async function can_receive_payments(accountId: string): Promise<boolean> {
  const account = await stripe_client().v2.core.accounts.retrieve(accountId, { include: ['configuration.recipient'] });
  return account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status === 'active';
}

export interface CheckoutInput {
  paymentId: number;       // Our payments row. Stripe sends it back, and the webhook looks the payment up by it
  offerId: number;
  sellerAccountId: string; // The seller's acct_...
  title: string;           // What the buyer sees on Stripe's page, e.g. "Charizard ex (Holofoil)"
  amountCents: number;
  feeCents: number;        // The part Deckflip keeps. 0 for none
  buyerEmail: string;
}

// Starts a Stripe Checkout page for one sale. The amount comes from the accepted offer on our side, never from the browser
export async function create_checkout_session(input: CheckoutInput): Promise<{ id: string; url: string }> {
  const origin = config.frontendOrigin;
  const session = await stripe_client().checkout.sessions.create(
    {
      mode: 'payment',
      line_items: [
        {
          quantity: 1,
          price_data: { currency: 'usd', unit_amount: input.amountCents, product_data: { name: input.title } },
        },
      ],
      payment_intent_data: {
        // The destination charge: after the charge, everything but application_fee_amount goes to the seller
        transfer_data: { destination: input.sellerAccountId },
        ...(input.feeCents > 0 ? { application_fee_amount: input.feeCents } : {}),
        metadata: { paymentId: String(input.paymentId), offerId: String(input.offerId) },
      },
      customer_email: input.buyerEmail,
      client_reference_id: String(input.paymentId),
      metadata: { paymentId: String(input.paymentId), offerId: String(input.offerId) },
      success_url: `${origin}/offers?box=sent&payment=success&offer=${input.offerId}`,
      cancel_url: `${origin}/offers?box=sent&payment=cancelled&offer=${input.offerId}`,
    },
    // A repeat of the same request (a double click) gets the same page back instead of making a second one
    { idempotencyKey: `deckflip-checkout-${input.paymentId}` },
  );
  if (!session.url) throw new Error('Stripe made a Checkout session with no address');
  return { id: session.id, url: session.url };
}

// A Checkout session as Stripe has it now. Used to confirm a payment without waiting for the webhook
export async function retrieve_checkout_session(sessionId: string) {
  return await stripe_client().checkout.sessions.retrieve(sessionId);
}
