// Shapes the backend's /api/market endpoints send. Copy of backend/src/core/market-data.ts; keep the two in sync

export type MarketplaceName = 'TCGplayer' | 'eBay' | 'CardMarket';

// Everything we know about a card on one marketplace, from GET /api/market/data. Null = the marketplace doesn't provide it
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
    tcgplayerId: number | null; // TCGplayer's id for this exact card
  };
}

// Why a card has no eBay price. Copy of backend/src/core/market-data.ts; keep the two in sync
export type EbayMissCode =
  | 'no_tcgplayer_price'  // Skipped: TCGplayer had no price to compare eBay's sales to
  | 'no_match'            // CardSight has no card with this name (and set, number) in this game
  | 'no_sales'            // CardSight found the card, but it has no eBay auction sales in the last 90 days
  | 'no_sales_near_price' // It has sales, but none within 20% of TCGplayer's price
  | 'not_authorized'      // CardSight rejected our API key
  | 'rate_limited'        // Too many requests at once, or this month's requests are used up
  | 'error';              // Any other CardSight failure: network, timeout, server error

export interface EbayMiss {
  code: EbayMissCode;
  message: string; // Ready to show on screen
}

// What GET /api/market/recommend sends back. Built by get_market_recommend in backend/src/api/market/market.controller.ts
export interface PriceRecommendation {
  price: number;               // USD, what to list the card for
  tcgplayer: MarketData | null; // null if TCGplayer had nothing, or failed
  ebay: MarketData | null;
  ebayMiss: EbayMiss | null;   // Why ebay is null. null when eBay has a price
}

// GET /api/market/trends?tcgplayerId=: one day of that card's TCGplayer market price
export interface PricePoint {
  date: string; // YYYY-MM-DD
  marketPrice: number;
}

// GET /api/market/trends?tcgplayerId=: the clicked card's daily prices
export interface CardPriceTrend {
  card: {
    tcgplayerId: number;
    name: string;
    setName: string;
    printing: string;
    points: PricePoint[];
  };
}

// GET /api/market/trends: one day of the whole collection, the sum of every saved card
export interface PortfolioPoint {
  date: string;
  value: number;
}

export interface CardMover {
  id: number;
  name: string;
  setName: string;
  price: number;
  change: number; // Percent from the first day in the window to the last
}

export interface PortfolioTrend {
  portfolio: {
    points: PortfolioPoint[];
  };
  movers: CardMover[];
}

// GET /api/market/movers: one chase card ranked by its weekly TCGplayer move
export interface PublicMover {
  tcgplayerId: number;
  name: string;
  setName: string;
  imageUrl: string | null;
  printing: string;
  price: number;
  change: number; // Percent over the last 7 days
  dollars: number; // USD over the last 7 days
}

export interface PublicMovers {
  movers: PublicMover[];
}
