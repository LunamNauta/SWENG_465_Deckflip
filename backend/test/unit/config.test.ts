// core/config.ts: the settings that decide behavior (fees, origins, which keys count as "set")
import assert from 'node:assert/strict';
import { afterEach, before, describe, it, mock } from 'node:test';

// config.ts calls dotenv, which would load the developer's real backend/.env and override everything below
mock.module('dotenv', { defaultExport: { config: () => ({}) } });

const ENV_KEYS = [
  'PLATFORM_FEE_PERCENT', 'FRONTEND_ORIGIN', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'EBAY_ENVIRONMENT', 'EBAY_CLIENT_ID',
  'EBAY_CLIENT_SECRET', 'EBAY_RU_NAME', 'EBAY_TOKEN_KEY', 'JWT_SECRET', 'LOG_LEVEL', 'CARDSIGHT_MULTI_MODE', 'CARDSIGHT_GRID_MAX',
];
const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

let config: typeof import('../../src/core/config.ts')['config'];
before(async () => {
  ({ config } = await import('../../src/core/config.ts'));
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe('platformFeePercent (what Deckflip keeps from each sale)', () => {
  it('is 0 when unset, blank, zero, negative or not a number', () => {
    for (const value of [undefined, '', '0', '-5', 'abc', 'NaN']) {
      if (value === undefined) delete process.env.PLATFORM_FEE_PERCENT;
      else process.env.PLATFORM_FEE_PERCENT = value;
      assert.equal(config.platformFeePercent, 0, String(value));
    }
  });

  it('uses the number it is given', () => {
    process.env.PLATFORM_FEE_PERCENT = '5';
    assert.equal(config.platformFeePercent, 5);
    process.env.PLATFORM_FEE_PERCENT = '2.5';
    assert.equal(config.platformFeePercent, 2.5);
  });

  it('is capped at 30 so a typo cannot hand the whole sale to the platform', () => {
    process.env.PLATFORM_FEE_PERCENT = '100';
    assert.equal(config.platformFeePercent, 30);
  });
});

describe('frontendOrigin (where Stripe and eBay send people back to)', () => {
  it('defaults to the dev server', () => {
    delete process.env.FRONTEND_ORIGIN;
    assert.equal(config.frontendOrigin, 'http://localhost:3000');
  });

  it('drops one trailing slash so URLs built from it have no double slash', () => {
    process.env.FRONTEND_ORIGIN = 'https://deckflip.shop:41338/';
    assert.equal(config.frontendOrigin, 'https://deckflip.shop:41338');
  });

  it('keeps the port, which is needed when the site is on a non-standard one', () => {
    process.env.FRONTEND_ORIGIN = 'https://deckflip.shop:41338';
    assert.equal(config.frontendOrigin, 'https://deckflip.shop:41338');
  });
});

describe('Stripe keys', () => {
  it('are empty strings when unset, so "not configured" is a plain check', () => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    assert.equal(config.stripeSecretKey, '');
    assert.equal(config.stripeWebhookSecret, '');
  });

  it('are trimmed, because a pasted key often carries a trailing newline', () => {
    process.env.STRIPE_SECRET_KEY = '  sk_test_abc\n';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_xyz \n';
    assert.equal(config.stripeSecretKey, 'sk_test_abc');
    assert.equal(config.stripeWebhookSecret, 'whsec_xyz');
  });

  it('are read on every use, so a changed environment is seen without a restart of the module', () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_one';
    assert.equal(config.stripeSecretKey, 'sk_test_one');
    process.env.STRIPE_SECRET_KEY = 'sk_test_two';
    assert.equal(config.stripeSecretKey, 'sk_test_two');
  });
});

describe('eBay settings', () => {
  it('uses the sandbox unless production is asked for, in any capitalization', () => {
    delete process.env.EBAY_ENVIRONMENT;
    assert.equal(config.ebayEnvironment, 'sandbox');
    process.env.EBAY_ENVIRONMENT = 'PRODUCTION';
    assert.equal(config.ebayEnvironment, 'production');
    process.env.EBAY_ENVIRONMENT = 'prod'; // a near miss must not select production
    assert.equal(config.ebayEnvironment, 'sandbox');
  });

  it('counts as configured only when the id, secret and RuName are all set', () => {
    process.env.EBAY_CLIENT_ID = 'id';
    process.env.EBAY_CLIENT_SECRET = 'secret';
    delete process.env.EBAY_RU_NAME;
    assert.equal(config.ebayConfigured, false);
    process.env.EBAY_RU_NAME = 'ru';
    assert.equal(config.ebayConfigured, true);
    process.env.EBAY_CLIENT_SECRET = '   ';
    assert.equal(config.ebayConfigured, false);
  });

  it('encrypts tokens with EBAY_TOKEN_KEY, falling back to JWT_SECRET', () => {
    process.env.JWT_SECRET = 'jwt-secret';
    delete process.env.EBAY_TOKEN_KEY;
    assert.equal(config.ebayTokenKey, 'jwt-secret');
    process.env.EBAY_TOKEN_KEY = 'separate-key';
    assert.equal(config.ebayTokenKey, 'separate-key');
  });
});

describe('jwtSecret', () => {
  it('throws when JWT_SECRET is missing, so the server stops at startup instead of signing with nothing', () => {
    delete process.env.JWT_SECRET;
    assert.throws(() => config.jwtSecret, /JWT_SECRET environment variable is not defined/);
    process.env.JWT_SECRET = 'set';
    assert.equal(config.jwtSecret, 'set');
  });
});

describe('cardsightMultiMode and cardsightGridMax (scanning several cards)', () => {
  it('sends a grid by default, and only the word "individual" (any case, with spaces) changes that', () => {
    delete process.env.CARDSIGHT_MULTI_MODE;
    assert.equal(config.cardsightMultiMode, 'grid');
    for (const value of ['grid', '', 'nonsense', 'indiv']) {
      process.env.CARDSIGHT_MULTI_MODE = value;
      assert.equal(config.cardsightMultiMode, 'grid', value);
    }
    for (const value of ['individual', ' Individual ', 'INDIVIDUAL']) {
      process.env.CARDSIGHT_MULTI_MODE = value;
      assert.equal(config.cardsightMultiMode, 'individual', value);
    }
  });

  it('puts at most 9 cards in a grid unless told otherwise, between 2 and 18', () => {
    delete process.env.CARDSIGHT_GRID_MAX;
    assert.equal(config.cardsightGridMax, 9);
    const expected: Array<[string, number]> = [['6', 6], ['2', 2], ['18', 18], ['1', 2], ['0', 9], ['-3', 2], ['100', 18], ['4.9', 4], ['abc', 9], ['', 9]];
    for (const [value, want] of expected) {
      process.env.CARDSIGHT_GRID_MAX = value;
      assert.equal(config.cardsightGridMax, want, value);
    }
  });
});
