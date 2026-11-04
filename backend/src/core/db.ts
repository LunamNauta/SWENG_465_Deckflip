// The Postgres connection every *.repo.ts file uses, through query().
// Tables are created two ways:
//   - db/init/*.sql runs once, when Docker first creates the database (npm run db:up / db:reset)
//   - initDatabase() below runs on every server start, so tables and columns added later reach existing databases

import pg from 'pg';
import { config } from './config.ts';

// One shared pool of connections, opened as queries need them
export const pool = new pg.Pool(config.postgres);

// When Postgres restarts, the pool's idle connections drop. An 'error' event with no listener would crash the whole server,
// so log it instead. The pool opens new connections by itself once the database is back
pool.on('error', (err) => {
  console.error('Lost an idle database connection:', err.message);
});

// Card search (cards.repo.ts) counts a name as a fuzzy match from 40% similar instead of pg_trgm's default 60%,
// so a typo like 'charzard' still finds 'Charizard'. The setting only lasts per connection, so set it on each new one
pool.on('connect', (client) => {
  client.query('SET pg_trgm.word_similarity_threshold = 0.4')
    .catch((err) => console.error('Failed to set the card search threshold:', err));
});

// Postgres sends NUMERIC columns (e.g. orders.net_payout) as strings. Turn them into JS numbers
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value) => Number(value));

// Run a parameterized query, e.g. query('SELECT * FROM users WHERE id = $1', [id])
// Always pass user input through params, never string concatenation, to prevent SQL injection
export async function query<T extends pg.QueryResultRow>(text: string, params?: unknown[]): Promise<T[]> {
  const result = await pool.query<T>(text, params);
  return result.rows;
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
  try {
    await query(createUsersTableQuery);
    await query(createRefreshTokensTableQuery);
    await query(createMarketDataCacheTableQuery);
    await query(addDraftCardsightIdQuery);
    await query(createCardPriceDaysQuery);
    await query(createCardPriceFetchesQuery);
    await query(createSetNameIndexQuery);
    console.log('Database tables verified/initialized successfully.');
  }
  catch (err) {
    console.error('Failed to initialize database tables:', err);
    throw err;
  }
}
