// A saved card's daily TCGplayer prices for the Analytics charts (GET /api/market/trends).
// TCGAPI (100 requests a day) is asked at most once a day per card; the rest comes from card_price_days
import { fetch_price_history } from '../../integrations/tcgapi-dev.ts';
import type { PricePoint } from '../../integrations/tcgapi-dev.ts';
import { db_get_saved_prices, db_save_prices } from './price-history.repo.ts';

// Two chart loads for the same card at once should share one TCGAPI call
const inFlight = new Map<string, Promise<PricePoint[]>>();

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

// The card's saved daily prices. TCGAPI is called only when this card has not been fetched yet today.
export function get_price_history(tcgplayerId: number, printing: string): Promise<PricePoint[]> {
  const key = `${tcgplayerId}:${printing}`;
  const pending = inFlight.get(key);
  if (pending) return pending;

  const run = load_price_history(tcgplayerId, printing).finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, run);
  return run;
}

async function load_price_history(tcgplayerId: number, printing: string): Promise<PricePoint[]> {
  const today = todayUtc();
  const saved = await db_get_saved_prices(tcgplayerId, printing);
  if (saved && saved.fetchedOn === today) return saved.points;

  const fresh = await fetch_price_history(tcgplayerId, printing, saved?.tcgapiId ?? null);
  await db_save_prices(tcgplayerId, printing, fresh.tcgapiId, today, fresh.points);
  return fresh.points;
}
