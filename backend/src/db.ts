import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// backend/.env is the source of truth. override replaces keys already set in the shell,
// so a restarted server does not keep an old eBay sandbox key.
dotenv.config({
  path: path.join(path.dirname(fileURLToPath(import.meta.url)), '../.env'),
  override: true,
});

// DB connection
export const pool = new pg.Pool(
  {
      host: process.env.POSTGRES_HOST ?? 'localhost',
      port: Number(process.env.POSTGRES_PORT),
      user: process.env.POSTGRES_USER,
      password: process.env.POSTGRES_PASSWORD,
      database: process.env.POSTGRES_DB,
    }
);

// Card search (cards.repo.ts) counts a name as a fuzzy match from 40% similar instead of pg_trgm's default 60%,
// so a typo like 'charzard' still finds 'Charizard'. The setting only lasts per connection, so set it on each new one
pool.on('connect', (client) => {
  client.query('SET pg_trgm.word_similarity_threshold = 0.4')
    .catch((err) => console.error('Failed to set the card search threshold:', err));
});

// Ensures NUMBER values are returned as numbers and not strings
// setTypeParser(typeId, func()) // Says when a colume returns of type typeId run func()
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value) => Number(value));

// Run a parameterized query, e.g. query('SELECT * FROM users WHERE id = $1', [id])
// Always pass user input through params, never string concatenation, to prevent SQL injection
export async function query<T extends pg.QueryResultRow>(text: string, params?: unknown[]): Promise<T[]> {
  const result = await pool.query<T>(text, params);
  return result.rows;
}

// Automatically initialize database tables (like users) if they don't exist yet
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
  try {
    await query(createUsersTableQuery);
    await query(createRefreshTokensTableQuery);
    await query(createCardPriceDaysQuery);
    await query(createCardPriceFetchesQuery);
    console.log('Database tables verified/initialized successfully.');
  }
  catch (err) {
    console.error('Failed to initialize database tables:', err);
    throw err;
  }
}
