// Market logic that's more than one API call.
//   eBay prices with saving, so CardSight (750 requests a month) is asked as rarely as possible
//   Portfolio totals and top movers for GET /api/market/trends, from each saved card's daily prices
//
// eBay:
// Order of checks for each card:
//   1. CardSight id: the scanned one, else a saved search result, else search CardSight (1-2 requests)
//   2. Price: a saved one from the last day, else ask CardSight (1 request)
// Saved results live in the market_data_cache table (market.repo.ts). "Nothing found" is saved too, for a day,
// along with why, so the screens can say why there's no eBay price

import { find_cardsight_card_id, get_ebay_market_data } from '../../integrations/cardsight/ebay.ts';
import { CardsightError } from '../../integrations/cardsight/client.ts';
import type { EbayMiss, EbayMissCode, MarketData } from '../../core/market-data.ts';
import type { Game } from '../../core/games.ts';
import { logger } from '../../core/logger.ts';
import { fetch_top_movers, get_tcgPlayer_market_data_by_id, TcgapiError, tcgapi_dev_search, type PricePoint } from '../../integrations/tcgapi-dev.ts';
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

// get_ebay_market_data_cached's answer: the eBay price, or null and why there isn't one
export interface EbayResult {
  data: MarketData | null;
  miss: EbayMiss | null;
}

/*
 * What Pricing and Publisher say when a card has no eBay price.
 *
 * @param {EbayMissCode} code Why there's no price
 * @param {number} sales For 'no_sales_near_price': how many eBay auction sales CardSight had
 * @returns {EbayMiss} The code and the sentence to show
 */
export function ebay_miss(code: EbayMissCode, sales = 0): EbayMiss {
  const messages: Record<EbayMissCode, string> = {
    no_tcgplayer_price: 'Skipped: TCGplayer has no price to compare eBay sales to.',
    no_match: "CardSight couldn't find this card.",
    no_sales: 'No eBay auction sales of this card in the last 90 days.',
    no_sales_near_price: `${sales} eBay auction sale${sales === 1 ? '' : 's'} in the last 90 days, but none within 20% of the TCGplayer price.`,
    not_authorized: 'CardSight rejected our API key (CARDSIGHT_AI_KEY in backend/.env).',
    rate_limited: "CardSight is refusing requests: too many at once, or this month's 750 are used up.",
    error: "Couldn't reach CardSight. Try again in a moment.",
  };
  return { code, message: messages[code] };
}

// Why a CardSight request failed, from its HTTP status
export function ebay_miss_from_error(err: unknown): EbayMiss {
  const status = err instanceof CardsightError ? err.status : null;
  if (status === 401 || status === 403) return ebay_miss('not_authorized');
  if (status === 429) return ebay_miss('rate_limited');
  return ebay_miss('error');
}

// True if a saved result can be used instead of asking CardSight again.
// isMiss says if it's a "nothing found", which is only kept MISS_MAX_AGE_MS
function is_fresh<T>(
  saved: CachedResult<T> | undefined,
  maxAgeMs: number,
  isMiss: (data: T | null) => boolean = (data) => data === null,
): saved is CachedResult<T> {
  if (!saved) return false;
  return saved.ageMs < (isMiss(saved.data) ? Math.min(maxAgeMs, MISS_MAX_AGE_MS) : maxAgeMs);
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
 * @throws {CardsightError} If a CardSight request fails. ebay_miss_from_error says why
 * @returns {Promise<EbayResult>} The market data, or null data and why: card not found, no sales, or none near roughPrice
 */
export async function get_ebay_market_data_cached(card: EbayCardLookup, roughPrice: number): Promise<EbayResult> {
  const cardsightId = await resolve_cardsight_id(card);
  if (!cardsightId) return { data: null, miss: ebay_miss('no_match') };

  // Saved with why there's no price. The older 'ebay:card:<id>' rows only held the price, so they're left unused
  const key = `ebay:price:${cardsightId}`;
  const saved = await db_get_cached<EbayResult>(key);
  if (is_fresh(saved, PRICE_MAX_AGE_MS, (result) => !result?.data) && saved.data) return saved.data;

  const pricing = await get_ebay_market_data(cardsightId, roughPrice);
  const result: EbayResult = { data: pricing.data, miss: pricing.miss ? ebay_miss(pricing.miss, pricing.sales) : null };
  await db_save_cached(key, result);
  return result;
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

// A card on the public sign-in page. change is the percent move over the last 7 days; dollars is that same move in USD.
export interface PublicMover {
  tcgplayerId: number;
  name: string;
  setName: string;
  imageUrl: string | null;
  printing: string;
  price: number;
  change: number;
  dollars: number;
}

const PUBLIC_MOVERS_KEY = 'tcgplayer:public-movers:v5';

// Last week's price, turned into the dollar change. price_change is a percent, so +100% on $10 is +$5.
function dollars_moved(price: number, changePercent: number): number | null {
  if (changePercent <= -100) return null;
  const previous = price / (1 + changePercent / 100);
  return Math.round((price - previous) * 100) / 100;
}

// The cards whose TCGplayer market price moved the most money in the last 7 days.
// Four TCGAPI requests (Pokemon and Magic, gainers and losers), then the list is saved for a day.
export async function load_public_movers(): Promise<PublicMover[]> {
  const saved = await db_get_cached<PublicMover[]>(PUBLIC_MOVERS_KEY);
  if (is_fresh(saved, PRICE_MAX_AGE_MS) && saved.data && saved.data.length > 0) return saved.data;

  const asks: { game: 'pokemon' | 'magic'; direction: 'up' | 'down' }[] = [
    { game: 'pokemon', direction: 'up' },
    { game: 'pokemon', direction: 'down' },
    { game: 'magic', direction: 'up' },
    { game: 'magic', direction: 'down' },
  ];
  let failed = false;
  let rateLimited = false;
  const batches = await Promise.all(asks.map(async (ask) => {
    try {
      return await fetch_top_movers(ask.game, ask.direction);
    }
    catch (err) {
      failed = true;
      if (err instanceof TcgapiError && err.status === 429) rateLimited = true;
      log.warn(`Top movers failed for ${ask.game} ${ask.direction}`, err);
      return [];
    }
  }));

  const seen = new Set<string>();
  const movers: PublicMover[] = [];
  for (const row of batches.flat()) {
    const key = `${row.tcgplayerId}:${row.printing}`;
    if (seen.has(key)) continue;
    const dollars = dollars_moved(row.marketPrice, row.changePercent);
    if (dollars === null || dollars === 0) continue;
    seen.add(key);
    movers.push({
      tcgplayerId: row.tcgplayerId,
      name: row.name,
      setName: row.setName,
      imageUrl: row.imageUrl,
      printing: row.printing,
      price: row.marketPrice,
      change: Math.round(row.changePercent * 10) / 10,
      dollars,
    });
  }

  movers.sort((a, b) => Math.abs(b.dollars) - Math.abs(a.dollars));
  const ranked = movers.slice(0, 12);
  if (ranked.length > 0) {
    if (!failed) await db_save_cached(PUBLIC_MOVERS_KEY, ranked);
    return ranked;
  }

  if (saved?.data && saved.data.length > 0) return saved.data;
  if (rateLimited) throw new TcgapiError(429, 'Public mover history is rate limited.');
  if (failed) throw new Error('Could not load public movers.');
  return [];
}
