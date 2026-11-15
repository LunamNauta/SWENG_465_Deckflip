// The one shape every marketplace's price data is turned into, so the frontend never cares where it came from.
//   integrations/tcgapi-dev.ts      -> TCGplayer prices
//   integrations/cardsight/ebay.ts  -> eBay prices
// Sent by GET /api/market/data. The frontend copy is frontend/src/types/market.ts; keep the two in sync

export type MarketplaceName = 'TCGplayer' | 'eBay' | 'CardMarket';

// Fields are null when a marketplace doesn't provide that piece of data
export interface MarketData {
  marketplace: MarketplaceName;
  marketPrice: number | null; // USD, what the card typically sells for
  lowPrice: number | null; // USD, cheapest current listing
  medianPrice: number | null; // USD, middle listing price
  lowestWithShipping: number | null; // USD, cheapest listing including shipping
  listingsCount: number | null; // How many copies are listed right now
  marketPriceAsOf: string | null; // Date the market price was last updated
  // Cheapest current TCGplayer matches for this search (low listing price). Empty when the marketplace doesn't provide them
  priceLevels: { price: number; listingsCount: number; label: string }[];
  card: {
    name: string;
    setName: string | null;
    number: string | null;
    rarity: string | null;
    printing: string | null; // e.g. 'Normal', 'Holofoil', 'Foil'
    imageUrl: string | null;
    url: string | null; // Link to the card on the marketplace
    tcgplayerId: number | null; // TCGplayer's id for this exact card. Lets us look it up again without searching by name
  };
}

// Why a card has no eBay price, so Pricing and Publisher can say why instead of showing nothing.
// Sent by GET /api/market/recommend as ebayMiss, and logged as 'No eBay price'
export type EbayMissCode =
  | 'no_tcgplayer_price'  // Skipped: TCGplayer had no price to compare eBay's sales to
  | 'no_match'            // CardSight has no card with this name (and set, number) in this game
  | 'no_sales'            // CardSight found the card, but it has no eBay auction sales in the last 90 days
  | 'no_sales_near_price' // It has sales, but none within 20% of TCGplayer's price
  | 'not_authorized'      // CardSight rejected our API key (HTTP 401 or 403)
  | 'rate_limited'        // Too many requests at once, or this month's requests are used up (HTTP 429)
  | 'error';              // Any other CardSight failure: network, timeout, server error

export interface EbayMiss {
  code: EbayMissCode;
  message: string; // Shown on Pricing and Publisher
}
