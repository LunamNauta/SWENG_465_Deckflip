// Shapes the backend's /api/market endpoints send (see backend/src/external/marketplaces/types.ts)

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
