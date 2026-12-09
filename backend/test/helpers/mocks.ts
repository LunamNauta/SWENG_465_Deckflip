// Shared setup for the tests. Nothing here talks to the network, the database or the real .env.
//
// The backend's modules import each other by path (config, database, Stripe...). To test one module on its own, a test
// replaces the modules it depends on BEFORE importing it, with node:test's mock.module(). That is why test files load
// the code they test with `await import(...)` after calling these helpers. Run with --experimental-test-module-mocks
// (npm test does).
import { mock } from 'node:test';

const SRC = new URL('../../src/', import.meta.url);

// The URL of a file in backend/src, the way mock.module wants it: src('core/config.ts')
export function src(path: string): string {
  return new URL(path, SRC).href;
}

// Replace a module in backend/src with an object of named exports. Call before importing anything that imports it
export function mock_src(path: string, namedExports: Record<string, unknown>): void {
  mock.module(src(path), { namedExports });
}

// What core/config.ts holds, as plain values and not the real file's getters, so no .env is ever read.
// Pass overrides for the setting a test is about
export function test_config(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    port: 5050,
    isProduction: false,
    logLevel: '',
    jwtSecret: 'test-jwt-secret-that-is-long-enough',
    postgres: { host: 'localhost', port: 5432, user: 'test', password: 'test', database: 'test' },
    tcgapiDevKey: '',
    cardsightAiKey: '',
    cardsightIsolateCard: true,
    cardsightMultiMode: 'grid',
    cardsightGridMax: 9,
    stripeSecretKey: 'sk_test_unit',
    stripeWebhookSecret: 'whsec_unit_test_secret',
    platformFeePercent: 0,
    frontendOrigin: 'https://deckflip.test',
    ebayEnvironment: 'sandbox',
    ebayMarketplaceId: 'EBAY_US',
    ebayClientId: 'client-id',
    ebayClientSecret: 'client-secret',
    ebayRuName: 'ru-name',
    ebayTokenKey: 'test-ebay-token-key',
    ebayVerificationToken: 'verification-token',
    ebayNotificationEndpoint: 'https://deckflip.test/api/ebay/account-deletion',
    ebayConfigured: true,
    ...overrides,
  };
}

export interface LogRecord {
  level: 'debug' | 'info' | 'warn' | 'error';
  category: string;
  message: string;
  data?: unknown;
}

let current_config: Record<string, unknown> = {};

// The config object the last quiet_app() installed. A test can change a setting on it, e.g. mocked_config().platformFeePercent = 5
export function mocked_config(): Record<string, unknown> {
  return current_config;
}

/*
 * Replaces config with test_config() and the logger with one that writes nothing (no terminal lines, no files in
 * backend/logs/) and remembers what it was given, so a test can check that something important was logged.
 * Call it first, before importing the module under test.
 *
 * @returns {Promise<LogRecord[]>} Every line logged so far. Empty it between tests with `logs.length = 0`
 */
export async function quiet_app(configOverrides: Record<string, unknown> = {}): Promise<LogRecord[]> {
  current_config = test_config(configOverrides);
  mock_src('core/config.ts', { config: current_config });

  // The real logger loaded under another URL, so its other exports (shape, preview, ...) still work for the code that uses them
  const actual = await import(`${src('core/logger.ts')}?actual`) as Record<string, unknown>;
  const logs: LogRecord[] = [];
  const make = (level: LogRecord['level'], category: string) => (message: string, data?: unknown) => {
    logs.push({ level, category, message, data });
  };
  mock_src('core/logger.ts', {
    ...actual,
    logger: (category: string) => ({
      debug: make('debug', category), info: make('info', category), warn: make('warn', category), error: make('error', category),
    }),
  });
  return logs;
}
