// Paying for an accepted offer against a real database. Stripe is scripted (nothing leaves the machine); everything
// else, the service, the SQL, the unique rules that stop a double payment, is real.
import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import Stripe from 'stripe';
import { use_test_database } from '../helpers/db.ts';
import { mock_src, mocked_config } from '../helpers/mocks.ts';

const db = await use_test_database();

const stripe = {
  canReceive: true,
  failCheckout: false,
  sessions: new Map<string, { id: string; url: string | null; status: string; payment_status: string; payment_intent?: string }>(),
  created: [] as Record<string, unknown>[],
  accounts: 0,
};
mock_src('integrations/stripe-connect.ts', {
  MIN_CHARGE_CENTS: 50,
  stripe_configured: () => true,
  can_receive_payments: async () => stripe.canReceive,
  create_seller_account: async () => `acct_${++stripe.accounts}`,
  create_onboarding_link: async (id: string) => `https://connect.stripe.test/setup/${id}`,
  create_dashboard_link: async (id: string) => `https://connect.stripe.test/dashboard/${id}`,
  create_checkout_session: async (input: Record<string, unknown>) => {
    if (stripe.failCheckout) throw Object.assign(Object.create(Stripe.errors.StripeError.prototype) as Error, { message: 'Stripe is down' });
    stripe.created.push(input);
    const id = `cs_test_${stripe.created.length}`;
    stripe.sessions.set(id, { id, url: `https://checkout.stripe.test/${id}`, status: 'open', payment_status: 'unpaid' });
    return { id, url: `https://checkout.stripe.test/${id}` };
  },
  retrieve_checkout_session: async (id: string) => stripe.sessions.get(id)!,
});

const payments = await import('../../src/api/payments/payments.service.ts');
const offers = await import('../../src/api/offers/offers.service.ts');
after(() => db.close());

let seller: number, buyer: number, offerId: number;

beforeEach(async () => {
  await db.reset_data();
  stripe.canReceive = true;
  stripe.failCheckout = false;
  stripe.sessions.clear();
  stripe.created = [];
  stripe.accounts = 0;
  mocked_config().platformFeePercent = 0;
  seller = await db.make_user('seller');
  buyer = await db.make_user('buyer');
  await db.publish_card(seller, { tcgplayerId: 100, printing: 'Holofoil', cardName: 'Charizard ex', price: 50 });
  const made = await offers.make_offer(buyer, { sellerUsername: 'seller', tcgplayerId: 100, printing: 'Holofoil', amount: 42.5, note: null });
  await offers.accept_offer(seller, made.id);
  offerId = made.id;
  // The seller connects Stripe
  await payments.start_onboarding(seller);
  await db.query('UPDATE payment_accounts SET ready = true WHERE user_id = $1', [seller]);
});

const rows = () => db.query<{ id: number; status: string; amount_cents: number; fee_cents: number; stripe_session_id: string | null; stripe_payment_intent_id: string | null; paid_at: Date | null }>(
  'SELECT id, status, amount_cents, fee_cents, stripe_session_id, stripe_payment_intent_id, paid_at FROM payments ORDER BY id');
async function status_of(promise: Promise<unknown>): Promise<number> {
  try { await promise; } catch (err) { assert.ok(err instanceof payments.PaymentError, String(err)); return err.status; }
  assert.fail('expected a PaymentError');
}
const pay_session = (id: string, intent = 'pi_1') => Object.assign(stripe.sessions.get(id)!, { status: 'complete', payment_status: 'paid', payment_intent: intent });

describe('the seller\'s account', () => {
  it('is saved once: starting setup again reuses it', async () => {
    await payments.start_onboarding(seller);
    assert.equal(stripe.accounts, 1);
    assert.deepEqual(await db.query('SELECT user_id, stripe_account_id FROM payment_accounts'), [{ user_id: seller, stripe_account_id: 'acct_1' }]);
  });

  it('turns "ready" on when Stripe says so, and off again when Stripe restricts the account', async () => {
    await db.query('UPDATE payment_accounts SET ready = false');
    assert.equal((await payments.get_account_status(seller)).ready, true);
    assert.equal((await db.query<{ ready: boolean }>('SELECT ready FROM payment_accounts'))[0]!.ready, true);

    stripe.canReceive = false;
    assert.equal(await status_of(payments.start_checkout(buyer, offerId)), 409);
    assert.equal((await db.query<{ ready: boolean }>('SELECT ready FROM payment_accounts'))[0]!.ready, false);
  });
});

describe('paying', () => {
  it('records a pending payment for the accepted amount in cents, with the session, and shows it on the offer', async () => {
    const url = await payments.start_checkout(buyer, offerId);
    assert.equal(url, 'https://checkout.stripe.test/cs_test_1');
    assert.deepEqual(await rows(), [{ id: 1, status: 'pending', amount_cents: 4250, fee_cents: 0, stripe_session_id: 'cs_test_1', stripe_payment_intent_id: null, paid_at: null }]);
    const negotiation = (await offers.list_negotiations(buyer, 'buyer'))[0]!;
    assert.equal(negotiation.payment?.status, 'pending');
    assert.equal(negotiation.canPay, true, 'the buyer can still go back to the open page');
  });

  it('keeps the platform fee on the payment row', async () => {
    mocked_config().platformFeePercent = 10;
    await payments.start_checkout(buyer, offerId);
    assert.equal((await rows())[0]!.fee_cents, 425);
    assert.equal(stripe.created[0]!.feeCents, 425);
  });

  it('opens one page however many times the buyer clicks, even at the same moment', async () => {
    // With a real connection pool the two clicks run in two sessions. One may be told "already being set up" (409);
    // either way there is exactly one waiting payment, and clicking again returns its page
    const clicks = await Promise.allSettled([payments.start_checkout(buyer, offerId), payments.start_checkout(buyer, offerId)]);
    assert.ok(clicks.some((c) => c.status === 'fulfilled'), 'at least one click got a page');
    for (const click of clicks) if (click.status === 'rejected') assert.ok(click.reason instanceof payments.PaymentError && click.reason.status === 409, String(click.reason));
    assert.equal((await rows()).filter((r) => r.status === 'pending').length, 1);
    const again = await payments.start_checkout(buyer, offerId);
    assert.match(again, /^https:\/\/checkout\.stripe\.test\/cs_test_\d$/);
    assert.equal((await rows()).filter((r) => r.status === 'pending').length, 1);
  });

  it('opens a new page after the first expired, and the old payment row says expired', async () => {
    await payments.start_checkout(buyer, offerId);
    stripe.sessions.get('cs_test_1')!.status = 'expired';
    assert.equal(await payments.start_checkout(buyer, offerId), 'https://checkout.stripe.test/cs_test_2');
    assert.deepEqual((await rows()).map((r) => r.status), ['expired', 'pending']);
  });

  it('marks the payment failed, and lets the buyer try again, when Stripe cannot make the page', async () => {
    stripe.failCheckout = true;
    assert.equal(await status_of(payments.start_checkout(buyer, offerId)), 502);
    assert.deepEqual((await rows()).map((r) => r.status), ['failed']);
    stripe.failCheckout = false;
    await payments.start_checkout(buyer, offerId);
    assert.deepEqual((await rows()).map((r) => r.status), ['failed', 'pending']);
  });

  it('refuses a stranger, and a buyer whose offer is not accepted', async () => {
    const stranger = await db.make_user('stranger');
    assert.equal(await status_of(payments.start_checkout(stranger, offerId)), 404);
    assert.equal(await status_of(payments.start_checkout(seller, offerId)), 404);
    await db.query("UPDATE offers SET status = 'pending'");
    assert.equal(await status_of(payments.start_checkout(buyer, offerId)), 409);
    assert.equal((await rows()).length, 0);
  });
});

describe('Stripe says it was paid', () => {
  it('marks the payment paid, with the payment intent and the time, and the offer shows Paid', async () => {
    await payments.start_checkout(buyer, offerId);
    await payments.settle_checkout_session({ id: 'cs_test_1', payment_status: 'paid', payment_intent: 'pi_42' });
    const [row] = await rows();
    assert.equal(row!.status, 'paid');
    assert.equal(row!.stripe_payment_intent_id, 'pi_42');
    assert.ok(row!.paid_at instanceof Date);

    const negotiation = (await offers.list_negotiations(buyer, 'buyer'))[0]!;
    assert.equal(negotiation.payment?.status, 'paid');
    assert.equal(negotiation.canPay, false);
    assert.equal(await status_of(payments.start_checkout(buyer, offerId)), 409);
  });

  it('is safe to hear twice, even at the same moment (the webhook and the buyer returning)', async () => {
    await payments.start_checkout(buyer, offerId);
    const session = { id: 'cs_test_1', payment_status: 'paid', payment_intent: 'pi_42' };
    await Promise.all([payments.settle_checkout_session(session), payments.settle_checkout_session(session), payments.settle_checkout_session(session)]);
    assert.deepEqual((await rows()).map((r) => r.status), ['paid']);
    assert.equal(db.logs.filter((l) => l.message === 'Payment received').length, 1, 'only the first one counted it');
    assert.equal(db.logs.filter((l) => l.level === 'error').length, 0);
  });

  it('ignores a session that is still unpaid, and a session that is not in payments (the Pricing screen)', async () => {
    await payments.start_checkout(buyer, offerId);
    await payments.settle_checkout_session({ id: 'cs_test_1', payment_status: 'unpaid' });
    await payments.settle_checkout_session({ id: 'cs_from_pricing_page', payment_status: 'paid', payment_intent: 'pi_x' });
    assert.deepEqual((await rows()).map((r) => r.status), ['pending']);
  });

  it('counts a payment that was marked expired but turned out paid (a slow bank transfer)', async () => {
    await payments.start_checkout(buyer, offerId);
    await payments.end_checkout_session('cs_test_1', 'expired');
    assert.equal((await rows())[0]!.status, 'expired');
    await payments.settle_checkout_session({ id: 'cs_test_1', payment_status: 'paid', payment_intent: 'pi_late' });
    assert.equal((await rows())[0]!.status, 'paid');
  });

  it('logs a duplicate payment loudly and keeps the first one, when a second page for the same offer was also paid', async () => {
    await payments.start_checkout(buyer, offerId);
    await payments.settle_checkout_session({ id: 'cs_test_1', payment_status: 'paid', payment_intent: 'pi_first' });
    // A second payment row that somehow existed (an old expired page the buyer paid late)
    await db.query("INSERT INTO payments (offer_id, seller_id, buyer_id, amount_cents, status, stripe_session_id) VALUES ($1, $2, $3, 4250, 'expired', 'cs_old')", [offerId, seller, buyer]);
    db.logs.length = 0;
    await payments.settle_checkout_session({ id: 'cs_old', payment_status: 'paid', payment_intent: 'pi_second' });
    assert.deepEqual((await rows()).map((r) => [r.stripe_session_id, r.status]), [['cs_test_1', 'paid'], ['cs_old', 'expired']]);
    const line = db.logs.find((l) => l.level === 'error');
    assert.match(line?.message ?? '', /DUPLICATE PAYMENT/);
    assert.deepEqual(line?.data, { sessionId: 'cs_old', paymentIntent: 'pi_second' });
  });

  it('end_checkout_session never undoes a payment that was paid', async () => {
    await payments.start_checkout(buyer, offerId);
    await payments.settle_checkout_session({ id: 'cs_test_1', payment_status: 'paid' });
    await payments.end_checkout_session('cs_test_1', 'expired');
    assert.equal((await rows())[0]!.status, 'paid');
  });

  it('sync_payment (the buyer returning) records the payment without the webhook', async () => {
    await payments.start_checkout(buyer, offerId);
    pay_session('cs_test_1', 'pi_sync');
    await payments.sync_payment(buyer, offerId);
    assert.deepEqual((await rows()).map((r) => [r.status, r.stripe_payment_intent_id]), [['paid', 'pi_sync']]);
  });

  it('settles a paid page found when the buyer clicks Pay again, and does not open a second page', async () => {
    await payments.start_checkout(buyer, offerId);
    pay_session('cs_test_1');
    assert.equal(await status_of(payments.start_checkout(buyer, offerId)), 409);
    assert.equal(stripe.created.length, 1);
    assert.equal((await rows())[0]!.status, 'paid');
  });
});
