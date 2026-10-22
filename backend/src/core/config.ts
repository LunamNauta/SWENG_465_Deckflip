// Every setting from backend/.env, loaded once and read from here.
// Import config instead of reading process.env, so there's one list of what the backend needs.

import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// backend/.env is the source of truth. override replaces keys already set in the shell,
// so a restarted server never keeps an old value
dotenv.config({
  path: path.join(path.dirname(fileURLToPath(import.meta.url)), '../../.env'),
  override: true,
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
};
