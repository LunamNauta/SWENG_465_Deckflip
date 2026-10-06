import type { MarketplaceClient } from './types.ts';

export const ebay: MarketplaceClient = {
  name: 'eBay',

  async getQuote(_cardName, _game) {
    // Call the eBay Browse API and map the result to a MarketQuote
    return null;
  },
};
