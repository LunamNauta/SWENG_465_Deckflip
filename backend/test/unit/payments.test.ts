// api/payments/payments.service.ts and payments.controller.ts: paying an accepted offer through Stripe.
// The rules that protect money: the price comes from the accepted offer and never the request; one payment per offer;
// "paid" only when Stripe says so; the same event twice does nothing twice.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import Stripe from 'stripe';
import { answered, fake_req, fake_res } from '../helpers/http.ts';
import { mock_src, mocked_config, quiet_app } from '../helpers/mocks.ts';

const logs = await quiet_app();

// ---- the data the service reads and writes, in memory -------------------------------------------------------------
interface Offer { id: number; sellerId: number; buyerId: number; sellerUsername: string; cardName: string; printing: string; amount: number; status: string }
interface Payment { id: number; offerId: number; status: 'pending' | 'paid' | 'expired' | 'failed'; amountCents: number; feeCents: number; stripeSessionId: string | null; buyerId: number; sellerId: number }

const data = {
  offers: new Map<number, Offer>(),
  accounts: new Map<number, { stripeAccountId: string; ready: boolean }>(),
  contacts: new Map<number, { username: string; email: string }>(),
  payments: [] as Payment[],
  nextPaymentId: 1,
  paidCalls: [] as { sessionId: string; intent: string | null }[],
  markPaidError: null as null | (Error & { code?: string }),
  createPaymentError: null as null | (Error & { code?: string }),
};

mock_src('api/offers/offers.repo.ts', { db_get_offer: async (id: number) => data.offers.get(id) ?? null });
mock_src('api/payments/payments.repo.ts', {
  db_get_account: async (userId: number) => data.accounts.get(userId) ?? null,
  db_save_account: async (userId: number, stripeAccountId: string) => {
    if (!data.accounts.has(userId)) data.accounts.set(userId, { stripeAccountId, ready: false });
    return data.accounts.get(userId)!;
  },
  db_set_account_ready: async (userId: number, ready: boolean) => { const account = data.accounts.get(userId); if (account) account.ready = ready; },
  db_ready_sellers: async (ids: number[]) => new Set(ids.filter((id) => data.accounts.get(id)?.ready)),
  db_payments_for_offers: async (ids: number[]) => data.payments.filter((p) => ids.includes(p.offerId)),
  db_get_payment_by_session: async (sessionId: string) => data.payments.find((p) => p.stripeSessionId === sessionId) ?? null,
  db_get_contact: async (userId: number) => data.contacts.get(userId) ?? null,
  db_has_paid_payment: async (offerId: number) => data.payments.some((p) => p.offerId === offerId && p.status === 'paid'),
  db_get_pending_payment: async (offerId: number) => data.payments.find((p) => p.offerId === offerId && p.status === 'pending') ?? null,
  db_create_payment: async (offerId: number, sellerId: number, buyerId: number, amountCents: number, feeCents: number) => {
    if (data.createPaymentError) throw data.createPaymentError;
    const payment: Payment = { id: data.nextPaymentId++, offerId, sellerId, buyerId, amountCents, feeCents, status: 'pending', stripeSessionId: null };
    data.payments.push(payment);
    return payment.id;
  },
  db_set_payment_session: async (paymentId: number, sessionId: string) => { data.payments.find((p) => p.id === paymentId)!.stripeSessionId = sessionId; },
  // Like the SQL: only a payment that is still waiting can be ended
  db_end_payment: async (paymentId: number, status: 'expired' | 'failed') => {
    const payment = data.payments.find((p) => p.id === paymentId);
    if (!payment || payment.status !== 'pending') return false;
    payment.status = status;
    return true;
  },
  db_end_payment_by_session: async (sessionId: string, status: 'expired' | 'failed') => {
    const payment = data.payments.find((p) => p.stripeSessionId === sessionId && p.status === 'pending');
    if (!payment) return false;
    payment.status = status;
    return true;
  },
  db_mark_paid: async (sessionId: string, intent: string | null) => {
    data.paidCalls.push({ sessionId, intent });
    if (data.markPaidError) throw data.markPaidError;
    // Like the SQL: anything not already paid can become paid (an expired page can turn out paid after a slow bank transfer)
    const payment = data.payments.find((p) => p.stripeSessionId === sessionId && p.status !== 'paid');
    if (!payment) return null;
    payment.status = 'paid';
    return { ...payment };
  },
});

// ---- Stripe, scripted --------------------------------------------------------------------------------------------
interface Session { id: string; url: string | null; status: string; payment_status: string; payment_intent?: string | { id: string } | null }
const stripe = {
  configured: true,
  canReceive: true,
  checkoutCalls: [] as Record<string, unknown>[],
  sessions: new Map<string, Session>(),
  accountCalls: [] as unknown[],
  onboardingCalls: [] as string[],
  fail: null as null | { where: string; error: unknown },
  nextSession: 1,
};
function maybe_fail(where: string): void {
  if (stripe.fail?.where === where) throw stripe.fail.error;
}
mock_src('integrations/stripe-connect.ts', {
  MIN_CHARGE_CENTS: 50,
  stripe_configured: () => stripe.configured,
  can_receive_payments: async () => { maybe_fail('can_receive'); return stripe.canReceive; },
  create_seller_account: async (contact: unknown) => { maybe_fail('create_account'); stripe.accountCalls.push(contact); return `acct_${stripe.accountCalls.length}`; },
  create_onboarding_link: async (accountId: string) => { maybe_fail('onboarding'); stripe.onboardingCalls.push(accountId); return `https://connect.stripe.test/setup/${accountId}`; },
  create_dashboard_link: async (accountId: string) => { maybe_fail('dashboard'); return `https://connect.stripe.test/dashboard/${accountId}`; },
  create_checkout_session: async (input: Record<string, unknown>) => {
    maybe_fail('checkout');
    stripe.checkoutCalls.push(input);
    const id = `cs_test_${stripe.nextSession++}`;
    stripe.sessions.set(id, { id, url: `https://checkout.stripe.test/${id}`, status: 'open', payment_status: 'unpaid' });
    return { id, url: `https://checkout.stripe.test/${id}` };
  },
  retrieve_checkout_session: async (id: string) => { maybe_fail('retrieve'); return stripe.sessions.get(id)!; },
});

const service = await import('../../src/api/payments/payments.service.ts');
const controller = await import('../../src/api/payments/payments.controller.ts');

const SELLER = 1, BUYER = 2;

function stripe_error(message = 'Stripe is down'): Error {
  const err = Object.create(Stripe.errors.StripeError.prototype) as Error;
  err.message = message;
  return err;
}

async function rejection(promise: Promise<unknown>): Promise<{ status: number; message: string }> {
  try {
    await promise;
  }
  catch (err) {
    assert.ok(err instanceof service.PaymentError, `expected a PaymentError, got ${String(err)}`);
    return { status: err.status, message: err.message };
  }
  assert.fail('expected the call to be rejected');
}

beforeEach(() => {
  data.offers = new Map([[10, { id: 10, sellerId: SELLER, buyerId: BUYER, sellerUsername: 'seller', cardName: 'Charizard ex', printing: 'Holofoil', amount: 42.5, status: 'accepted' }]]);
  data.accounts = new Map([[SELLER, { stripeAccountId: 'acct_seller', ready: true }]]);
  data.contacts = new Map([[SELLER, { username: 'seller', email: 'seller@example.com' }], [BUYER, { username: 'buyer', email: 'buyer@example.com' }]]);
  data.payments = [];
  data.nextPaymentId = 1;
  data.paidCalls = [];
  data.markPaidError = null;
  data.createPaymentError = null;
  stripe.configured = true;
  stripe.canReceive = true;
  stripe.checkoutCalls = [];
  stripe.sessions = new Map();
  stripe.accountCalls = [];
  stripe.onboardingCalls = [];
  stripe.fail = null;
  stripe.nextSession = 1;
  mocked_config().platformFeePercent = 0;
  logs.length = 0;
});

// ---------------------------------------------------------------------------------------------------------------

describe('start_checkout: who may pay, and for what', () => {
  it('opens a Stripe page for the accepted amount, in cents, and remembers the session', async () => {
    const url = await service.start_checkout(BUYER, 10);
    assert.equal(url, 'https://checkout.stripe.test/cs_test_1');
    assert.equal(stripe.checkoutCalls.length, 1);
    const call = stripe.checkoutCalls[0]!;
    assert.equal(call.amountCents, 4250);
    assert.equal(call.sellerAccountId, 'acct_seller');
    assert.equal(call.buyerEmail, 'buyer@example.com');
    assert.equal(call.offerId, 10);
    assert.equal(call.title, 'Charizard ex (Holofoil)');
    assert.equal(data.payments[0]!.stripeSessionId, 'cs_test_1');
    assert.equal(data.payments[0]!.amountCents, 4250);
  });

  it('takes the price from the offer, never from the caller', async () => {
    // start_checkout has no price parameter at all: the amount can only come from the offer row
    assert.equal(service.start_checkout.length, 2);
    data.offers.get(10)!.amount = 99.99;
    await service.start_checkout(BUYER, 10);
    assert.equal(stripe.checkoutCalls[0]!.amountCents, 9999);
  });

  it('refuses when payments are not set up on the server (503)', async () => {
    stripe.configured = false;
    assert.deepEqual(await rejection(service.start_checkout(BUYER, 10)), { status: 503, message: 'Payments are not set up on this server yet.' });
  });

  it('answers 404 for an offer that does not exist or is not the caller\'s (the seller and strangers cannot pay)', async () => {
    assert.equal((await rejection(service.start_checkout(BUYER, 999))).status, 404);
    assert.equal((await rejection(service.start_checkout(SELLER, 10))).status, 404);
    assert.equal((await rejection(service.start_checkout(77, 10))).status, 404);
    assert.equal(stripe.checkoutCalls.length, 0);
  });

  it('refuses until the seller has accepted (409)', async () => {
    for (const status of ['pending', 'declined', 'countered', 'withdrawn']) {
      data.offers.get(10)!.status = status;
      assert.equal((await rejection(service.start_checkout(BUYER, 10))).status, 409, status);
    }
    assert.equal(stripe.checkoutCalls.length, 0);
  });

  it('refuses a sale under Stripe\'s $0.50 minimum (400)', async () => {
    data.offers.get(10)!.amount = 0.49;
    assert.equal((await rejection(service.start_checkout(BUYER, 10))).status, 400);
    data.offers.get(10)!.amount = 0.5;
    await service.start_checkout(BUYER, 10); // exactly 50 cents is fine
  });

  it('refuses an offer that is already paid (409)', async () => {
    data.payments.push({ id: 1, offerId: 10, status: 'paid', amountCents: 4250, feeCents: 0, stripeSessionId: 'cs_old', buyerId: BUYER, sellerId: SELLER });
    assert.deepEqual(await rejection(service.start_checkout(BUYER, 10)), { status: 409, message: 'This offer is already paid.' });
    assert.equal(stripe.checkoutCalls.length, 0);
  });

  it('refuses when the seller has no Stripe account, naming the seller (409)', async () => {
    data.accounts.clear();
    const result = await rejection(service.start_checkout(BUYER, 10));
    assert.equal(result.status, 409);
    assert.match(result.message, /seller hasn't set up payments/);
  });

  it('asks Stripe every time whether the seller can still receive money, and records a restricted account', async () => {
    stripe.canReceive = false;
    const result = await rejection(service.start_checkout(BUYER, 10));
    assert.equal(result.status, 409);
    assert.match(result.message, /finished setting up payments/);
    assert.equal(data.accounts.get(SELLER)!.ready, false);
    assert.equal(stripe.checkoutCalls.length, 0);
  });

  it('answers 502 when Stripe cannot be reached while checking the seller', async () => {
    stripe.fail = { where: 'can_receive', error: stripe_error() };
    const result = await rejection(service.start_checkout(BUYER, 10));
    assert.equal(result.status, 502);
    assert.match(result.message, /Stripe could not check the seller's account/);
    assert.ok(logs.some((l) => l.level === 'error'));
  });
});

describe('start_checkout: Deckflip\'s fee', () => {
  it('keeps nothing by default', async () => {
    await service.start_checkout(BUYER, 10);
    assert.equal(stripe.checkoutCalls[0]!.feeCents, 0);
    assert.equal(data.payments[0]!.feeCents, 0);
  });

  it('keeps PLATFORM_FEE_PERCENT of the sale, rounded to the cent', async () => {
    mocked_config().platformFeePercent = 10;
    await service.start_checkout(BUYER, 10);
    assert.equal(stripe.checkoutCalls[0]!.feeCents, 425); // 10% of 4250
    assert.equal(data.payments[0]!.feeCents, 425);

    data.payments = [];
    data.offers.get(10)!.amount = 0.99;
    mocked_config().platformFeePercent = 2.5;
    await service.start_checkout(BUYER, 10);
    assert.equal(stripe.checkoutCalls[1]!.feeCents, 2); // 2.475 cents rounds to 2
  });

  it('never takes the whole sale, so the seller always gets at least a cent', async () => {
    mocked_config().platformFeePercent = 100;
    data.offers.get(10)!.amount = 1;
    await service.start_checkout(BUYER, 10);
    assert.equal(stripe.checkoutCalls[0]!.feeCents, 99);
  });
});

describe('start_checkout: one payment page per offer', () => {
  it('hands back the page that is already open instead of making a second one', async () => {
    const first = await service.start_checkout(BUYER, 10);
    const second = await service.start_checkout(BUYER, 10);
    assert.equal(second, first);
    assert.equal(stripe.checkoutCalls.length, 1);
    assert.equal(data.payments.length, 1);
  });

  it('settles and refuses when that page was paid but the webhook has not arrived (no second charge)', async () => {
    await service.start_checkout(BUYER, 10);
    const session = stripe.sessions.get('cs_test_1')!;
    session.status = 'complete';
    session.payment_status = 'paid';
    session.payment_intent = 'pi_123';

    assert.deepEqual(await rejection(service.start_checkout(BUYER, 10)), { status: 409, message: 'This offer is already paid.' });
    assert.equal(data.payments[0]!.status, 'paid');
    assert.deepEqual(data.paidCalls, [{ sessionId: 'cs_test_1', intent: 'pi_123' }]);
    assert.equal(stripe.checkoutCalls.length, 1);
  });

  it('says the bank is still processing when the page completed but the money is not in yet', async () => {
    await service.start_checkout(BUYER, 10);
    const session = stripe.sessions.get('cs_test_1')!;
    session.status = 'complete';
    session.payment_status = 'unpaid';
    const result = await rejection(service.start_checkout(BUYER, 10));
    assert.equal(result.status, 409);
    assert.match(result.message, /still being processed/);
    assert.equal(data.payments[0]!.status, 'pending');
  });

  it('opens a fresh page when the old one expired', async () => {
    await service.start_checkout(BUYER, 10);
    stripe.sessions.get('cs_test_1')!.status = 'expired';
    const url = await service.start_checkout(BUYER, 10);
    assert.equal(url, 'https://checkout.stripe.test/cs_test_2');
    assert.deepEqual(data.payments.map((p) => p.status), ['expired', 'pending']);
  });

  it('answers 409 when two requests race to open the first page (the database allows only one pending payment)', async () => {
    data.createPaymentError = Object.assign(new Error('duplicate key'), { code: '23505' });
    const result = await rejection(service.start_checkout(BUYER, 10));
    assert.equal(result.status, 409);
    assert.match(result.message, /already being set up/);
    assert.equal(stripe.checkoutCalls.length, 0);
  });

  it('marks the payment failed, so the buyer can try again, when Stripe refuses to make the page', async () => {
    stripe.fail = { where: 'checkout', error: stripe_error() };
    const result = await rejection(service.start_checkout(BUYER, 10));
    assert.equal(result.status, 502);
    assert.match(result.message, /could not start the payment/);
    assert.equal(data.payments[0]!.status, 'failed');
    stripe.fail = null;
    await service.start_checkout(BUYER, 10); // a retry works
    assert.equal(data.payments.length, 2);
  });

  it('lets an error that is not Stripe\'s (a bug) escape, so it becomes a 500 and not a made-up message', async () => {
    stripe.fail = { where: 'checkout', error: new TypeError('bug') };
    await assert.rejects(service.start_checkout(BUYER, 10), TypeError);
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('settle_checkout_session (the webhook and the buyer returning)', () => {
  async function pending() {
    await service.start_checkout(BUYER, 10);
    logs.length = 0;
  }

  it('marks the payment paid, with the payment intent, when Stripe says paid', async () => {
    await pending();
    await service.settle_checkout_session({ id: 'cs_test_1', payment_status: 'paid', payment_intent: 'pi_1' });
    assert.equal(data.payments[0]!.status, 'paid');
    assert.deepEqual(data.paidCalls, [{ sessionId: 'cs_test_1', intent: 'pi_1' }]);
    assert.ok(logs.some((l) => l.message === 'Payment received'));
  });

  it('accepts the payment intent as an object, or missing', async () => {
    await service.settle_checkout_session({ id: 'a', payment_status: 'paid', payment_intent: { id: 'pi_obj' } });
    await service.settle_checkout_session({ id: 'b', payment_status: 'paid', payment_intent: null });
    await service.settle_checkout_session({ id: 'c', payment_status: 'paid' });
    assert.deepEqual(data.paidCalls.map((c) => c.intent), ['pi_obj', null, null]);
  });

  it('does nothing for a session that is not paid yet (a bank transfer completes the session before the money arrives)', async () => {
    await pending();
    for (const payment_status of ['unpaid', 'no_payment_required', 'processing']) {
      await service.settle_checkout_session({ id: 'cs_test_1', payment_status });
    }
    assert.equal(data.paidCalls.length, 0);
    assert.equal(data.payments[0]!.status, 'pending');
  });

  it('is safe to run twice: the same event again changes nothing and logs no error', async () => {
    await pending();
    await service.settle_checkout_session({ id: 'cs_test_1', payment_status: 'paid', payment_intent: 'pi_1' });
    await service.settle_checkout_session({ id: 'cs_test_1', payment_status: 'paid', payment_intent: 'pi_1' });
    assert.equal(data.payments[0]!.status, 'paid');
    assert.equal(logs.filter((l) => l.message === 'Payment received').length, 1);
    assert.equal(logs.filter((l) => l.level === 'error').length, 0);
  });

  it('ignores a session that is not one of ours (the Pricing screen\'s checkout)', async () => {
    await service.settle_checkout_session({ id: 'cs_pricing_page', payment_status: 'paid', payment_intent: 'pi_x' });
    assert.ok(!logs.some((l) => l.message === 'Payment received'));
  });

  it('logs loudly, and does not throw, when an offer was paid twice (the second payment needs a manual refund)', async () => {
    data.markPaidError = Object.assign(new Error('duplicate key'), { code: '23505' });
    await service.settle_checkout_session({ id: 'cs_second', payment_status: 'paid', payment_intent: 'pi_second' });
    const line = logs.find((l) => l.level === 'error');
    assert.ok(line, 'an error line was logged');
    assert.match(line.message, /DUPLICATE PAYMENT/);
    assert.deepEqual(line.data, { sessionId: 'cs_second', paymentIntent: 'pi_second' });
  });

  it('throws other database errors, so the webhook answers 500 and Stripe retries', async () => {
    data.markPaidError = Object.assign(new Error('connection lost'), { code: '57P01' });
    await assert.rejects(service.settle_checkout_session({ id: 'x', payment_status: 'paid' }), /connection lost/);
  });
});

describe('end_checkout_session', () => {
  it('records an expired or failed payment, and ignores sessions it does not know', async () => {
    await service.start_checkout(BUYER, 10);
    await service.end_checkout_session('cs_unknown', 'failed');
    assert.equal(data.payments[0]!.status, 'pending');
    await service.end_checkout_session('cs_test_1', 'expired');
    assert.equal(data.payments[0]!.status, 'expired');
  });

  it('does not undo a payment that was already paid', async () => {
    await service.start_checkout(BUYER, 10);
    await service.settle_checkout_session({ id: 'cs_test_1', payment_status: 'paid' });
    await service.end_checkout_session('cs_test_1', 'expired');
    assert.equal(data.payments[0]!.status, 'paid');
  });
});

describe('sync_payment (the buyer comes back from Stripe)', () => {
  it('records a finished payment straight away', async () => {
    await service.start_checkout(BUYER, 10);
    Object.assign(stripe.sessions.get('cs_test_1')!, { status: 'complete', payment_status: 'paid', payment_intent: 'pi_9' });
    await service.sync_payment(BUYER, 10);
    assert.equal(data.payments[0]!.status, 'paid');
  });

  it('records an expired page', async () => {
    await service.start_checkout(BUYER, 10);
    stripe.sessions.get('cs_test_1')!.status = 'expired';
    await service.sync_payment(SELLER, 10); // either side may check
    assert.equal(data.payments[0]!.status, 'expired');
  });

  it('leaves a page that is still open alone, and does nothing when no payment was started', async () => {
    await service.sync_payment(BUYER, 10);
    await service.start_checkout(BUYER, 10);
    await service.sync_payment(BUYER, 10);
    assert.equal(data.payments[0]!.status, 'pending');
  });

  it('answers 404 to someone who is not part of the offer', async () => {
    assert.equal((await rejection(service.sync_payment(77, 10))).status, 404);
    assert.equal((await rejection(service.sync_payment(BUYER, 999))).status, 404);
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('the seller\'s Stripe account', () => {
  it('reports "not available" when the server has no Stripe key', async () => {
    stripe.configured = false;
    assert.deepEqual(await service.get_account_status(SELLER), { available: false, connected: false, ready: false, feePercent: 0 });
  });

  it('reports not connected before setup, and shows the fee', async () => {
    mocked_config().platformFeePercent = 7;
    data.accounts.clear();
    assert.deepEqual(await service.get_account_status(SELLER), { available: true, connected: false, ready: false, feePercent: 7 });
  });

  it('trusts a ready account without asking Stripe again', async () => {
    stripe.fail = { where: 'can_receive', error: stripe_error() }; // would throw if asked
    assert.deepEqual(await service.get_account_status(SELLER), { available: true, connected: true, ready: true, feePercent: 0 });
  });

  it('asks Stripe about an account that was not ready, and remembers when it becomes ready', async () => {
    data.accounts.set(SELLER, { stripeAccountId: 'acct_seller', ready: false });
    stripe.canReceive = true;
    assert.equal((await service.get_account_status(SELLER)).ready, true);
    assert.equal(data.accounts.get(SELLER)!.ready, true);
  });

  it('says not ready, without failing, if Stripe cannot be reached', async () => {
    data.accounts.set(SELLER, { stripeAccountId: 'acct_seller', ready: false });
    stripe.fail = { where: 'can_receive', error: stripe_error() };
    assert.deepEqual(await service.get_account_status(SELLER), { available: true, connected: true, ready: false, feePercent: 0 });
  });

  it('start_onboarding makes the Stripe account once, then reuses it', async () => {
    data.accounts.clear();
    const first = await service.start_onboarding(SELLER);
    const second = await service.start_onboarding(SELLER);
    assert.equal(stripe.accountCalls.length, 1);
    assert.deepEqual(stripe.accountCalls[0], { username: 'seller', email: 'seller@example.com' });
    assert.equal(first, 'https://connect.stripe.test/setup/acct_1');
    assert.equal(second, first);
    assert.equal(data.accounts.get(SELLER)!.stripeAccountId, 'acct_1');
  });

  it('start_onboarding answers 503 without Stripe, 404 for an unknown user, 502 when Stripe fails', async () => {
    stripe.configured = false;
    assert.equal((await rejection(service.start_onboarding(SELLER))).status, 503);
    stripe.configured = true;
    data.accounts.clear();
    assert.equal((await rejection(service.start_onboarding(55))).status, 404);
    stripe.fail = { where: 'create_account', error: stripe_error() };
    const result = await rejection(service.start_onboarding(SELLER));
    assert.equal(result.status, 502);
    assert.match(result.message, /sign-up form/);
    assert.equal(data.accounts.size, 0, 'no account is remembered when Stripe refused to make one');
  });

  it('open_dashboard needs an account first (409)', async () => {
    assert.equal(await service.open_dashboard(SELLER), 'https://connect.stripe.test/dashboard/acct_seller');
    data.accounts.clear();
    assert.deepEqual(await rejection(service.open_dashboard(SELLER)), { status: 409, message: 'Set up payments first.' });
  });

  it('open_dashboard answers 502 when Stripe fails', async () => {
    stripe.fail = { where: 'dashboard', error: stripe_error() };
    assert.equal((await rejection(service.open_dashboard(SELLER))).status, 502);
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('payments controller', () => {
  const as_buyer = { userId: BUYER };

  it('checkout: answers with the Stripe URL', async () => {
    const res = fake_res(as_buyer);
    await controller.post_checkout(fake_req({ body: { offerId: 10 } }) as never, res as never);
    assert.deepEqual(answered(res), { status: 200, body: { url: 'https://checkout.stripe.test/cs_test_1' } });
  });

  it('checkout and sync: answer 400 for a missing or invalid offerId', async () => {
    for (const handler of [controller.post_checkout, controller.post_sync]) {
      for (const offerId of [undefined, 0, -1, '10', 1.5, null, 2147483648]) {
        const res = fake_res(as_buyer);
        await handler(fake_req({ body: { offerId } }) as never, res as never);
        assert.equal(res.statusCode, 400, `${handler.name} ${String(offerId)}`);
      }
    }
    assert.equal(stripe.checkoutCalls.length, 0);
  });

  it('checkout ignores any amount in the request body', async () => {
    const res = fake_res(as_buyer);
    await controller.post_checkout(fake_req({ body: { offerId: 10, amount: 0.5, amountCents: 50, price: 1 } }) as never, res as never);
    assert.equal(stripe.checkoutCalls[0]!.amountCents, 4250);
  });

  it('passes a payment error on with its own status', async () => {
    const res = fake_res({ userId: 77 });
    await controller.post_checkout(fake_req({ body: { offerId: 10 } }) as never, res as never);
    assert.deepEqual(answered(res), { status: 404, body: { error: 'Offer not found.' } });
  });

  it('answers 500, and logs, for anything unexpected', async () => {
    stripe.fail = { where: 'checkout', error: new TypeError('bug') };
    const res = fake_res(as_buyer);
    await controller.post_checkout(fake_req({ body: { offerId: 10 } }) as never, res as never);
    assert.deepEqual(answered(res), { status: 500, body: { error: 'Failed to start the payment.' } });
    assert.ok(logs.some((l) => l.level === 'error'));
  });

  it('sync answers { synced: true }; account, onboarding and dashboard answer their results', async () => {
    const sync = fake_res(as_buyer);
    await controller.post_sync(fake_req({ body: { offerId: 10 } }) as never, sync as never);
    assert.deepEqual(sync.body, { synced: true });

    const seller = { userId: SELLER };
    const account = fake_res(seller);
    await controller.get_account(fake_req() as never, account as never);
    assert.equal((account.body as { ready: boolean }).ready, true);

    const onboarding = fake_res(seller);
    await controller.post_onboarding(fake_req() as never, onboarding as never);
    assert.match((onboarding.body as { url: string }).url, /^https:\/\/connect\.stripe\.test\/setup\//);

    const dashboard = fake_res(seller);
    await controller.post_dashboard(fake_req() as never, dashboard as never);
    assert.match((dashboard.body as { url: string }).url, /dashboard/);
  });
});
