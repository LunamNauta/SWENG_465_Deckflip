// Market logic that's more than one API call.
//   eBay prices with saving, so CardSight (750 requests a month) is asked as rarely as possible
//   Portfolio totals and top movers for GET /api/market/trends, from each saved card's daily prices
//
// eBay:
// Order of checks for each card:
//   1. CardSight id: the scanned one, else a saved search result, else search CardSight (1-2 requests)
//   2. Price: a saved one from the last day, else ask CardSight (1 request)
// Saved results live in the market_data_cache table (market.repo.ts). "Nothing found" is saved too, for a day

import { find_cardsight_card_id, get_ebay_market_data } from '../../integrations/cardsight/ebay.ts';
import type { MarketData } from '../../core/market-data.ts';
import type { Game } from '../../core/games.ts';
import { logger } from '../../core/logger.ts';
import { get_tcgPlayer_market_data_by_id, tcgapi_dev_search, type PricePoint } from '../../integrations/tcgapi-dev.ts';
import { db_get_cached, db_save_cached } from './market.repo.ts';
import type { CachedResult } from './market.repo.ts';

const log = logger('market');

const DAY_MS = 24 * 60 * 60 * 1000;

// CardSight's sales data is already days old, so a price saved for a day loses nothing
const PRICE_MAX_AGE_MS = DAY_MS;
// A card's CardSight id never changes, so a search result can be kept much longer
const MATCH_MAX_AGE_MS = 30 * DAY_MS;
// "Nothing found" is only kept a day, so a card that gets sales (or a fixed search) shows up soon
const MISS_MAX_AGE_MS = DAY_MS;

export interface EbayCardLookup {
  cardsightId: string; // '' when the card wasn't scanned. Then the name, set and number are searched instead
  cardName: string;
  game: string;
  setName: string;
  cardNumber: string;
}

// True if a saved result can be used instead of asking CardSight again
function is_fresh<T>(saved: CachedResult<T> | undefined, maxAgeMs: number): saved is CachedResult<T> {
  if (!saved) return false;
  return saved.ageMs < (saved.data === null ? Math.min(maxAgeMs, MISS_MAX_AGE_MS) : maxAgeMs);
}

// The CardSight id for the card: the scanned one, a saved search result, or a new search (1-2 requests)
async function resolve_cardsight_id(card: EbayCardLookup): Promise<string | null> {
  if (card.cardsightId) return card.cardsightId;

  // The name keeps its case ('Charizard ex' and 'Charizard EX' are different cards); the rest is lowercased
  const key = `ebay:match:${[card.game.toLowerCase(), card.cardName.trim(), card.setName.trim().toLowerCase(), card.cardNumber.trim().toLowerCase()].join('|')}`;
  const saved = await db_get_cached<string>(key);
  if (is_fresh(saved, MATCH_MAX_AGE_MS)) return saved.data;

  const found = await find_cardsight_card_id(card.cardName, card.game, card.setName, card.cardNumber);
  await db_save_cached(key, found);
  return found;
}

/*
 * eBay market data for a card, saved for a day so repeat visits cost nothing.
 * CardSight requests used: scanned card 0-1, typed card 0-3 the first time, 0-1 after that.
 *
 * @param {EbayCardLookup} card The card from the Pricing screen
 * @throws {Error} If a CardSight request fails
 * @returns {Promise<MarketData | null>} The market data, or null if the card isn't found or has no eBay sales
 */
export async function get_ebay_market_data_cached(card: EbayCardLookup, roughPrice: number): Promise<MarketData | null> {
  const cardsightId = await resolve_cardsight_id(card);
  if (!cardsightId) return null;

  const key = `ebay:card:${cardsightId}`;
  const saved = await db_get_cached<MarketData>(key);
  if (is_fresh(saved, PRICE_MAX_AGE_MS)) return saved.data;

  const data = await get_ebay_market_data(cardsightId, roughPrice);
  await db_save_cached(key, data);
  return data;
}

/*
 * TCGplayer market data for one exact product, saved for a day so reopening Inventory
 * doesn't spend another of the 100 daily TCGAPI requests.
 */
export async function get_tcgPlayer_market_data_by_id_cached(
  tcgplayerId: number,
  printing?: string,
): Promise<MarketData | null> {
  const key = `tcgplayer:card:${tcgplayerId}:${(printing ?? '').trim().toLowerCase() || 'any'}`;
  const saved = await db_get_cached<MarketData>(key);
  if (is_fresh(saved, PRICE_MAX_AGE_MS)) return saved.data;

  const data = await get_tcgPlayer_market_data_by_id(tcgplayerId, printing);
  await db_save_cached(key, data);
  return data;
}

// One printing's current TCGplayer price, from a catalog search. Saved with the search so repeat lookups are free
export interface CatalogPrintingPrice {
  tcgplayerId: number;
  printing: string;
  marketPrice: number | null;
  lowPrice: number | null;
  priceAsOf: string | null;
}

const TCGAPI_GAME: Record<Game, string> = {
  Pokemon: 'pokemon',
  Magic: 'magic',
};

/*
 * Current TCGplayer prices for a catalog text search. One TCGAPI search (of the 100 allowed per day),
 * kept for a day. Null when TCGAPI fails, so the catalog can still be shown without prices.
 */
// Prices for the empty Search page: one cached search per popular name, merged together.
// Null only when every search fails, so cards can still be listed without prices.
export async function get_popular_prices(game: Game, names: string[]): Promise<CatalogPrintingPrice[] | null> {
  const batches = await Promise.all(names.map((name) => get_catalog_prices(game, name)));
  if (batches.every((batch) => batch === null)) return null;
  return batches.flatMap((batch) => batch ?? []);
}

export async function get_catalog_prices(game: Game, text: string): Promise<CatalogPrintingPrice[] | null> {
  const slug = TCGAPI_GAME[game];
  const key = `tcgplayer:catalog:${slug}:${text.trim().toLowerCase()}`;
  const saved = await db_get_cached<CatalogPrintingPrice[]>(key);
  if (is_fresh(saved, PRICE_MAX_AGE_MS) && saved.data) return saved.data;

  try {
    const result = await tcgapi_dev_search(text.trim(), slug, 100, 'relevance');
    const rows = Array.isArray(result.data) ? result.data : [];
    const prices: CatalogPrintingPrice[] = [];
    for (const row of rows) {
      if (typeof row.tcgplayer_id !== 'number') continue;
      prices.push({
        tcgplayerId: row.tcgplayer_id,
        printing: row.printing || 'Normal',
        marketPrice: typeof row.market_price === 'number' ? row.market_price : null,
        lowPrice: typeof row.low_price === 'number' ? row.low_price : null,
        priceAsOf: row.market_price_as_of ?? null,
      });
    }
    await db_save_cached(key, prices);
    return prices;
  }
  catch (err) {
    log.warn('Catalog price search failed; returning cards without live prices', err);
    return null;
  }
}

//-----------------------------------------------
// Price trends (GET /api/market/trends)
//-----------------------------------------------

// One day of the whole collection: the sum of each card's market price that day
export interface PortfolioPoint {
  date: string;
  value: number;
}

// Add every card's price on each date. A card missing that day keeps its most recent earlier price,
// so the total doesn't drop just because one card's history started later.
export function portfolio_value(series: PricePoint[][]): PortfolioPoint[] {
  const cards = series
    .map((points) => [...points].sort((a, b) => a.date.localeCompare(b.date)))
    .filter((points) => points.length > 0);

  const dates = [...new Set(cards.flatMap((points) => points.map((point) => point.date)))].sort();

  return dates.map((date) => {
    let value = 0;
    for (const points of cards) {
      let price: number | undefined;
      for (const point of points) {
        if (point.date > date) break;
        price = point.marketPrice;
      }
      if (price !== undefined) value += price;
    }
    return { date, value: Math.round(value * 100) / 100 };
  });
}

export interface OwnedCardHistory {
  id: number;
  name: string;
  setName: string;
  points: PricePoint[];
}

export interface CardMover {
  id: number;
  name: string;
  setName: string;
  price: number;
  change: number; // Percent from the first saved day to the last
}

// The saved cards whose market price moved the most, largest swing first.
export function top_movers(cards: OwnedCardHistory[], limit = 3): CardMover[] {
  const movers: CardMover[] = [];
  for (const card of cards) {
    const points = [...card.points].sort((a, b) => a.date.localeCompare(b.date));
    const first = points[0];
    const last = points[points.length - 1];
    if (!first || !last || points.length < 2 || first.marketPrice === 0) continue;
    const change = ((last.marketPrice - first.marketPrice) / first.marketPrice) * 100;
    movers.push({
      id: card.id,
      name: card.name,
      setName: card.setName,
      price: last.marketPrice,
      change: Math.round(change * 10) / 10,
    });
  }
  return movers.sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, limit);
}
