// eBay market prices for a card, from CardSight AI. CardSight collects eBay sales, so we never call eBay ourselves.
//   find_cardsight_card_id: card typed in the Editor (name, set, number) -> CardSight's id. 1-2 requests
//   get_ebay_market_data:   CardSight id -> MarketData (core/market-data.ts). 1 request
// Results are saved for a day in market/market.service.ts, so a card isn't asked about twice

import type { MarketData } from '../../core/market-data.ts';
import { cardsight_get } from './client.ts';

// Market price = median of this many most recent sales
const RECENT_SALES = 10;
// Sales asked for in the 1 pricing request. Some room in case a record isn't from eBay
const SALES_LIMIT = 50;
// Older sales aren't used, so a market price never rests on months-old prices
const SALES_PERIOD = '90d';

// CardSight tags each card with attributes that start with its game, e.g. 'pokemon-holo-rare' or 'mtg-rare'.
// Keys are the game names the frontend sends
const GAME_ATTRIBUTE_PREFIX: Record<string, string> = {
  pokemon: 'pokemon-',
  magic: 'mtg-',
};

// A card from GET /v1/catalog/cards. For Pokemon and MTG, releaseName is the set (e.g. 'Base')
type CardSightAI_CatalogCard = {
  id: string;
  name: string;
  number?: string | null;
  releaseName?: string;
  attributes?: string[];
};

type CardSightAI_CatalogResponse = {
  cards: CardSightAI_CatalogCard[];
};

// One eBay record from GET /v1/pricing/{card_id}. auction = final sale price, fixed = Buy It Now asking price, not a sale
type CardSightAI_Sale = {
  price: number;
  date?: string | null;
  source: string;
  listing_type?: 'auction' | 'fixed' | null;
  image_url?: string | null;
};

// GET /v1/pricing/{card_id}. Only the ungraded section is read, since we ask for ungraded sales only
type CardSightAI_PricingResponse = {
  card: {
    card_id: string;
    name: string;
    number?: string | null;
    set: { release: string };
  };
  raw: { records: CardSightAI_Sale[] };
};

// Lowercase letters and digits only, so 'Base Set' and 'base-set' compare the same
function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// '055/217' -> '55', 'TG28/TG30' -> 'TG28'. TCGplayer adds '/set size' and leading zeros, CardSight doesn't.
// Case is kept because CardSight's number filter is case-sensitive
function search_number(number: string): string {
  return (number.split('/')[0] ?? '').trim().replace(/^0+(?=\d)/, '');
}

// Same as search_number, lowercased, for comparing two numbers
function normalize_number(number: string): string {
  return normalize(search_number(number));
}

// 'SWSH07: Evolving Skies' -> 'evolvingskies', 'Base Set' -> 'base'. CardSight drops the code and the word 'Set'
function normalize_set(setName: string): string {
  const withoutCode = setName.includes(':') ? setName.slice(setName.indexOf(':') + 1) : setName;
  return normalize(withoutCode.replace(/\bset\b/gi, ''));
}

// Card names keep their case: 'Charizard ex' (Scarlet & Violet) and 'Charizard EX' (XY) are different cards.
// Spacing and punctuation are still ignored
function same_card_name(a: string, b: string): boolean {
  return a.replace(/[^A-Za-z0-9]/g, '') === b.replace(/[^A-Za-z0-9]/g, '');
}

// Higher = better match. The exact name (case included) counts the most, more than number and set together,
// so 'Charizard ex' never loses to 'Charizard EX'. A name that only differs by case still counts a little
function match_score(card: CardSightAI_CatalogCard, cardName: string, setName: string, cardNumber: string): number {
  let score = 0;
  if (same_card_name(card.name, cardName)) score += 7;
  else if (normalize(card.name) === normalize(cardName)) score += 2;
  if (cardNumber && card.number && normalize_number(card.number) === normalize_number(cardNumber)) score += 3;
  if (setName && card.releaseName) {
    const wanted = normalize_set(setName);
    const found = normalize_set(card.releaseName);
    if (wanted === found) score += 3;
    else if (wanted && found && (wanted.includes(found) || found.includes(wanted))) score += 1;
  }
  return score;
}

/*
 * Finds CardSight's id for a card typed in the Editor. Only needed when the card wasn't scanned.
 * Uses 1 request, or 2 if searching with the number finds nothing.
 *
 * @param {string} cardName The name of the card
 * @param {string} game 'pokemon' or 'magic'
 * @param {string} setName The set, or '' if unknown. Picks between printings
 * @param {string} cardNumber The number, or '' if unknown. Picks between printings
 * @throws {Error} If a CardSight request fails
 * @returns {Promise<string | null>} The best match's id, or null if nothing in this game matches
 */
async function find_cardsight_card_id(cardName: string, game: string, setName: string, cardNumber: string): Promise<string | null> {
  const prefix = GAME_ATTRIBUTE_PREFIX[game.toLowerCase()];
  if (!prefix) return null;

  // Name + number is usually 1 to 3 cards. Name alone is the fallback
  const number = search_number(cardNumber);
  const searches = number ? [{ name: cardName, number }, { name: cardName }] : [{ name: cardName }];

  for (const search of searches) {
    const result = await cardsight_get<CardSightAI_CatalogResponse>('/catalog/cards', { ...search, take: '100' });
      const inGame = result.cards.filter((card) => card.attributes?.some((attribute) => attribute.startsWith(prefix)));

    // If we know the set, only cards from it count. Pikachu #27 is in several sets, and no eBay price beats the wrong card's
    const candidates = setName ? inGame.filter((card) => set_matches(card, setName)) : inGame;
    if (candidates.length === 0) continue; // Try the next search (name only), else no match

    // Best score wins. Ties keep CardSight's order
    const best = candidates.reduce((top, card) =>
      match_score(card, cardName, setName, cardNumber) > match_score(top, cardName, setName, cardNumber) ? card : top
    );
    return best.id;
  }

  return null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function round_cents(amount: number | null): number | null {
  return amount === null ? null : Math.round(amount * 100) / 100;
}

// Convert CardSight's card and its eBay sales into our MarketData shape
function to_market_data(pricing: CardSightAI_PricingResponse, sales: CardSightAI_Sale[]): MarketData {
  const { card } = pricing;
  const search = [card.name, card.set.release, card.number].filter(Boolean).join(' ');

  return {
    marketplace: 'eBay',
    marketPrice: round_cents(median(sales.map((sale) => sale.price))),
    // We only ask CardSight for sales, not active listings, to save requests. So these stay empty
    lowPrice: null,
    medianPrice: null,
    lowestWithShipping: null,
    listingsCount: null,
    marketPriceAsOf: sales[0]?.date?.slice(0, 10) ?? null,
    priceLevels: [],
    card: {
      name: card.name,
      setName: card.set.release,
      number: card.number ?? null,
      rarity: null,
      printing: null, // Base card only. Parallels like 1st Edition aren't priced
      imageUrl: sales.find((sale) => sale.image_url)?.image_url ?? null,
      url: `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(search)}`, // Link for the user, we never fetch it
      tcgplayerId: null,
    },
  };
}

/*
 * Gets a card's eBay market price from CardSight. Uses 1 request.
 * Market price is the median of the most recent auction sales, base card, ungraded, so it lines up with
 * TCGplayer's raw market price. Only auctions are confirmed sales, so Buy It Now asking prices are never used.
 *
 * @param {string} cardsightId CardSight's id for the card (from the scanner or find_cardsight_card_id)
 * @throws {Error} If the CardSight request fails
 * @returns {Promise<MarketData | null>} The market data, or null if the card has no recent auction sales
 */
async function get_ebay_market_data(cardsightId: string, roughPrice: number): Promise<MarketData | null> {
  // 'null' = base card only (no parallels), ungraded only
  const pricing = await cardsight_get<CardSightAI_PricingResponse>(`/pricing/${encodeURIComponent(cardsightId)}`, {
    parallel_id: 'null',
    grade_id: 'null',
    listing_type: 'auction',
    period: SALES_PERIOD,
    limit: String(SALES_LIMIT),
  });

  // Keep eBay sales within 10% of roughPrice, newest first
  const sales = pricing.raw.records
    .filter((sale) =>
      sale.source === 'ebay' &&
      sale.date &&
      sale.price >= roughPrice * 0.80 &&
      sale.price <= roughPrice * 1.20
    )
    .sort((a, b) => Date.parse(b.date!) - Date.parse(a.date!))
    .slice(0, RECENT_SALES);

  return sales.length > 0 ? to_market_data(pricing, sales) : null;
}

// True if a CardSight card is from the set the Editor picked. The same comparison match_score uses:
// equal after normalize_set, or one name inside the other ('Pikachu World Collection' in 'Pikachu World Collection Promos')
function set_matches(card: CardSightAI_CatalogCard, setName: string): boolean {
  if (!card.releaseName) return false; // CardSight doesn't say which set it's from, so we can't trust it
  const wanted = normalize_set(setName);
  const found = normalize_set(card.releaseName);
  return wanted === found || (wanted !== '' && found !== '' && (wanted.includes(found) || found.includes(wanted)));
}
export {
  find_cardsight_card_id,
  get_ebay_market_data
};
