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
