// SQL for market_data_cache: saved API results, keyed like 'ebay:card:<id>' or 'tcgplayer:card:<id>:<printing>'. Used by market.service.ts
import { query } from '../../core/db.ts';

// A saved API result. data is null when the API had nothing for the card
export interface CachedResult<T> {
  data: T | null;
  ageMs: number; // How long ago it was saved
}

// Get the saved result for cacheKey, or undefined if nothing is saved. The caller decides if it's too old
export async function db_get_cached<T>(cacheKey: string): Promise<CachedResult<T> | undefined> {
  const rows = await query<{ data: T | null; age_ms: number }>(
    `SELECT data, EXTRACT(EPOCH FROM now() - fetched_at) * 1000 AS age_ms FROM market_data_cache WHERE cache_key = $1`,
    [cacheKey]
  );
  const row = rows[0];
  return row ? { data: row.data, ageMs: Number(row.age_ms) } : undefined;
}

// Save (or replace) a result for cacheKey, timestamped now
export async function db_save_cached<T>(cacheKey: string, data: T | null): Promise<void> {
  await query(
    `INSERT INTO market_data_cache (cache_key, data, fetched_at) VALUES ($1, $2, now())
     ON CONFLICT (cache_key) DO UPDATE SET data = EXCLUDED.data, fetched_at = EXCLUDED.fetched_at`,
    [cacheKey, JSON.stringify(data)]
  );
}
