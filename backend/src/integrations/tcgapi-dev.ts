// TCGplayer prices from TCGAPI.dev, which mirrors TCGplayer's data. Our free plan allows 100 requests a day.
//   get_tcgPlayer_market_data: current price of one exact card and printing, for GET /api/market/data. 1 request
//   fetch_price_history:       last week of daily prices, for GET /api/market/trends. 1-2 requests, saved by price-history.ts

import { config } from '../core/config.ts';
import type { MarketData } from '../core/market-data.ts';

// One day of a card's market price, oldest first
export interface PricePoint {
  date: string; // YYYY-MM-DD
  marketPrice: number;
}

// One printing's prices. A card has one of these for each printing, e.g. 'Normal' and 'Reverse Holofoil'
type TcgapiPrice = {
  printing: string;
  market_price: number | null;
  market_price_as_of: string | null;
  low_price: number | null;
  median_price: number | null;
  lowest_with_shipping: number | null;
};

type TcgapiCard = {
  id: number;
  name: string;
  number: string | null;
  rarity: string | null;
  image_url: string | null;
  tcgplayer_id: number;
  total_listings: number | null;
  set_name: string | null;
  prices: TcgapiPrice[];
};

type TcgapiCardLookup = {
  data: TcgapiCard | null;
};

type TcgapiHistoryRow = {
  date: string;
  printing: string;
  market_price: number | null;
};

type TcgapiHistoryResponse = {
  data: TcgapiHistoryRow[];
};

// TCGAPI answers 429 when the daily limit is used up
export class TcgapiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'TcgapiError';
    this.status = status;
  }
}

async function tcgapi_get<T>(path: string): Promise<T | null> {
  const response = await fetch(`https://api.tcgapi.dev/v1${path}`, {
    headers: {
      'X-API-Key': config.tcgapiDevKey,
      'Accept': 'application/json',
    },
  });

  // The card isn't in TCGAPI's catalog
  if (response.status === 404) return null;

  if (!response.ok) {
    throw new TcgapiError(response.status, `TCGAPI history failed (HTTP ${response.status})`);
  }

  return await response.json() as T;
}

// Convert one card and one of its printings into our MarketData shape
function to_market_data(card: TcgapiCard, price: TcgapiPrice): MarketData {
  return {
    marketplace: 'TCGplayer',
    marketPrice: price.market_price,
    lowPrice: price.low_price,
    medianPrice: price.median_price,
    lowestWithShipping: price.lowest_with_shipping,
    listingsCount: card.total_listings,
    marketPriceAsOf: price.market_price_as_of,
    card: {
      name: card.name,
      setName: card.set_name,
      number: card.number,
      rarity: card.rarity,
      printing: price.printing,
      imageUrl: card.image_url,
      url: `https://www.tcgplayer.com/product/${card.tcgplayer_id}`,
      tcgplayerId: card.tcgplayer_id,
    },
  };
}

/*
 * Gets the TCGplayer market data for one exact card and printing. Uses 1 of our 100 daily requests.
 *
 * @param {number} tcgplayerId TCGplayer's id for the exact card, from the Editor
 * @param {string} printing The printing picked in the Editor, e.g. 'Reverse Holofoil'
 * @throws {TcgapiError} If TCGAPI answers with an error
 * @returns {Promise<MarketData | null>} The market data, or null if the card or that printing has no price
 */
async function get_tcgPlayer_market_data(tcgplayerId: number, printing: string): Promise<MarketData | null> {
  const lookup = await tcgapi_get<TcgapiCardLookup>(`/cards/tcgplayer/${tcgplayerId}`);
  const card = lookup?.data;
  // Never use another printing's price: a foil can be worth many times the normal card
  const price = card?.prices.find((entry) => entry.printing === printing);

  return card && price ? to_market_data(card, price) : null;
}

// Keep the rows for the printing the user owns. Holofoil and Reverse Holofoil are foil prices.
function rows_for_printing(rows: TcgapiHistoryRow[], printing: string): TcgapiHistoryRow[] {
  const priced = rows.filter((row) => typeof row.market_price === 'number' && row.market_price > 0 && row.date);
  const wanted = printing.trim().toLowerCase();
  const exact = priced.filter((row) => row.printing.trim().toLowerCase() === wanted);
  if (exact.length > 0) return exact;

  if (wanted.includes('foil') || wanted.includes('holo')) {
    const foil = priced.filter((row) => {
      const name = row.printing.toLowerCase();
      return name.includes('foil') || name.includes('holo');
    });
    if (foil.length > 0) return foil;
  }

  const counts = new Map<string, number>();
  for (const row of priced) {
    counts.set(row.printing, (counts.get(row.printing) ?? 0) + 1);
  }

  let best = '';
  let bestCount = -1;
  for (const [name, count] of counts) {
    if (count > bestCount) {
      best = name;
      bestCount = count;
    }
  }

  return priced.filter((row) => row.printing === best);
}

// Ask TCGAPI for this card's recent daily prices. Pass tcgapiId when we already know it so this is one request.
// https://tcgapi.dev/api/cards/ — GET /v1/cards/:id/history?range=month
export async function fetch_price_history(
  tcgplayerId: number,
  printing: string,
  tcgapiId: number | null,
): Promise<{ tcgapiId: number | null; points: PricePoint[] }> {
  let cardId = tcgapiId;
  if (cardId == null) {
    const card = await tcgapi_get<TcgapiCardLookup>(`/cards/tcgplayer/${tcgplayerId}`);
    cardId = card?.data?.id ?? null;
  }
  if (cardId == null) return { tcgapiId: null, points: [] };

  const history = await tcgapi_get<TcgapiHistoryResponse>(`/cards/${cardId}/history?range=month`);
  const rows = rows_for_printing(history?.data ?? [], printing);

  const byDate = new Map<string, number>();
  for (const row of rows) {
    if (row.market_price != null) byDate.set(row.date, row.market_price);
  }

  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() - 6);
  const cutoffIso = cutoff.toISOString().slice(0, 10);

  const points = [...byDate.entries()]
    .filter(([date]) => date >= cutoffIso)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, marketPrice]) => ({ date, marketPrice }));

  return { tcgapiId: cardId, points };
}
export {
  get_tcgPlayer_market_data
};
