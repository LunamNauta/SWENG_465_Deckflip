import type { Express, Request, Response } from 'express';
import * as dotenv from 'dotenv';
import type { MarketData } from './types.ts';
dotenv.config();

const API_KEY = process.env.TCGAPI_DEV_KEY!;

type TCGAPISearch_Data = {
  id: number;
  name: string;
  clean_name: string;
  number: string;
  rarity: string;
  tcgplayer_id: number;
  product_type: string;
  foil_only: number;
  total_listings: number;
  shipping_category_id: number;
  game_name: string;
  game_slug: string;
  set_name: string;
  printing: string;
  market_price: number;
  market_price_as_of: string;
  low_price: number;
  median_price: number;
  lowest_with_shipping: number;
  price_updated_at: string;
  image_url: string;
};

type TCGAPISearch_Meta = {
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
};

type TCGAPISearch_RateLimit = {
  daily_limit: number;
  daily_remaining: number;
  daily_reset: string;
};

type TCGAPISearch_Response = {
  data: TCGAPISearch_Data[];
  meta: TCGAPISearch_Meta;
  rate_limit: TCGAPISearch_RateLimit;
};

/* Example Result:
{
  data: [
    {
      id: 6803,
      name: 'Pikachu',
      clean_name: 'pikachu',
      number: '055/217',
      rarity: 'Common',
      tcgplayer_id: 675867,
      product_type: 'Cards',
      foil_only: 0,
      total_listings: 1435,
      shipping_category_id: 1,
      game_name: 'Pokemon',
      game_slug: 'pokemon',
      set_name: 'ME: Ascended Heroes',
      printing: 'Normal',
      market_price: 0.29,
      market_price_as_of: '2026-10-01',
      low_price: 0.01,
      median_price: 0.3,
      lowest_with_shipping: 0.01,
      price_updated_at: '2026-10-01T08:22:43.000Z',
      image_url: 'https://product-images.tcgplayer.com/fit-in/400x400/675867.jpg'
    }
  ],
  meta: { total: 621, page: 1, per_page: 1, has_more: true },
  rate_limit: {
    daily_limit: 100,
    daily_remaining: 96,
    daily_reset: '2026-10-02T00:00:00.000Z'
  }
}
*/

/*
 * Performs a fuzzy search in TCGAPI's database (which links back to TCGPlayer's database) for a card based on its name and game.
 * Other parameters could be added later, I think.
 *
 * @param {string} cardName The name of the card
 * @param {string} game: The name of the game
 * @param {number} perPage How many matching cards to return, best match first (default 1, TCGAPI max 200)
 * @throws {Error} If the fetch request fails
 * @throws {Error} If the HTTP code is not 200
 * @returns {Promise<TCGAPISearch_Response>} Info about the card
 */
async function tcgapi_dev_search(cardName: string, game: string, perPage: number = 1): Promise<TCGAPISearch_Response> {
  const API_URL = `https://api.tcgapi.dev/v1/search?q=${encodeURIComponent(cardName)}&game=${encodeURIComponent(game)}&per_page=${perPage}`;

  try {
    const response = await fetch(API_URL, {
      method: 'GET',
      headers: {
        'X-API-Key': API_KEY,
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`TCGAPI Search Error (HTTP): ${response.status}`);
    }

    const output = await response.json();
    return output;
  }
  catch (error) {
    throw new Error(`TCGAPI Search Error (Node): Status: ${error}`);
  }
}

// Convert one TCGAPI search result into our MarketData shape
function to_market_data(card: TCGAPISearch_Data): MarketData {
  return {
    marketplace: 'TCGplayer',
    marketPrice: card.market_price ?? null,
    lowPrice: card.low_price ?? null,
    medianPrice: card.median_price ?? null,
    lowestWithShipping: card.lowest_with_shipping ?? null,
    listingsCount: card.total_listings ?? null,
    marketPriceAsOf: card.market_price_as_of ?? null,
    card: {
      name: card.name,
      setName: card.set_name ?? null,
      number: card.number ?? null,
      rarity: card.rarity ?? null,
      printing: card.printing ?? null,
      imageUrl: card.image_url ?? null,
      url: `https://www.tcgplayer.com/product/${card.tcgplayer_id}`,
      tcgplayerId: card.tcgplayer_id ?? null,
    },
  };
}

// Function to get all TCGplayer market data for a card
// One search gives us every field, so this only uses 1 of our 100 daily requests
async function get_tcgPlayer_market_data(cardName: string, game: string): Promise<MarketData | null>{
  // Search TCGAPI for cards
  const cardResult = await tcgapi_dev_search(cardName, game);

  // Get the first card for now, might not be the right one
  const card = cardResult.data[0];

  if(!card){
    return null;
  }

  return to_market_data(card);
}


// Am going to move routes into /src/market
// Keep all api function here, /src/market/market.controller.ts will then call these functions as needed
// Routes should stay out of /src/external if possible
/*
function register_tcgapi_dev_search(app: Express): void {
  app.get('/api/external/tcgapi-dev-search', async (req: Request, res: Response): Promise<void> => {
    const card_name = req.query.card_name as string;
    const game_name = req.query.game_name as string;

    if (!card_name) {
      res.status(400).json({ error: 'Missing or invalid card_name.' });
      return;
    }

    if (!game_name) {
      res.status(400).json({ error: 'Missing or invalid game_name.' });
      return;
    }

    try {
      const json = await tcgapi_dev_search(card_name, game_name);
      res.status(200).json(json);
      return;
    }
    catch (error) {
      res.status(500).json({ error: 'No cards found matching query' });
      return;
    }
  });
}*/

// One day of a card's market price, oldest first
export interface PricePoint {
  date: string; // YYYY-MM-DD
  marketPrice: number;
}

type TcgapiCardLookup = {
  data: { id: number } | null;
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

// History is the same for the rest of the day, so don't spend another request every time a card is clicked
const HISTORY_TTL_MS = 6 * 60 * 60 * 1000;
const historyCache = new Map<string, { expires: number; points: PricePoint[] }>();

async function tcgapi_get<T>(path: string): Promise<T | null> {
  const response = await fetch(`https://api.tcgapi.dev/v1${path}`, {
    headers: {
      'X-API-Key': API_KEY,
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

// Every daily TCGplayer market price from the last 7 days.
// https://tcgapi.dev/api/cards/ — GET /v1/cards/:id/history?range=month
// The free key only includes about 7 days, so the chart is limited to that.
export async function get_price_history(tcgplayerId: number, printing: string): Promise<PricePoint[]> {
  const cacheKey = `${tcgplayerId}:${printing.trim().toLowerCase()}:month`;
  const cached = historyCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.points;

  const card = await tcgapi_get<TcgapiCardLookup>(`/cards/tcgplayer/${tcgplayerId}`);
  if (!card?.data?.id) return [];

  const history = await tcgapi_get<TcgapiHistoryResponse>(`/cards/${card.data.id}/history?range=month`);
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

  historyCache.set(cacheKey, { expires: Date.now() + HISTORY_TTL_MS, points });
  return points;
}

export {
  tcgapi_dev_search,
  get_tcgPlayer_market_data
}
