export type MarketplaceName = 'TCGplayer' | 'eBay' | 'CardMarket';

// Every marketplace client converts its API's response into this shape,
// so the market service can compare them without knowing where they came from.
export interface MarketQuote {
  marketplace: MarketplaceName;
  marketPrice: number; // USD
  lowPrice?: number; // USD
  listingsCount?: number;
  url?: string;
}

// Everything we know about a card on one marketplace, returned by GET /api/market/data.
// Every marketplace function in /src/external returns this same shape, so the frontend doesn't care where it came from.
// Fields are null when a marketplace doesn't provide that piece of data.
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
    tcgplayerId: number | null; // TCGplayer's id for this exact card. Lets us look it up again without searching by name
  };
}

export interface MarketplaceClient {
  name: MarketplaceName;
  // Resolves to null when the marketplace has no data for this card.
  getQuote(cardName: string, game: string): Promise<MarketQuote | null>;
}
