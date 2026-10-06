import type { MarketplaceClient } from './types.ts';

// Prices come from TCGAPI.dev (see ../tcgapi-dev.ts), which mirrors TCGplayer's data.
export const tcgplayer: MarketplaceClient = {
  name: 'TCGplayer',

  async getQuote(_cardName, _game) {
    // Call tcgapi_dev_search and map the first result to a MarketQuote
    return null;
  },
};
