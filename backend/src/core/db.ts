// The Postgres connection every *.repo.ts file uses, through query().
// Tables are created two ways:
//   - db/init/*.sql runs once, when Docker first creates the database (npm run db:up / db:reset)
//   - initDatabase() below runs on every server start, so tables and columns added later reach existing databases

import pg from 'pg';
import { config } from './config.ts';
import { elapsed_ms, is_level_enabled, logger, shape } from './logger.ts';

const log = logger('db');

// One shared pool of connections, opened as queries need them
export const pool = new pg.Pool(config.postgres);

// When Postgres restarts, the pool's idle connections drop. An 'error' event with no listener would crash the whole server,
// so log it instead. The pool opens new connections by itself once the database is back
pool.on('error', (err) => {
  log.error('Lost an idle database connection', err);
});

// Card search (cards.repo.ts) counts a name as a fuzzy match from 40% similar instead of pg_trgm's default 60%,
// so a typo like 'charzard' still finds 'Charizard'. The setting only lasts per connection, so set it on each new one
pool.on('connect', (client) => {
  client.query('SET pg_trgm.word_similarity_threshold = 0.4')
    .catch((err) => log.error('Failed to set the card search threshold', err));
});

// Postgres sends NUMERIC columns (e.g. orders.net_payout) as strings. Turn them into JS numbers
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value) => Number(value));

// Run a parameterized query, e.g. query('SELECT * FROM users WHERE id = $1', [id])
// Always pass user input through params, never string concatenation, to prevent SQL injection
export async function query<T extends pg.QueryResultRow>(text: string, params?: unknown[]): Promise<T[]> {
  const started = performance.now();
  try {
    const result = await pool.query<T>(text, params);
    log_query(text, params, elapsed_ms(started), result.rowCount ?? result.rows.length, result.rows);
    return result.rows;
  }
  catch (err) {
    // A warning, not an error: some failures are expected and handled, like 23505 when a username is taken.
    // If the caller can't handle it, it logs its own error
    const pgErr = err as { message?: string; code?: string; detail?: string };
    log.warn(`${clip_sql(text)} failed after ${elapsed_ms(started)} ms`, {
      error: pgErr.message,
      code: pgErr.code,
      detail: pgErr.detail,
      params: params && hide_long_strings(params),
    });
    throw err;
  }
}

//--------------
// Query logging
//--------------
//   21:42:07.104 DEBUG db          9f2c1a7e SELECT * FROM existing_cards WHERE tcgplayer_id = $1 → 1 row in 2 ms
//                                           params: [675867]
//                                           rows: { tcgplayer_id: number, game: string, name: string, … }[1]

// Queries slower than this are logged as warnings, so they show up at any LOG_LEVEL
const SLOW_QUERY_MS = 500;
// SQL longer than this is cut in the line itself, and written out whole under it
const SQL_IN_MESSAGE = 120;

function log_query(text: string, params: unknown[] | undefined, ms: number, rowCount: number, rows: unknown[]): void {
  const slow = ms >= SLOW_QUERY_MS;
  if (!slow && !is_level_enabled('debug')) return;

  const sql = one_line(text);
  const data: Record<string, unknown> = {};
  if (sql.length > SQL_IN_MESSAGE) data.sql = sql;
  if (params && params.length > 0) data.params = hide_long_strings(params);
  if (rows.length > 0) data.rows = shape(rows);

  const message = `${clip_sql(text)} → ${rowCount} ${rowCount === 1 ? 'row' : 'rows'} in ${ms} ms`;
  if (slow) log.warn(`${message} (slow)`, data);
  else log.debug(message, data);
}

// Params have no names to hide secrets by, and users.repo.ts passes bcrypt and token hashes as params.
// Long strings are rarely worth reading anyway, so show only how long they are
function hide_long_strings(params: unknown[]): unknown[] {
  return params.map((param) => (typeof param === 'string' && param.length > 40 ? `[${param.length} chars]` : param));
}

function one_line(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

function clip_sql(sql: string): string {
  const line = one_line(sql);
  return line.length <= SQL_IN_MESSAGE ? line : `${line.slice(0, SQL_IN_MESSAGE)}…`;
}

// Create tables and columns that db/init/*.sql may not have made yet. Safe to run every start: each step is IF NOT EXISTS
export async function initDatabase(): Promise<void> {
  const createUsersTableQuery = `
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(50) UNIQUE NOT NULL,
      email VARCHAR(100) UNIQUE NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );
  `;
  // Profile details, added after users was created, so databases made before them get the columns too. Same as db/init/01_schema.sql
  const addUserProfileQueries = [
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name TEXT',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar BYTEA',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_type TEXT',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_updated_at TIMESTAMPTZ',
  ];
  const createRefreshTokensTableQuery = `
    CREATE TABLE IF NOT EXISTS refresh_tokens (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `;
  // Same as market_data_cache in db/init/01_schema.sql
  const createMarketDataCacheTableQuery = `
    CREATE TABLE IF NOT EXISTS market_data_cache (
      cache_key TEXT PRIMARY KEY,
      data JSONB,
      fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `;
  // Added after drafts was created, so databases made before it get the column too
  const addDraftCardsightIdQuery = `ALTER TABLE drafts ADD COLUMN IF NOT EXISTS cardsight_id TEXT;`;
  // Daily price points for the charts. Created here so an existing database picks them up
  // without db:reset, which would delete the imported card catalog.
  const createCardPriceDaysQuery = `
    CREATE TABLE IF NOT EXISTS card_price_days (
      tcgplayer_id INTEGER NOT NULL,
      printing TEXT NOT NULL,
      price_date TEXT NOT NULL,
      market_price NUMERIC(12, 2) NOT NULL,
      PRIMARY KEY (tcgplayer_id, printing, price_date)
    );
  `;
  const createCardPriceFetchesQuery = `
    CREATE TABLE IF NOT EXISTS card_price_fetches (
      tcgplayer_id INTEGER NOT NULL,
      printing TEXT NOT NULL,
      tcgapi_id INTEGER,
      fetched_on TEXT NOT NULL,
      PRIMARY KEY (tcgplayer_id, printing)
    );
  `;
  // The Editor can search sets before a card name is picked. Without this, that search reads every card (~300 ms)
  const createSetNameIndexQuery = `CREATE INDEX IF NOT EXISTS existing_cards_set_name_trgm ON existing_cards USING GIN (set_name gin_trgm_ops);`;
  // eBay publishing. Same as db/init/04_ebay.sql
  const createEbayAccountsQuery = `
    CREATE TABLE IF NOT EXISTS ebay_accounts (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      environment TEXT NOT NULL CHECK (environment IN ('sandbox', 'production')),
      ebay_user_id TEXT,
      ebay_username TEXT,
      refresh_token_enc TEXT NOT NULL,
      refresh_token_expires_at TIMESTAMPTZ NOT NULL,
      access_token_enc TEXT,
      access_token_expires_at TIMESTAMPTZ,
      scopes TEXT NOT NULL,
      fulfillment_policy_id TEXT,
      payment_policy_id TEXT,
      return_policy_id TEXT,
      merchant_location_key TEXT,
      ship_country TEXT,
      ship_postal_code TEXT,
      ship_city TEXT,
      ship_state TEXT,
      connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `;
  const createEbayOauthStatesQuery = `
    CREATE TABLE IF NOT EXISTS ebay_oauth_states (
      state TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `;
  const createEbayListingsQuery = `
    CREATE TABLE IF NOT EXISTS ebay_listings (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      draft_id INTEGER,
      tcgplayer_id INTEGER NOT NULL,
      printing TEXT NOT NULL,
      card_name TEXT NOT NULL,
      sku TEXT NOT NULL,
      offer_id TEXT,
      listing_id TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'ended')),
      title TEXT NOT NULL,
      price NUMERIC(12, 2) NOT NULL,
      environment TEXT NOT NULL CHECK (environment IN ('sandbox', 'production')),
      last_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      published_at TIMESTAMPTZ,
      ended_at TIMESTAMPTZ,
      UNIQUE (user_id, sku)
    );
  `;
  const createEbayListingsIndexQuery = `CREATE INDEX IF NOT EXISTS ebay_listings_user_status ON ebay_listings (user_id, status);`;
  // Offers on storefront cards. Same as db/init/05_offers.sql, which explains the columns. Keep the two in sync
  const createOffersTableQuery = `
    CREATE TABLE IF NOT EXISTS offers (
      id           SERIAL PRIMARY KEY,
      seller_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      buyer_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tcgplayer_id INTEGER NOT NULL,
      printing     TEXT NOT NULL,
      card_name    TEXT NOT NULL,
      card_image   TEXT,
      asking_price NUMERIC(12, 2),
      amount       NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
      note         TEXT,
      made_by      TEXT NOT NULL CHECK (made_by IN ('buyer', 'seller')),
      status       TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'accepted', 'declined', 'countered', 'withdrawn')),
      parent_id    INTEGER REFERENCES offers(id) ON DELETE CASCADE,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
      responded_at TIMESTAMPTZ,
      CHECK (seller_id <> buyer_id)
    );
  `;
  // One statement each: query() reads result.rows, which a multi-statement query doesn't have
  const createOffersIndexQueries = [
    'CREATE INDEX IF NOT EXISTS offers_seller ON offers (seller_id, created_at);',
    'CREATE INDEX IF NOT EXISTS offers_buyer ON offers (buyer_id, created_at);',
    `CREATE UNIQUE INDEX IF NOT EXISTS offers_one_pending ON offers (buyer_id, seller_id, tcgplayer_id, printing) WHERE status = 'pending';`,
  ];
  // Paying sellers and the messages about a sale. Same as db/init/06_payments.sql, which explains the columns. Keep the two in sync
  const createPaymentsQueries = [
    `CREATE TABLE IF NOT EXISTS payment_accounts (
      user_id           INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      stripe_account_id TEXT NOT NULL UNIQUE,
      ready             BOOLEAN NOT NULL DEFAULT false,
      created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
    );`,
    `CREATE TABLE IF NOT EXISTS payments (
      id                       SERIAL PRIMARY KEY,
      offer_id                 INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
      seller_id                INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      buyer_id                 INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount_cents             INTEGER NOT NULL CHECK (amount_cents >= 50),
      fee_cents                INTEGER NOT NULL DEFAULT 0 CHECK (fee_cents >= 0),
      currency                 TEXT NOT NULL DEFAULT 'usd',
      status                   TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'expired', 'failed')),
      stripe_session_id        TEXT UNIQUE,
      stripe_payment_intent_id TEXT,
      created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
      paid_at                  TIMESTAMPTZ
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS payments_one_paid ON payments (offer_id) WHERE status = 'paid';`,
    `CREATE UNIQUE INDEX IF NOT EXISTS payments_one_pending ON payments (offer_id) WHERE status = 'pending';`,
    'CREATE INDEX IF NOT EXISTS payments_offer ON payments (offer_id);',
    `CREATE TABLE IF NOT EXISTS order_messages (
      id         SERIAL PRIMARY KEY,
      offer_id   INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
      sender_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind       TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'address')),
      body       TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1500),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      read_at    TIMESTAMPTZ
    );`,
    'CREATE INDEX IF NOT EXISTS order_messages_thread ON order_messages (offer_id, id);',
    'CREATE INDEX IF NOT EXISTS order_messages_sender ON order_messages (sender_id, created_at);',
  ];
  try {
    await query(createUsersTableQuery);
    for (const profileQuery of addUserProfileQueries) await query(profileQuery);
    await query(createRefreshTokensTableQuery);
    await query(createMarketDataCacheTableQuery);
    await query(addDraftCardsightIdQuery);
    await query(createCardPriceDaysQuery);
    await query(createCardPriceFetchesQuery);
    await query(createSetNameIndexQuery);
    await query(createEbayAccountsQuery);
    await query(createEbayOauthStatesQuery);
    await query(createEbayListingsQuery);
    await query(createEbayListingsIndexQuery);
    await query(createOffersTableQuery);
    for (const indexQuery of createOffersIndexQueries) await query(indexQuery);
    for (const paymentsQuery of createPaymentsQueries) await query(paymentsQuery);
    log.info('Database tables verified/initialized successfully');
  }
  catch (err) {
    log.error('Failed to initialize database tables', err);
    throw err;
  }
}
