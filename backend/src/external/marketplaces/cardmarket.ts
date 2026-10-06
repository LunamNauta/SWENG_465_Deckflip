import type { MarketplaceClient } from './types.ts';

export const cardmarket: MarketplaceClient = {
  name: 'CardMarket',

  async getQuote(_cardName, _game) {
    // Call the CardMarket API, convert EUR to USD, and map the result to a MarketQuote
    return null;
  },
};
