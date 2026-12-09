// Every setting from backend/.env, loaded once and read from here.
// Import config instead of reading process.env, so there's one list of what the backend needs.

import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// backend/.env is the source of truth. override replaces keys already set in the shell,
// so a restarted server never keeps an old value. quiet stops dotenv printing its own line on every start,
// which got mixed into the logs (core/logger.ts)
dotenv.config({
  path: path.join(path.dirname(fileURLToPath(import.meta.url)), '../../.env'),
  override: true,
  quiet: true,
});

// The server can't run without these, so stop at startup instead of failing on the first request
function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} environment variable is not defined. Add it to backend/.env`);
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT) || 5050,
  isProduction: process.env.NODE_ENV === 'production',

  // Lowest level core/logger.ts writes: debug, info, warn or error. Empty means debug in development, info in production
  logLevel: process.env.LOG_LEVEL?.trim().toLowerCase() ?? '',

  // Signs the 15 minute access tokens (users.controller.ts) and checks them (core/auth.middleware.ts).
  // A getter so scripts that never sign tokens (npm run cards:import) don't need it
  get jwtSecret(): string {
    return required('JWT_SECRET');
  },

  // Postgres in Docker (docker-compose.yml)
  postgres: {
    host: process.env.POSTGRES_HOST ?? 'localhost',
    port: Number(process.env.POSTGRES_PORT),
    user: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
    database: process.env.POSTGRES_DB,
  },

  // Third-party API keys. Optional, so the app still starts without them; only that API's requests fail
  tcgapiDevKey: process.env.TCGAPI_DEV_KEY ?? '', // TCGplayer prices, 100 requests a day
  cardsightAiKey: process.env.CARDSIGHT_AI_KEY ?? '', // Card scanning and eBay prices, 750 requests a month
  // Crop and straighten scanned cards before sending them to CardSight (integrations/cardsight/isolate-card.ts)
  cardsightIsolateCard: process.env.CARDSIGHT_ISOLATE_CARD !== 'false',
  // Photos with several cards: 'grid' sends the cards as one picture per batch (fewest requests), 'individual' sends each card
  // on its own (one request per card, but every result is certain to belong to its card). A bad value means 'grid'
  get cardsightMultiMode(): 'grid' | 'individual' {
    return process.env.CARDSIGHT_MULTI_MODE?.trim().toLowerCase() === 'individual' ? 'individual' : 'grid';
  },
  // Most cards in one grid picture. Larger photos are split into balanced batches. 2 to 18, default 9
  get cardsightGridMax(): number {
    return Math.min(18, Math.max(2, Math.trunc(Number(process.env.CARDSIGHT_GRID_MAX)) || 9));
  },

  // Stripe payments (integrations/stripe.ts, api/stripe/). Getters, read on every use like the code they replaced,
  // so checkout reports "not set" instead of the server refusing to start
  get stripeSecretKey(): string {
    return process.env.STRIPE_SECRET_KEY?.trim() ?? '';
  },
  get stripeWebhookSecret(): string {
    return process.env.STRIPE_WEBHOOK_SECRET?.trim() ?? '';
  },
  // The cut Deckflip keeps from each sale paid through Connect, as a percent of the sale (0 to 30). Defaults to 0, so the
  // seller gets the whole amount and Deckflip pays Stripe's processing fee out of its own balance. See api/payments/
  get platformFeePercent(): number {
    const percent = Number(process.env.PLATFORM_FEE_PERCENT);
    return Number.isFinite(percent) && percent > 0 ? Math.min(percent, 30) : 0;
  },
  // Where Stripe sends the user back after checkout, and where the eBay connect flow sends the user back
  get frontendOrigin(): string {
    return (process.env.FRONTEND_ORIGIN || 'http://localhost:3000').replace(/\/$/, '');
  },

  // eBay publishing (integrations/ebay/, api/ebay/). Getters like Stripe's: the server still starts without them,
  // and the eBay endpoints say what's missing instead
  // sandbox (default) or production. Sandbox and production have separate keys, sellers and listings
  get ebayEnvironment(): 'sandbox' | 'production' {
    return process.env.EBAY_ENVIRONMENT?.trim().toLowerCase() === 'production' ? 'production' : 'sandbox';
  },
  // The eBay marketplace we list on. Only EBAY_US is supported for now: card conditions, fees and categories are US-specific
  ebayMarketplaceId: 'EBAY_US',
  get ebayClientId(): string {
    return process.env.EBAY_CLIENT_ID?.trim() ?? '';
  },
  get ebayClientSecret(): string {
    return process.env.EBAY_CLIENT_SECRET?.trim() ?? '';
  },
  // The RuName from the eBay developer portal (User Tokens > Get a Token from eBay via Your Application).
  // eBay's sign-in page sends the seller back to the "accept URL" saved with it, which must be this backend's /api/ebay/callback
  get ebayRuName(): string {
    return process.env.EBAY_RU_NAME?.trim() ?? '';
  },
  // Encrypts the sellers' eBay tokens in the database. Any long random string. Defaults to JWT_SECRET, but a separate key
  // means changing JWT_SECRET (which signs everyone out) doesn't also disconnect everyone's eBay account
  get ebayTokenKey(): string {
    return process.env.EBAY_TOKEN_KEY?.trim() || process.env.JWT_SECRET?.trim() || '';
  },
  // For eBay's account deletion notifications (api/ebay/ebay.controller.ts). Both are typed into the developer portal too
  get ebayVerificationToken(): string {
    return process.env.EBAY_VERIFICATION_TOKEN?.trim() ?? '';
  },
  get ebayNotificationEndpoint(): string {
    return process.env.EBAY_NOTIFICATION_ENDPOINT?.trim() ?? '';
  },
  // True when sellers can connect: all three values from the developer portal are set
  get ebayConfigured(): boolean {
    return this.ebayClientId !== '' && this.ebayClientSecret !== '' && this.ebayRuName !== '';
  },
};
