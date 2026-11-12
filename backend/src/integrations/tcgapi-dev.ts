// TCGplayer prices from TCGAPI.dev, which mirrors TCGplayer's data. Our free plan allows 100 requests a day.
//   get_tcgPlayer_market_data: current price of one exact card and printing, for GET /api/market/data. 1 request
//   fetch_price_history:       last week of daily prices, for GET /api/market/trends. 1-2 requests, saved by price-history.ts

import { config } from '../core/config.ts';
import { logged_fetch } from '../core/logged-fetch.ts';
import type { MarketData } from '../core/market-data.ts';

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
async function tcgapi_dev_search(
  cardName: string,
  game: string,
  perPage: number = 1,
  sort: 'relevance' | 'price_asc' | 'price_desc' | 'name' = 'relevance',
): Promise<TCGAPISearch_Response> {
  const params = new URLSearchParams({
    q: cardName,
    game,
    per_page: String(perPage),
    sort,
  });
  const API_URL = `https://api.tcgapi.dev/v1/search?${params}`;

  try {
    const response = await logged_fetch('tcgapi', API_URL, {
      method: 'GET',
      headers: {
        'X-API-Key': config.tcgapiDevKey,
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
function to_market_data(card: TCGAPISearch_Data, priceLevels: MarketData['priceLevels'] = []): MarketData {
  return {
    marketplace: 'TCGplayer',
    marketPrice: card.market_price ?? null,
    lowPrice: card.low_price ?? null,
    medianPrice: card.median_price ?? null,
    lowestWithShipping: card.lowest_with_shipping ?? null,
    listingsCount: card.total_listings ?? null,
    marketPriceAsOf: card.market_price_as_of ?? null,
    priceLevels,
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

// Name search for Pricing. Uses relevance so the first hit is the best match, not the cheapest junk product.
async function get_tcgPlayer_market_data(cardName: string, game: string): Promise<MarketData | null>{
  const cardResult = await tcgapi_dev_search(cardName, game, 1, 'relevance');
  const card = cardResult.data[0];
  if (!card) return null;
  return to_market_data(card);
}

type TcgapiPriceRow = {
  printing: string;
  market_price: number | null;
  low_price: number | null;
  median_price: number | null;
  lowest_with_shipping: number | null;
  market_price_as_of: string | null;
};

type TcgapiCardByTcgplayer = {
  data: {
    id: number;
    name: string;
    number: string | null;
    rarity: string | null;
    image_url: string | null;
    tcgplayer_id: number;
    total_listings: number;
    set_name: string;
    prices?: TcgapiPriceRow[];
  } | null;
};

// Exact product from inventory (tcgplayer id). priceLevels are this card's current lows, not other products.
async function get_tcgPlayer_market_data_by_id(tcgplayerId: number, printing?: string): Promise<MarketData | null> {
  const lookup = await tcgapi_get<TcgapiCardByTcgplayer>(`/cards/tcgplayer/${tcgplayerId}`);
  const card = lookup?.data;
  if (!card) return null;

  const prices = card.prices ?? [];
  const wanted = printing?.trim().toLowerCase() ?? '';
  const matched = wanted
    ? prices.find((row) => row.printing.trim().toLowerCase() === wanted)
    : prices[0];
  // A foil can be worth many times the normal card, so a requested printing with no price is a miss
  if (!matched) return null;

  // One row per printing that has a low listing price, cheapest first
  const priceLevels = prices
    .filter((row) => typeof row.low_price === 'number' && row.low_price > 0)
    .sort((a, b) => (a.low_price ?? 0) - (b.low_price ?? 0))
    .map((row) => ({
      price: row.low_price as number,
      listingsCount: card.total_listings ?? 0,
      label: row.printing,
    }));

  // If only one printing, still show useful current prices for this exact card
  if (priceLevels.length <= 1 && matched) {
    const levels: MarketData['priceLevels'] = [];
    if (matched.low_price != null && matched.low_price > 0) {
      levels.push({ price: matched.low_price, listingsCount: card.total_listings, label: 'Lowest listing' });
    }
    if (matched.lowest_with_shipping != null && matched.lowest_with_shipping > 0) {
      levels.push({ price: matched.lowest_with_shipping, listingsCount: card.total_listings, label: 'Lowest with shipping' });
    }
    if (matched.median_price != null && matched.median_price > 0) {
      levels.push({ price: matched.median_price, listingsCount: card.total_listings, label: 'Median listing' });
    }
    if (matched.market_price != null && matched.market_price > 0) {
      levels.push({ price: matched.market_price, listingsCount: card.total_listings, label: 'Market price' });
    }
    return {
      marketplace: 'TCGplayer',
      marketPrice: matched.market_price,
      lowPrice: matched.low_price,
      medianPrice: matched.median_price,
      lowestWithShipping: matched.lowest_with_shipping,
      listingsCount: card.total_listings,
      marketPriceAsOf: matched.market_price_as_of,
      priceLevels: levels,
      card: {
        name: card.name,
        setName: card.set_name,
        number: card.number,
        rarity: card.rarity,
        printing: matched.printing,
        imageUrl: card.image_url,
        url: `https://www.tcgplayer.com/product/${card.tcgplayer_id}`,
        tcgplayerId: card.tcgplayer_id,
      },
    };
  }

  return {
    marketplace: 'TCGplayer',
    marketPrice: matched?.market_price ?? null,
    lowPrice: matched?.low_price ?? null,
    medianPrice: matched?.median_price ?? null,
    lowestWithShipping: matched?.lowest_with_shipping ?? null,
    listingsCount: card.total_listings,
    marketPriceAsOf: matched?.market_price_as_of ?? null,
    priceLevels,
    card: {
      name: card.name,
      setName: card.set_name,
      number: card.number,
      rarity: card.rarity,
      printing: matched?.printing ?? null,
      imageUrl: card.image_url,
      url: `https://www.tcgplayer.com/product/${card.tcgplayer_id}`,
      tcgplayerId: card.tcgplayer_id,
    },
  };
}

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
  const response = await logged_fetch('tcgapi', `https://api.tcgapi.dev/v1${path}`, {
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

// One card from GET /v1/prices/top-movers. price_change is the percent move for the period we asked for.
export interface TcgapiTopMover {
  tcgplayerId: number;
  name: string;
  setName: string;
  imageUrl: string | null;
  printing: string;
  gameSlug: string;
  marketPrice: number;
  changePercent: number;
}

type TcgapiTopMoverRow = {
  tcgplayer_id?: number;
  name?: string;
  set_name?: string;
  image_url?: string | null;
  printing?: string;
  product_type?: string;
  game_slug?: string;
  market_price?: number;
  price_change?: number | null;
};

// Biggest TCGplayer gainers or losers over the last 7 days. One request.
// https://tcgapi.dev/api/prices/ — GET /v1/prices/top-movers?period=7d
export async function fetch_top_movers(game: 'pokemon' | 'magic', direction: 'up' | 'down'): Promise<TcgapiTopMover[]> {
  const params = new URLSearchParams({
    game,
    direction,
    period: '7d',
    type: 'Cards',
    limit: '20',
  });
  const body = await tcgapi_get<{ data: TcgapiTopMoverRow[] }>(`/prices/top-movers?${params}`);
  const rows = Array.isArray(body?.data) ? body.data : [];
  const movers: TcgapiTopMover[] = [];
  for (const row of rows) {
    if (row.product_type && row.product_type !== 'Cards') continue;
    if (row.game_slug !== game) continue;
    if (typeof row.tcgplayer_id !== 'number' || typeof row.market_price !== 'number') continue;
    if (typeof row.price_change !== 'number' || row.name == null || row.set_name == null) continue;
    if (/\b(pack|booster|box|bundle|case|tin)\b/i.test(row.name)) continue;
    movers.push({
      tcgplayerId: row.tcgplayer_id,
      name: row.name,
      setName: row.set_name,
      imageUrl: row.image_url ?? null,
      printing: row.printing || 'Normal',
      gameSlug: row.game_slug,
      marketPrice: row.market_price,
      changePercent: row.price_change,
    });
  }
  return movers;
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
  tcgapi_dev_search,
  get_tcgPlayer_market_data,
  get_tcgPlayer_market_data_by_id,
};
