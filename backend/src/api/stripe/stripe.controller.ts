// Stripe checkout, invoices, and the webhook Stripe calls when a payment finishes
import type { Request, Response } from 'express';
import Stripe from 'stripe';
import { config } from '../../core/config.ts';
import { integration_identifier, stripe_client, verify_stripe_webhook } from '../../integrations/stripe.ts';
import { logger } from '../../core/logger.ts';
import { end_checkout_session, settle_checkout_session } from '../payments/payments.service.ts';

const log = logger('stripe');

const MIN_AMOUNT_CENTS = 50;

function app_origin(): string {
  return config.frontendOrigin;
}

function read_amount_cents(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < MIN_AMOUNT_CENTS) {
    return undefined;
  }
  return value;
}

function read_text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (!text || text.length > max) return undefined;
  return text;
}

function stripe_error(res: Response, err: unknown): void {
  if (err instanceof Stripe.errors.StripeError) {
    res.status(502).json({ error: err.message });
    return;
  }
  if (err instanceof Error && err.message === 'STRIPE_SECRET_KEY is not set') {
    res.status(503).json({ error: 'Stripe is not configured. Add STRIPE_SECRET_KEY to the backend environment.' });
    return;
  }
  log.error('Stripe request failed', err);
  res.status(500).json({ error: 'Stripe request failed.' });
}

// POST /api/stripe/checkout
// Starts a hosted Checkout page for a one-time card sale. Fulfillment happens in the webhook, not here.
export async function post_checkout(req: Request, res: Response): Promise<void> {
  const body = req.body as { cardName?: unknown, amountCents?: unknown, buyerEmail?: unknown } | undefined;
  const card_name = read_text(body?.cardName, 200);
  const amount_cents = read_amount_cents(body?.amountCents);
  const buyer_email = body?.buyerEmail == null || body.buyerEmail === ''
    ? undefined
    : read_text(body.buyerEmail, 320);

  if (!card_name || amount_cents == null) {
    res.status(400).json({ error: 'cardName and amountCents (integer, at least 50) are required.' });
    return;
  }
  if (body?.buyerEmail && !buyer_email?.includes('@')) {
    res.status(400).json({ error: 'buyerEmail is not a valid email.' });
    return;
  }

  try {
    const origin = app_origin();
    const session = await stripe_client().checkout.sessions.create({
      mode: 'payment',
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'usd',
            unit_amount: amount_cents,
            product_data: { name: card_name },
          },
        },
      ],
      ...(buyer_email ? { customer_email: buyer_email } : {}),
      success_url: `${origin}/pricing?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/pricing?checkout=cancel`,
      metadata: { userId: String(res.locals.userId) },
      integration_identifier: integration_identifier('deckflip_checkout'),
    });

    res.json({ url: session.url, sessionId: session.id });
  }
  catch (err) {
    stripe_error(res, err);
  }
}

// POST /api/stripe/invoices
// Creates a Stripe customer, attaches one line, and emails the invoice. Stripe finalizes it on send.
export async function post_invoice(req: Request, res: Response): Promise<void> {
  const body = req.body as {
    cardName?: unknown,
    amountCents?: unknown,
    buyerEmail?: unknown,
    buyerName?: unknown,
    daysUntilDue?: unknown,
  } | undefined;

  const card_name = read_text(body?.cardName, 200);
  const amount_cents = read_amount_cents(body?.amountCents);
  const buyer_email = read_text(body?.buyerEmail, 320);
  const buyer_name = read_text(body?.buyerName, 200);
  const days_until_due = body?.daysUntilDue == null ? 30 : body.daysUntilDue;

  if (!card_name || amount_cents == null || !buyer_email?.includes('@') || !buyer_name) {
    res.status(400).json({
      error: 'cardName, amountCents (integer, at least 50), buyerName, and buyerEmail are required.',
    });
    return;
  }
  if (typeof days_until_due !== 'number' || !Number.isInteger(days_until_due) || days_until_due < 1 || days_until_due > 90) {
    res.status(400).json({ error: 'daysUntilDue must be a whole number from 1 to 90.' });
    return;
  }

  try {
    const stripe = stripe_client();
    const customer = await stripe.customers.create({
      name: buyer_name,
      email: buyer_email,
      metadata: { userId: String(res.locals.userId) },
    });

    const invoice = await stripe.invoices.create({
      customer: customer.id,
      collection_method: 'send_invoice',
      days_until_due,
      metadata: { userId: String(res.locals.userId) },
    });

    await stripe.invoiceItems.create({
      customer: customer.id,
      invoice: invoice.id,
      amount: amount_cents,
      currency: 'usd',
      description: card_name,
    });

    const sent = await stripe.invoices.sendInvoice(invoice.id);
    res.json({
      invoiceId: sent.id,
      hostedInvoiceUrl: sent.hosted_invoice_url,
      status: sent.status,
    });
  }
  catch (err) {
    stripe_error(res, err);
  }
}

// POST /api/stripe/webhook
// Raw body. Signature is checked before any payment is treated as complete.
export async function post_stripe_webhook(req: Request, res: Response): Promise<void> {
  const secret = config.stripeWebhookSecret;
  if (!secret) {
    res.status(503).json({ error: 'STRIPE_WEBHOOK_SECRET is not set.' });
    return;
  }

  const signature = req.headers['stripe-signature'];
  if (typeof signature !== 'string') {
    res.status(400).json({ error: 'Missing Stripe signature.' });
    return;
  }

  let event: Stripe.Event;
  try {
    const body = Buffer.isBuffer(req.body) ? req.body : JSON.stringify(req.body);
    event = verify_stripe_webhook(body, signature, secret);
  }
  catch {
    res.status(400).json({ error: 'Invalid Stripe signature.' });
    return;
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object;
        if (session.payment_status !== 'unpaid') {
          log.info(`Checkout paid ${session.id}`);
        }
        // A sale between two Deckflip users is recorded here. Sessions from the Pricing screen aren't in payments, so nothing happens for them
        await settle_checkout_session(session);
        break;
      }
      case 'checkout.session.async_payment_failed':
        log.warn(`Checkout payment failed ${event.data.object.id}`);
        await end_checkout_session(event.data.object.id, 'failed');
        break;
      case 'checkout.session.expired':
        await end_checkout_session(event.data.object.id, 'expired');
        break;
      case 'invoice.paid':
        log.info(`Invoice paid ${event.data.object.id}`);
        break;
      case 'invoice.payment_failed':
        log.warn(`Invoice payment failed ${event.data.object.id}`);
        break;
      default:
        break;
    }
  }
  catch (err) {
    // A 500 makes Stripe send the event again later, so a database hiccup doesn't lose a payment
    log.error(`Failed to handle ${event.type}`, err);
    res.status(500).json({ error: 'Failed to handle the event.' });
    return;
  }

  res.json({ received: true });
}
