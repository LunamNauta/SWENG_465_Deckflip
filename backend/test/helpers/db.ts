// A real Postgres for the integration tests, and the safety rules around it.
//
// WHICH DATABASE: never the one the app uses. The tests build and empty their own database, named deckflip_test by
// default. Set TEST_POSTGRES_DB to use another name, but the name MUST end in "_test": this file refuses anything else,
// so a mistyped setting can never wipe real data. The server, user and password come from TEST_POSTGRES_HOST / _PORT /
// _USER / _PASSWORD, falling back to POSTGRES_HOST / _PORT / _USER / _PASSWORD (backend/.env, which `npm run test:integration` loads).
// The database is created if it does not exist, so the user needs permission to CREATE DATABASE (the Docker one has it).
//
// The tables come from the same files the app uses: db/init/01 to 06 (not 99_mockData.sql), then initDatabase().
// Test files must run one at a time, because they share this database (the npm script passes --test-concurrency=1).
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { quiet_app } from './mocks.ts';
import type { LogRecord } from './mocks.ts';

const INIT_DIR = new URL('../../db/init/', import.meta.url);
const INIT_FILES = ['01_schema.sql', '02_existing_cards.sql', '03_tcgplayer.sql', '04_ebay.sql', '05_offers.sql', '06_payments.sql'];

function setting(name: string, fallback: string): string {
  return process.env[`TEST_POSTGRES_${name}`] ?? process.env[`POSTGRES_${name}`] ?? fallback;
}

export interface TestDb {
  query: <T extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params?: unknown[]) => Promise<T[]>;
  pool: pg.Pool;
  logs: LogRecord[];
  // Empties every table and restarts the ids at 1. Call in beforeEach
  reset_data: () => Promise<void>;
  make_user: (username: string) => Promise<number>;
  publish_card: (sellerId: number, card: { tcgplayerId: number; printing: string; cardName: string; price: number | null }) => Promise<void>;
  close: () => Promise<void>;
}

/*
 * Points the app's database module at the test database, builds the tables, and hands back helpers.
 * Call once at the top of an integration test file, before importing the code under test.
 */
export async function use_test_database(): Promise<TestDb> {
  const database = process.env.TEST_POSTGRES_DB ?? 'deckflip_test';
  if (!/_test$/.test(database)) {
    throw new Error(`Refusing to run integration tests on database "${database}". Its name must end in _test, because the tests empty it.`);
  }
  const postgres = {
    host: setting('HOST', '127.0.0.1'),
    port: Number(setting('PORT', '5432')),
    user: setting('USER', 'postgres'),
    password: setting('PASSWORD', ''),
    database,
  };

  // Make the database if it is not there yet, through the server's maintenance database
  const admin = new pg.Pool({ ...postgres, database: 'postgres' });
  try {
    const found = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (found.rows.length === 0) await admin.query(`CREATE DATABASE "${database}"`);
  }
  catch (err) {
    throw new Error(`Could not reach Postgres at ${postgres.host}:${postgres.port} as ${postgres.user} to make the test database "${database}": ${(err as Error).message}\nStart the database (npm run db:up) or set TEST_POSTGRES_HOST / _PORT / _USER / _PASSWORD.`);
  }
  finally {
    await admin.end();
  }

  // The app's own db.ts, aimed at the test database
  const logs = await quiet_app({ postgres });
  const db = await import('../../src/core/db.ts');

  // A clean slate, built from the same files a new Docker database is built from
  await db.pool.query('DROP SCHEMA public CASCADE');
  await db.pool.query('CREATE SCHEMA public');
  for (const file of INIT_FILES) await db.pool.query(readFileSync(new URL(file, INIT_DIR), 'utf8'));
  await db.initDatabase();

  return {
    query: db.query as TestDb['query'],
    pool: db.pool as unknown as pg.Pool,
    logs,
    reset_data: async () => {
      await db.pool.query('TRUNCATE users RESTART IDENTITY CASCADE'); // everything that belongs to a user goes with it
      await db.pool.query('TRUNCATE order_messages, payments, offers RESTART IDENTITY CASCADE');
      logs.length = 0;
    },
    make_user: async (username) => {
      const rows = await db.query<{ id: number }>(
        'INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3) RETURNING id',
        [username, `${username}@example.com`, 'not-a-real-hash'],
      );
      return rows[0]!.id;
    },
    publish_card: async (sellerId, card) => {
      await db.query(
        `INSERT INTO inventories (user_id, card_id, card_name, printing, card_image, price, card_status)
         VALUES ($1, $2::int[], $3::text[], $4::text[], $5::text[], $6::numeric[], $7::text[])`,
        [sellerId, [card.tcgplayerId], [card.cardName], [card.printing], [''], [card.price], ['Published']],
      );
    },
    close: async () => { await db.pool.end(); },
  };
}
