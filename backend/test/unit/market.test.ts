// api/market/market.service.ts and price-history.ts: portfolio math, price movers, why-no-eBay-price messages, and the
// once-a-day rule that protects the 100 requests/day TCGAPI quota
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { mock_src, quiet_app } from '../helpers/mocks.ts';

await quiet_app();
// The service imports the cache repo, which would connect to Postgres
mock_src('api/market/market.repo.ts', { db_get_cached: async () => undefined, db_save_cached: async () => undefined });

// price-history: its repo and TCGAPI are replaced so the calls can be counted
const history = { saved: undefined as undefined | { fetchedOn: string; tcgapiId: number | null; points: { date: string; marketPrice: number }[] }, fetches: 0, saves: [] as unknown[][] };
mock_src('api/market/price-history.repo.ts', {
  db_get_saved_prices: async () => history.saved,
  db_save_prices: async (...args: unknown[]) => { history.saves.push(args); },
});

const real_tcgapi = await import(`../../src/integrations/tcgapi-dev.ts?actual`) as Record<string, unknown>;
mock_src('integrations/tcgapi-dev.ts', {
  ...real_tcgapi,
  fetch_price_history: async () => {
    history.fetches += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return { tcgapiId: 99, points: [{ date: '2026-12-01', marketPrice: 10 }] };
  },
});

const market = await import('../../src/api/market/market.service.ts');
const { CardsightError } = await import('../../src/integrations/cardsight/client.ts');
const { get_price_history } = await import('../../src/api/market/price-history.ts');

describe('portfolio_value (the Analytics chart)', () => {
  it('adds every card price on each date', () => {
    const result = market.portfolio_value([
      [{ date: '2026-01-01', marketPrice: 10 }, { date: '2026-01-02', marketPrice: 12 }],
      [{ date: '2026-01-01', marketPrice: 5 }, { date: '2026-01-02', marketPrice: 6 }],
    ]);
    assert.deepEqual(result, [{ date: '2026-01-01', value: 15 }, { date: '2026-01-02', value: 18 }]);
  });

  it('keeps a card\'s most recent earlier price on days it has none, so the total does not drop', () => {
    const result = market.portfolio_value([
      [{ date: '2026-01-01', marketPrice: 10 }, { date: '2026-01-03', marketPrice: 11 }],
      [{ date: '2026-01-02', marketPrice: 4 }],
    ]);
    assert.deepEqual(result, [
      { date: '2026-01-01', value: 10 },       // the second card has not started yet
      { date: '2026-01-02', value: 14 },       // the first card keeps its 01-01 price
      { date: '2026-01-03', value: 15 },       // the second keeps its 01-02 price
    ]);
  });

  it('does not depend on the order the points arrive in', () => {
    const result = market.portfolio_value([[{ date: '2026-01-02', marketPrice: 12 }, { date: '2026-01-01', marketPrice: 10 }]]);
    assert.deepEqual(result.map((point) => point.value), [10, 12]);
  });

  it('rounds to cents and handles no cards', () => {
    const result = market.portfolio_value([[{ date: '2026-01-01', marketPrice: 0.1 }], [{ date: '2026-01-01', marketPrice: 0.2 }]]);
    assert.equal(result[0]!.value, 0.3);
    assert.deepEqual(market.portfolio_value([]), []);
    assert.deepEqual(market.portfolio_value([[]]), []);
  });
});

describe('top_movers', () => {
  const card = (id: number, first: number, last: number) => ({
    id, name: `Card ${id}`, setName: 'Set', points: [{ date: '2026-01-01', marketPrice: first }, { date: '2026-01-08', marketPrice: last }],
  });

  it('measures the percent change from the first saved day to the last', () => {
    assert.deepEqual(market.top_movers([card(1, 10, 12)]), [{ id: 1, name: 'Card 1', setName: 'Set', price: 12, change: 20 }]);
  });

  it('ranks by the size of the move in either direction, and keeps the limit', () => {
    const movers = market.top_movers([card(1, 10, 11), card(2, 10, 5), card(3, 10, 14), card(4, 10, 10.5)], 3);
    assert.deepEqual(movers.map((m) => m.id), [2, 3, 1]);
    assert.equal(movers[0]!.change, -50);
  });

  it('skips cards without two points, and cards that started at $0 (no percent to compute)', () => {
    const single = { id: 5, name: 'x', setName: 's', points: [{ date: '2026-01-01', marketPrice: 3 }] };
    assert.deepEqual(market.top_movers([single, card(6, 0, 4), { id: 7, name: 'y', setName: 's', points: [] }]), []);
  });

  it('rounds the change to one decimal', () => {
    assert.equal(market.top_movers([card(1, 3, 4)])[0]!.change, 33.3);
  });
});

describe('ebay_miss (why a card has no eBay price)', () => {
  it('has a sentence for every code', () => {
    for (const code of ['no_tcgplayer_price', 'no_match', 'no_sales', 'no_sales_near_price', 'not_authorized', 'rate_limited', 'error'] as const) {
      const miss = market.ebay_miss(code);
      assert.equal(miss.code, code);
      assert.ok(miss.message.length > 10, code);
    }
  });

  it('counts sales in the "none near the price" message, in singular or plural', () => {
    assert.match(market.ebay_miss('no_sales_near_price', 1).message, /^1 eBay auction sale in/);
    assert.match(market.ebay_miss('no_sales_near_price', 4).message, /^4 eBay auction sales in/);
  });
});

describe('ebay_miss_from_error', () => {
  it('maps CardSight 401 and 403 to a bad key, and 429 to rate limiting', () => {
    assert.equal(market.ebay_miss_from_error(new CardsightError(401, 'x')).code, 'not_authorized');
    assert.equal(market.ebay_miss_from_error(new CardsightError(403, 'x')).code, 'not_authorized');
    assert.equal(market.ebay_miss_from_error(new CardsightError(429, 'x')).code, 'rate_limited');
  });

  it('calls everything else a plain error', () => {
    assert.equal(market.ebay_miss_from_error(new CardsightError(500, 'x')).code, 'error');
    assert.equal(market.ebay_miss_from_error(new CardsightError(null, 'x')).code, 'error');
    assert.equal(market.ebay_miss_from_error(new Error('network')).code, 'error');
    assert.equal(market.ebay_miss_from_error('weird').code, 'error');
  });
});

describe('get_price_history (the TCGAPI daily quota)', () => {
  const today = new Date().toISOString().slice(0, 10);

  beforeEach(() => {
    history.saved = undefined;
    history.fetches = 0;
    history.saves = [];
  });

  it('asks TCGAPI for a card never seen before, and saves the answer', async () => {
    const points = await get_price_history(1, 'Normal');
    assert.equal(history.fetches, 1);
    assert.deepEqual(points, [{ date: '2026-12-01', marketPrice: 10 }]);
    assert.equal(history.saves.length, 1);
    assert.deepEqual(history.saves[0]!.slice(0, 4), [1, 'Normal', 99, today]);
  });

  it('does NOT ask again when the card was already fetched today', async () => {
    history.saved = { fetchedOn: today, tcgapiId: 99, points: [{ date: '2026-12-02', marketPrice: 8 }] };
    const points = await get_price_history(2, 'Normal');
    assert.equal(history.fetches, 0);
    assert.deepEqual(points, [{ date: '2026-12-02', marketPrice: 8 }]);
  });

  it('asks again on a new day', async () => {
    history.saved = { fetchedOn: '2000-01-01', tcgapiId: 99, points: [] };
    await get_price_history(3, 'Normal');
    assert.equal(history.fetches, 1);
  });

  it('shares one request between two chart loads of the same card at the same moment', async () => {
    const [a, b] = await Promise.all([get_price_history(4, 'Foil'), get_price_history(4, 'Foil')]);
    assert.equal(history.fetches, 1);
    assert.deepEqual(a, b);
  });

  it('does not share requests between different printings', async () => {
    await Promise.all([get_price_history(5, 'Foil'), get_price_history(5, 'Normal')]);
    assert.equal(history.fetches, 2);
  });
});
