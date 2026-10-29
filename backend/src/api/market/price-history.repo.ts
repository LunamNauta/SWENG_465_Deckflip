// SQL for card_price_days (one row per card, printing and day) and card_price_fetches (when TCGAPI was last asked)
import { pool, query } from '../../core/db.ts';
import type { PricePoint } from '../../integrations/tcgapi-dev.ts';

export interface SavedPrices {
  fetchedOn: string;
  tcgapiId: number | null;
  points: PricePoint[];
}

// The saved week for this card, or null if TCGAPI has never been asked
export async function db_get_saved_prices(tcgplayerId: number, printing: string): Promise<SavedPrices | null> {
  const meta = await query<{ fetched_on: string; tcgapi_id: number | null }>(
    `SELECT fetched_on, tcgapi_id FROM card_price_fetches WHERE tcgplayer_id = $1 AND printing = $2`,
    [tcgplayerId, printing],
  );
  const saved = meta[0];
  if (!saved) return null;

  const days = await query<{ price_date: string; market_price: number }>(
    `SELECT price_date, market_price FROM card_price_days
     WHERE tcgplayer_id = $1 AND printing = $2
     ORDER BY price_date`,
    [tcgplayerId, printing],
  );

  return {
    fetchedOn: saved.fetched_on,
    tcgapiId: saved.tcgapi_id,
    points: days.map((day) => ({ date: day.price_date, marketPrice: day.market_price })),
  };
}

// Replace this card's saved week and record that TCGAPI was called today
export async function db_save_prices(
  tcgplayerId: number,
  printing: string,
  tcgapiId: number | null,
  fetchedOn: string,
  points: PricePoint[],
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO card_price_fetches (tcgplayer_id, printing, tcgapi_id, fetched_on)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (tcgplayer_id, printing) DO UPDATE SET
         tcgapi_id = EXCLUDED.tcgapi_id,
         fetched_on = EXCLUDED.fetched_on`,
      [tcgplayerId, printing, tcgapiId, fetchedOn],
    );
    await client.query(
      'DELETE FROM card_price_days WHERE tcgplayer_id = $1 AND printing = $2',
      [tcgplayerId, printing],
    );
    for (const point of points) {
      await client.query(
        `INSERT INTO card_price_days (tcgplayer_id, printing, price_date, market_price)
         VALUES ($1, $2, $3, $4)`,
        [tcgplayerId, printing, point.date, point.marketPrice],
      );
    }
    await client.query('COMMIT');
  }
  catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
  finally {
    client.release();
  }
}
