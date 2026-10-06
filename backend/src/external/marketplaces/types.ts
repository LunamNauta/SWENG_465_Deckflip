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

export interface MarketplaceClient {
  name: MarketplaceName;
  // Resolves to null when the marketplace has no data for this card.
  getQuote(cardName: string, game: string): Promise<MarketQuote | null>;
}
