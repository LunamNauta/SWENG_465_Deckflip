// Every route Deckflip exposes, and who may call it.
// The point: a new route is protected by default. Adding one without requireAuth fails this test until its author
// decides, on purpose, to put it on the public list below. It also checks the public list for routes that no longer exist.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mock_src, quiet_app } from '../helpers/mocks.ts';

await quiet_app();
// The scanner pulls in sharp, a native image library, through its card-isolating step. Registering routes does not need it
mock_src('integrations/cardsight/isolate-card.ts', {
  ISOLATE_CARD_DEFAULT: true,
  isolate_card_image: async () => { throw new Error('not used'); },
  isolate_all_cards: async () => { throw new Error('not used'); },
});
mock_src('integrations/cardsight/card-grid.ts', {
  build_grid: async () => { throw new Error('not used'); },
  thumbnail_of: async () => { throw new Error('not used'); },
});

type Handler = (...args: unknown[]) => unknown;
interface Route { method: string; path: string; handlers: Handler[] }

const routes: Route[] = [];
const fake_app = Object.fromEntries(['get', 'post', 'put', 'patch', 'delete'].map((method) => [
  method,
  (path: string, ...handlers: Handler[]) => { routes.push({ method: method.toUpperCase(), path, handlers }); },
]));

const { requireAuth } = await import('../../src/core/auth.middleware.ts');
const registrations = await Promise.all([
  import('../../src/api/analytics/analytics.routes.ts').then((m) => m.register_analytics_api),
  import('../../src/api/cards/cards.routes.ts').then((m) => m.register_cards_api),
  import('../../src/api/drafts/drafts.routes.ts').then((m) => m.register_drafts_api),
  import('../../src/api/ebay/ebay.routes.ts').then((m) => m.register_ebay_api),
  import('../../src/api/inventories/inventories.routes.ts').then((m) => m.register_inventories_api),
  import('../../src/api/market/market.routes.ts').then((m) => m.register_market_api),
  import('../../src/api/messages/messages.routes.ts').then((m) => m.register_messages_api),
  import('../../src/api/offers/offers.routes.ts').then((m) => m.register_offers_api),
  import('../../src/api/payments/payments.routes.ts').then((m) => m.register_payments_api),
  import('../../src/api/scanner/scanner.routes.ts').then((m) => m.register_scanner_api),
  import('../../src/api/storefronts/storefronts.routes.ts').then((m) => m.register_storefronts_api),
  import('../../src/api/stripe/stripe.routes.ts').then((m) => m.register_stripe_api),
  import('../../src/api/users/users.routes.ts').then((m) => m.register_users_api),
]);
for (const register of registrations) register(fake_app as never);

// The only routes that work without signing in, and why
const PUBLIC: Record<string, string> = {
  'POST /api/users': 'sign up',
  'POST /api/users/login': 'sign in',
  'POST /api/users/refresh': 'trades a refresh token for an access token, so the access token may be gone',
  'POST /api/users/logout': 'revokes the refresh token it is given',
  'GET /api/users/:id/avatar': 'a profile picture is an <img> source, which cannot send the sign-in token',
  'GET /api/storefronts': 'public storefronts',
  'GET /api/storefronts/search/cards': 'public storefronts',
  'GET /api/storefronts/:username': 'public storefronts',
  'GET /api/market/movers': 'the sign-in page shows it',
  'GET /api/ebay/callback': 'eBay redirects the browser here',
  'GET /api/ebay/account-deletion': 'eBay\'s servers verify the endpoint',
  'POST /api/ebay/account-deletion': 'eBay\'s servers announce a closed account (signature checked in the handler)',
};

const key = (route: Route) => `${route.method} ${route.path}`;

describe('route protection', () => {
  it('registers the routes (a smoke check that the list is not empty)', () => {
    assert.ok(routes.length > 40, `only ${routes.length} routes registered`);
  });

  it('puts requireAuth first on every route that is not on the public list', () => {
    const open = routes.filter((route) => route.handlers[0] !== requireAuth && !(key(route) in PUBLIC)).map(key);
    assert.deepEqual(open, [], 'these routes can be called by anyone. Add requireAuth, or list them as public with a reason');
  });

  it('has no route on the public list that actually requires sign-in, and none that is gone', () => {
    const existing = new Map(routes.map((route) => [key(route), route]));
    const missing = Object.keys(PUBLIC).filter((name) => !existing.has(name));
    assert.deepEqual(missing, [], 'public list names routes that do not exist. Remove them');
    const protectedAlready = Object.keys(PUBLIC).filter((name) => existing.get(name)!.handlers[0] === requireAuth);
    assert.deepEqual(protectedAlready, [], 'these are on the public list but require sign-in. Remove them');
  });

  it('registers each method and path once', () => {
    const seen = new Set<string>();
    for (const route of routes) {
      assert.ok(!seen.has(key(route)), `${key(route)} is registered twice`);
      seen.add(key(route));
    }
  });

  it('ends every route with a handler function', () => {
    for (const route of routes) assert.equal(typeof route.handlers.at(-1), 'function', key(route));
  });

  it('keeps the payment and Stripe routes behind sign-in (they move money)', () => {
    const money = routes.filter((route) => route.path.startsWith('/api/payments') || route.path.startsWith('/api/stripe'));
    assert.ok(money.length >= 7);
    for (const route of money) assert.equal(route.handlers[0], requireAuth, key(route));
  });

  it('has both scanner routes, behind sign-in, each reading a raw JPEG', () => {
    for (const path of ['/api/external/cardsight-identify-card', '/api/external/cardsight-identify-cards']) {
      const route = routes.find((r) => r.method === 'POST' && r.path === path);
      assert.ok(route, `${path} is not registered`);
      assert.equal(route.handlers[0], requireAuth, path);
      assert.equal(route.handlers.length, 3, `${path}: requireAuth, the raw body parser, the handler`);
    }
  });
});
