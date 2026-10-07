import 'dotenv/config';
import pg from 'pg';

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
  try {
    await query(createUsersTableQuery);
    await query(createRefreshTokensTableQuery);
    console.log('Database tables verified/initialized successfully.');
  }
  catch (err) {
    console.error('Failed to initialize database tables:', err);
    throw err;
  }
}
