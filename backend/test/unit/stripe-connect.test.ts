// integrations/stripe-connect.ts: exactly what Deckflip sends to Stripe for Connect.
// Stripe rejects a wrong field with an error we can only see in a live run, so these pin down the requests we fixed
// by hand (the Stripe messages are quoted next to each test).
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { mock_src, mocked_config, quiet_app } from '../helpers/mocks.ts';

await quiet_app();

type Call = { params: any; options?: any };
const calls = {
  createAccount: [] as Call[],
  retrieveAccount: [] as { id: string; params: any }[],
  accountLinks: [] as Call[],
  checkout: [] as Call[],
  retrieveSession: [] as string[],
};
const next = { account: {} as any, session: { id: 'cs_1', url: 'https://checkout.stripe.test/cs_1' } as any };

mock_src('integrations/stripe.ts', {
  stripe_client: () => ({
    v2: {
      core: {
        accounts: {
          create: async (params: unknown, options?: unknown) => { calls.createAccount.push({ params, options }); return { id: 'acct_new' }; },
          retrieve: async (id: string, params: unknown) => { calls.retrieveAccount.push({ id, params }); return next.account; },
        },
        accountLinks: { create: async (params: unknown, options?: unknown) => { calls.accountLinks.push({ params, options }); return { url: 'https://connect.stripe.test/link' }; } },
      },
    },
    checkout: {
      sessions: {
        create: async (params: unknown, options?: unknown) => { calls.checkout.push({ params, options }); return next.session; },
        retrieve: async (id: string) => { calls.retrieveSession.push(id); return next.session; },
      },
    },
  }),
});

const connect = await import('../../src/integrations/stripe-connect.ts');

beforeEach(() => {
  calls.createAccount = []; calls.retrieveAccount = []; calls.accountLinks = []; calls.checkout = []; calls.retrieveSession = [];
  next.account = {};
  next.session = { id: 'cs_1', url: 'https://checkout.stripe.test/cs_1' };
  mocked_config().stripeSecretKey = 'sk_test_unit';
  mocked_config().frontendOrigin = 'https://deckflip.shop:41338';
});

describe('stripe_configured', () => {
  it('is true only when a secret key is set', () => {
    assert.equal(connect.stripe_configured(), true);
    mocked_config().stripeSecretKey = '';
    assert.equal(connect.stripe_configured(), false);
  });
  it('knows Stripe\'s minimum charge', () => assert.equal(connect.MIN_CHARGE_CENTS, 50));
});

describe('create_seller_account', () => {
  it('makes an Express-dashboard, recipient-only account for a US individual, and returns just the id', async () => {
    const id = await connect.create_seller_account({ username: 'seller', email: 'seller@example.com' });
    assert.equal(id, 'acct_new');
    const { params } = calls.createAccount[0]!;
    assert.equal(params.display_name, 'seller');
    assert.equal(params.contact_email, 'seller@example.com');
    assert.equal(params.dashboard, 'express');
    assert.deepEqual(params.identity, { country: 'US', entity_type: 'individual' });
    assert.deepEqual(params.configuration.recipient.capabilities.stripe_balance.stripe_transfers, { requested: true });
  });

  it('makes Deckflip the fee and loss collector, which destination charges need', async () => {
    // Stripe: "You tried to create a connected account with your platform as the losses collector" means the
    // negative-balance acknowledgement in the Stripe Platform profile is missing. If that is ever changed to 'stripe', this must change on purpose
    await connect.create_seller_account({ username: 'a', email: 'a@example.com' });
    assert.deepEqual(calls.createAccount[0]!.params.defaults.responsibilities, { fees_collector: 'application', losses_collector: 'application' });
  });

  it('does not ask for card-payment capabilities a recipient does not need', async () => {
    await connect.create_seller_account({ username: 'a', email: 'a@example.com' });
    const config = calls.createAccount[0]!.params.configuration;
    assert.deepEqual(Object.keys(config), ['recipient']);
    assert.ok(!('merchant' in config) && !('customer' in config));
  });
});

describe('create_onboarding_link', () => {
  it('sends the seller back to the Integrations screen, on the public address (with its port)', async () => {
    const url = await connect.create_onboarding_link('acct_1');
    assert.equal(url, 'https://connect.stripe.test/link');
    const { params, options } = calls.accountLinks[0]!;
    assert.equal(params.account, 'acct_1');
    assert.equal(params.use_case.type, 'account_onboarding');
    assert.equal(params.use_case.account_onboarding.return_url, 'https://deckflip.shop:41338/integrations?payments=return');
    assert.equal(params.use_case.account_onboarding.refresh_url, 'https://deckflip.shop:41338/integrations?payments=refresh');
    assert.equal(options, undefined, 'the onboarding link uses the account-wide API version');
  });

  it('does not send `configurations`', async () => {
    // Stripe: "use_case.account_onboarding.configurations: Unknown field" on API 2026-09-30.endive
    await connect.create_onboarding_link('acct_1');
    assert.ok(!('configurations' in calls.accountLinks[0]!.params.use_case.account_onboarding));
  });
});

describe('create_dashboard_link', () => {
  it('asks for an account_dashboard link, with the newer API version for this one request', async () => {
    // Stripe: "could not open your dashboard" until account_dashboard (API 2026-11-18.endive) was used
    const url = await connect.create_dashboard_link('acct_1');
    assert.equal(url, 'https://connect.stripe.test/link');
    const { params, options } = calls.accountLinks[0]!;
    assert.equal(params.account, 'acct_1');
    assert.equal(params.use_case.type, 'account_dashboard');
    assert.equal(params.use_case.account_dashboard.refresh_url, 'https://deckflip.shop:41338/integrations?payments=refresh');
    assert.deepEqual(options, { apiVersion: '2026-11-18.endive' });
  });
});

describe('can_receive_payments', () => {
  const retrieved = (status?: string) => ({ configuration: { recipient: { capabilities: { stripe_balance: { stripe_transfers: { status } } } } } });

  it('is true only when Stripe reports transfers active', async () => {
    next.account = retrieved('active');
    assert.equal(await connect.can_receive_payments('acct_1'), true);
    assert.deepEqual(calls.retrieveAccount[0], { id: 'acct_1', params: { include: ['configuration.recipient'] } });
    for (const status of ['pending', 'restricted', 'unsupported', undefined]) {
      next.account = retrieved(status);
      assert.equal(await connect.can_receive_payments('acct_1'), false, String(status));
    }
  });

  it('is false when the account has no recipient configuration yet', async () => {
    next.account = {};
    assert.equal(await connect.can_receive_payments('acct_1'), false);
    next.account = { configuration: {} };
    assert.equal(await connect.can_receive_payments('acct_1'), false);
    next.account = { configuration: { recipient: {} } };
    assert.equal(await connect.can_receive_payments('acct_1'), false);
  });
});

describe('create_checkout_session', () => {
  const input = { paymentId: 5, offerId: 10, sellerAccountId: 'acct_seller', title: 'Charizard ex (Holofoil)', amountCents: 4250, feeCents: 0, buyerEmail: 'buyer@example.com' };

  it('charges the amount once, in USD, and pays the seller by destination charge', async () => {
    const session = await connect.create_checkout_session(input);
    assert.deepEqual(session, { id: 'cs_1', url: 'https://checkout.stripe.test/cs_1' });
    const { params } = calls.checkout[0]!;
    assert.equal(params.mode, 'payment');
    assert.equal(params.line_items.length, 1);
    assert.equal(params.line_items[0].quantity, 1);
    assert.deepEqual(params.line_items[0].price_data, { currency: 'usd', unit_amount: 4250, product_data: { name: 'Charizard ex (Holofoil)' } });
    assert.equal(params.payment_intent_data.transfer_data.destination, 'acct_seller');
    assert.equal(params.customer_email, 'buyer@example.com');
  });

  it('adds no application fee when the fee is 0, and the fee when it is not', async () => {
    await connect.create_checkout_session(input);
    assert.ok(!('application_fee_amount' in calls.checkout[0]!.params.payment_intent_data));
    await connect.create_checkout_session({ ...input, feeCents: 425 });
    assert.equal(calls.checkout[1]!.params.payment_intent_data.application_fee_amount, 425);
  });

  it('tags the session and the payment with our ids, so the webhook can find them', async () => {
    await connect.create_checkout_session(input);
    const { params } = calls.checkout[0]!;
    assert.equal(params.client_reference_id, '5');
    assert.deepEqual(params.metadata, { paymentId: '5', offerId: '10' });
    assert.deepEqual(params.payment_intent_data.metadata, { paymentId: '5', offerId: '10' });
  });

  it('returns the buyer to the Offers screen on the public address, success or cancel', async () => {
    await connect.create_checkout_session(input);
    const { params } = calls.checkout[0]!;
    assert.equal(params.success_url, 'https://deckflip.shop:41338/offers?box=sent&payment=success&offer=10');
    assert.equal(params.cancel_url, 'https://deckflip.shop:41338/offers?box=sent&payment=cancelled&offer=10');
  });

  it('uses one idempotency key per payment, so a double click cannot open two pages', async () => {
    await connect.create_checkout_session(input);
    await connect.create_checkout_session(input);
    assert.deepEqual(calls.checkout.map((c) => c.options), [{ idempotencyKey: 'deckflip-checkout-5' }, { idempotencyKey: 'deckflip-checkout-5' }]);
    await connect.create_checkout_session({ ...input, paymentId: 6 });
    assert.equal(calls.checkout[2]!.options.idempotencyKey, 'deckflip-checkout-6');
  });

  it('throws if Stripe made a session with no address', async () => {
    next.session = { id: 'cs_2', url: null };
    await assert.rejects(connect.create_checkout_session(input), /no address/);
  });
});

describe('retrieve_checkout_session', () => {
  it('asks Stripe for the session by id', async () => {
    assert.deepEqual(await connect.retrieve_checkout_session('cs_1'), next.session);
    assert.deepEqual(calls.retrieveSession, ['cs_1']);
  });
});
