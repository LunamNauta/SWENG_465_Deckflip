// api/stripe/stripe.controller.ts: the webhook Stripe calls when a payment finishes, plus the Pricing screen's
// checkout and invoice requests.
//
// The signatures here are computed by hand, the way Stripe documents them ("t=<time>,v1=HMAC-SHA256(secret, '<time>.<body>')"),
// and checked by the real signature code. A mistake in how the webhook reads the body or the header would show up here.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { beforeEach, describe, it } from 'node:test';
import Stripe from 'stripe';
import { answered, fake_req, fake_res } from '../helpers/http.ts';
import { mock_src, mocked_config, quiet_app, src } from '../helpers/mocks.ts';

const logs = await quiet_app();
const SECRET = 'whsec_unit_test_secret';

// What the payments service was told
const settled: unknown[] = [];
const ended: { sessionId: string; status: string }[] = [];
const state = { settleError: null as Error | null };
mock_src('api/payments/payments.service.ts', {
  settle_checkout_session: async (session: unknown) => { if (state.settleError) throw state.settleError; settled.push(session); },
  end_checkout_session: async (sessionId: string, status: string) => { ended.push({ sessionId, status }); },
});

// The real signature check, with a fake Stripe client for checkout and invoices
const calls: { checkout: unknown[]; customers: unknown[]; invoices: unknown[]; items: unknown[]; sent: string[] } = { checkout: [], customers: [], invoices: [], items: [], sent: [] };
const stripe_state = { fail: null as unknown };
const real = await import(`${src('integrations/stripe.ts')}?actual`) as Record<string, unknown>;
function maybe_fail(): void { if (stripe_state.fail) throw stripe_state.fail; }
mock_src('integrations/stripe.ts', {
  ...real,
  stripe_client: () => {
    if (!mocked_config().stripeSecretKey) throw new Error('STRIPE_SECRET_KEY is not set');
    return {
      checkout: { sessions: { create: async (params: unknown) => { maybe_fail(); calls.checkout.push(params); return { id: 'cs_pricing_1', url: 'https://checkout.stripe.test/cs_pricing_1' }; } } },
      customers: { create: async (params: unknown) => { maybe_fail(); calls.customers.push(params); return { id: 'cus_1' }; } },
      invoices: {
        create: async (params: unknown) => { maybe_fail(); calls.invoices.push(params); return { id: 'in_1' }; },
        sendInvoice: async (id: string) => { calls.sent.push(id); return { id, hosted_invoice_url: 'https://invoice.stripe.test/in_1', status: 'open' }; },
      },
      invoiceItems: { create: async (params: unknown) => { calls.items.push(params); return { id: 'ii_1' }; } },
    };
  },
});

const controller = await import('../../src/api/stripe/stripe.controller.ts');

// ---- signing --------------------------------------------------------------------------------------------------------
function sign(payload: string, secret = SECRET, timestamp = Math.floor(Date.now() / 1000)): string {
  const v1 = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');
  return `t=${timestamp},v1=${v1}`;
}

function event(type: string, object: Record<string, unknown>): string {
  return JSON.stringify({ id: 'evt_1', object: 'event', api_version: '2026-09-30.endive', type, data: { object } });
}

async function deliver(payload: string, headers: Record<string, string> = { 'stripe-signature': sign(payload) }, body: unknown = Buffer.from(payload)) {
  const res = fake_res();
  await controller.post_stripe_webhook(fake_req({ body, headers }) as never, res as never);
  return res;
}

beforeEach(() => {
  settled.length = 0;
  ended.length = 0;
  state.settleError = null;
  stripe_state.fail = null;
  calls.checkout = []; calls.customers = []; calls.invoices = []; calls.items = []; calls.sent = [];
  mocked_config().stripeWebhookSecret = SECRET;
  mocked_config().stripeSecretKey = 'sk_test_unit';
  logs.length = 0;
});

// ---------------------------------------------------------------------------------------------------------------

describe('webhook: who is allowed to call it', () => {
  it('answers 503 when no webhook secret is configured, and does nothing', async () => {
    mocked_config().stripeWebhookSecret = '';
    const payload = event('checkout.session.completed', { id: 'cs_1', payment_status: 'paid' });
    const res = await deliver(payload);
    assert.equal(res.statusCode, 503);
    assert.equal(settled.length, 0);
  });

  it('answers 400 with no Stripe-Signature header', async () => {
    const res = await deliver(event('checkout.session.completed', { id: 'cs_1', payment_status: 'paid' }), {});
    assert.deepEqual(answered(res), { status: 400, body: { error: 'Missing Stripe signature.' } });
    assert.equal(settled.length, 0);
  });

  it('answers 400 for a signature made with a different secret (anyone can post to this URL)', async () => {
    const payload = event('checkout.session.completed', { id: 'cs_1', payment_status: 'paid' });
    const res = await deliver(payload, { 'stripe-signature': sign(payload, 'whsec_someone_else') });
    assert.deepEqual(answered(res), { status: 400, body: { error: 'Invalid Stripe signature.' } });
    assert.equal(settled.length, 0, 'a forged "paid" event must not mark anything paid');
  });

  it('answers 400 when the body was changed after signing', async () => {
    const original = event('checkout.session.completed', { id: 'cs_1', payment_status: 'unpaid' });
    const forged = event('checkout.session.completed', { id: 'cs_1', payment_status: 'paid' });
    const res = await deliver(forged, { 'stripe-signature': sign(original) });
    assert.equal(res.statusCode, 400);
    assert.equal(settled.length, 0);
  });

  it('answers 400 for an old signature (a recorded request replayed later)', async () => {
    const payload = event('checkout.session.completed', { id: 'cs_1', payment_status: 'paid' });
    const tenMinutesAgo = Math.floor(Date.now() / 1000) - 600;
    const res = await deliver(payload, { 'stripe-signature': sign(payload, SECRET, tenMinutesAgo) });
    assert.equal(res.statusCode, 400);
    assert.equal(settled.length, 0);
  });

  it('answers 400 for a garbage header', async () => {
    const payload = event('invoice.paid', { id: 'in_1' });
    for (const header of ['', 'garbage', 't=123', 'v1=abc', 't=abc,v1=zz']) {
      const res = await deliver(payload, { 'stripe-signature': header });
      assert.equal(res.statusCode, 400, `header "${header}"`);
    }
  });

  it('needs the raw bytes: a body that Express already parsed into an object is re-serialized, and fails if it does not match byte for byte', async () => {
    // server.ts mounts express.raw() on this route before express.json(), so req.body is a Buffer. This pins down what happens if that order is ever broken
    const payload = event('checkout.session.completed', { id: 'cs_1', payment_status: 'paid' });
    const res = await deliver(payload, { 'stripe-signature': sign(payload) }, JSON.parse(payload));
    // JSON.stringify(JSON.parse(x)) happens to equal x for compact JSON, so this passes. Spacing would not
    assert.equal(res.statusCode, 200);

    const spaced = JSON.stringify(JSON.parse(payload), null, 2);
    const res2 = await deliver(spaced, { 'stripe-signature': sign(spaced) }, JSON.parse(spaced));
    assert.equal(res2.statusCode, 400, 'a signature over pretty-printed bytes cannot match a re-serialized body');
  });
});

describe('webhook: events', () => {
  it('records a paid Checkout session and answers { received: true }', async () => {
    const payload = event('checkout.session.completed', { id: 'cs_1', payment_status: 'paid', payment_intent: 'pi_1' });
    const res = await deliver(payload);
    assert.deepEqual(answered(res), { status: 200, body: { received: true } });
    assert.equal(settled.length, 1);
    assert.deepEqual(settled[0], { id: 'cs_1', payment_status: 'paid', payment_intent: 'pi_1' });
  });

  it('hands an async payment that finally succeeded to the same settle step', async () => {
    const payload = event('checkout.session.async_payment_succeeded', { id: 'cs_2', payment_status: 'paid' });
    assert.equal((await deliver(payload)).statusCode, 200);
    assert.equal(settled.length, 1);
  });

  it('hands over an unpaid completed session too (the service ignores it), without logging "paid"', async () => {
    const payload = event('checkout.session.completed', { id: 'cs_3', payment_status: 'unpaid' });
    await deliver(payload);
    assert.equal(settled.length, 1);
    assert.ok(!logs.some((l) => l.message.startsWith('Checkout paid')));
  });

  it('ends the payment for a failed delayed payment and for an expired session', async () => {
    await deliver(event('checkout.session.async_payment_failed', { id: 'cs_4' }));
    await deliver(event('checkout.session.expired', { id: 'cs_5' }));
    assert.deepEqual(ended, [{ sessionId: 'cs_4', status: 'failed' }, { sessionId: 'cs_5', status: 'expired' }]);
    assert.ok(logs.some((l) => l.level === 'warn' && l.message.includes('cs_4')));
  });

  it('logs invoice events and answers 200', async () => {
    assert.equal((await deliver(event('invoice.paid', { id: 'in_1' }))).statusCode, 200);
    assert.equal((await deliver(event('invoice.payment_failed', { id: 'in_2' }))).statusCode, 200);
    assert.ok(logs.some((l) => l.message === 'Invoice paid in_1'));
    assert.ok(logs.some((l) => l.level === 'warn' && l.message === 'Invoice payment failed in_2'));
  });

  it('answers 200 to event types it does not use, so Stripe stops retrying them', async () => {
    const res = await deliver(event('customer.created', { id: 'cus_1' }));
    assert.deepEqual(answered(res), { status: 200, body: { received: true } });
    assert.equal(settled.length + ended.length, 0);
  });

  it('answers 500, so Stripe sends the event again, when recording it fails', async () => {
    state.settleError = new Error('database is down');
    const res = await deliver(event('checkout.session.completed', { id: 'cs_6', payment_status: 'paid' }));
    assert.deepEqual(answered(res), { status: 500, body: { error: 'Failed to handle the event.' } });
    assert.ok(logs.some((l) => l.level === 'error' && l.message.includes('checkout.session.completed')));
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('POST /api/stripe/checkout (the Pricing screen)', () => {
  const as_user = { userId: 9 };
  async function checkout(body: unknown) {
    const res = fake_res(as_user);
    await controller.post_checkout(fake_req({ body }) as never, res as never);
    return res;
  }

  it('makes a one-time card sale for the amount asked and tags the session with the user', async () => {
    const res = await checkout({ cardName: '  Black Lotus  ', amountCents: 12345, buyerEmail: 'buyer@example.com' });
    assert.deepEqual(answered(res), { status: 200, body: { url: 'https://checkout.stripe.test/cs_pricing_1', sessionId: 'cs_pricing_1' } });
    const params = calls.checkout[0] as Record<string, any>;
    assert.equal(params.mode, 'payment');
    assert.equal(params.line_items[0].price_data.unit_amount, 12345);
    assert.equal(params.line_items[0].price_data.currency, 'usd');
    assert.equal(params.line_items[0].price_data.product_data.name, 'Black Lotus');
    assert.equal(params.customer_email, 'buyer@example.com');
    assert.deepEqual(params.metadata, { userId: '9' });
    assert.match(params.success_url, /^https:\/\/deckflip\.test\/pricing\?checkout=success/);
    assert.match(params.cancel_url, /^https:\/\/deckflip\.test\/pricing\?checkout=cancel$/);
    assert.match(params.integration_identifier, /^deckflip_checkout_[a-z]{8}$/);
  });

  it('works without a buyer email', async () => {
    await checkout({ cardName: 'Card', amountCents: 50 });
    assert.ok(!('customer_email' in (calls.checkout[0] as object)));
  });

  it('rejects bad amounts and names (400)', async () => {
    const bad: unknown[] = [
      {}, undefined, { cardName: 'x' }, { amountCents: 100 },
      { cardName: 'x', amountCents: 49 }, { cardName: 'x', amountCents: 0 }, { cardName: 'x', amountCents: -500 },
      { cardName: 'x', amountCents: 99.5 }, { cardName: 'x', amountCents: '500' }, { cardName: 'x', amountCents: null },
      { cardName: '   ', amountCents: 500 }, { cardName: 'x'.repeat(201), amountCents: 500 }, { cardName: 7, amountCents: 500 },
    ];
    for (const body of bad) {
      const res = await checkout(body);
      assert.equal(res.statusCode, 400, JSON.stringify(body));
    }
    assert.equal(calls.checkout.length, 0);
  });

  it('rejects an email without an @ (400)', async () => {
    assert.equal((await checkout({ cardName: 'x', amountCents: 500, buyerEmail: 'nope' })).statusCode, 400);
  });

  it('answers 502 with Stripe\'s message when Stripe refuses', async () => {
    const err = Object.create(Stripe.errors.StripeError.prototype) as Error;
    err.message = 'Your card was declined.';
    stripe_state.fail = err;
    assert.deepEqual(answered(await checkout({ cardName: 'x', amountCents: 500 })), { status: 502, body: { error: 'Your card was declined.' } });
  });

  it('answers 503 when the server has no Stripe key, and 500 (logged) for a bug', async () => {
    mocked_config().stripeSecretKey = '';
    const res = await checkout({ cardName: 'x', amountCents: 500 });
    assert.equal(res.statusCode, 503);
    assert.match((res.body as { error: string }).error, /STRIPE_SECRET_KEY/);

    mocked_config().stripeSecretKey = 'sk_test_unit';
    stripe_state.fail = new TypeError('bug');
    assert.equal((await checkout({ cardName: 'x', amountCents: 500 })).statusCode, 500);
    assert.ok(logs.some((l) => l.level === 'error'));
  });
});

describe('POST /api/stripe/invoices', () => {
  async function invoice(body: unknown) {
    const res = fake_res({ userId: 9 });
    await controller.post_invoice(fake_req({ body }) as never, res as never);
    return res;
  }
  const good = { cardName: 'Black Lotus', amountCents: 5000, buyerName: 'Pat Buyer', buyerEmail: 'pat@example.com' };

  it('creates the customer, the invoice and its line, sends it, and answers with the link', async () => {
    const res = await invoice({ ...good, daysUntilDue: 14 });
    assert.deepEqual(answered(res), { status: 200, body: { invoiceId: 'in_1', hostedInvoiceUrl: 'https://invoice.stripe.test/in_1', status: 'open' } });
    assert.deepEqual(calls.customers[0], { name: 'Pat Buyer', email: 'pat@example.com', metadata: { userId: '9' } });
    assert.equal((calls.invoices[0] as Record<string, unknown>).days_until_due, 14);
    assert.equal((calls.invoices[0] as Record<string, unknown>).collection_method, 'send_invoice');
    assert.deepEqual(calls.items[0], { customer: 'cus_1', invoice: 'in_1', amount: 5000, currency: 'usd', description: 'Black Lotus' });
    assert.deepEqual(calls.sent, ['in_1']);
  });

  it('is due in 30 days unless told otherwise', async () => {
    await invoice(good);
    assert.equal((calls.invoices[0] as Record<string, unknown>).days_until_due, 30);
  });

  it('rejects missing fields, a bad email, a small amount and bad due dates (400), and sends nothing', async () => {
    const bad: unknown[] = [
      {}, { ...good, cardName: '' }, { ...good, amountCents: 10 }, { ...good, buyerName: '' }, { ...good, buyerEmail: 'nope' }, { ...good, buyerEmail: undefined },
      { ...good, daysUntilDue: 0 }, { ...good, daysUntilDue: 91 }, { ...good, daysUntilDue: 1.5 }, { ...good, daysUntilDue: '30' },
    ];
    for (const body of bad) assert.equal((await invoice(body)).statusCode, 400, JSON.stringify(body));
    assert.equal(calls.customers.length + calls.sent.length, 0);
  });

  it('accepts the edges: 1 and 90 days', async () => {
    assert.equal((await invoice({ ...good, daysUntilDue: 1 })).statusCode, 200);
    assert.equal((await invoice({ ...good, daysUntilDue: 90 })).statusCode, 200);
  });
});
