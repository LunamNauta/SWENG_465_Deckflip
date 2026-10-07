import type { Express, Request, Response } from 'express';
import * as dotenv from 'dotenv';
import type { MarketData } from './types.ts';
dotenv.config();

const API_KEY = process.env.TCGAPI_DEV_KEY!;

type TCGAPISearch_Data = {
  id: number;
  name: string;
  clean_name: string;
  number: string;
  rarity: string;
  tcgplayer_id: number;
  product_type: string;
  foil_only: number;
  total_listings: number;
  shipping_category_id: number;
  game_name: string;
  game_slug: string;
  set_name: string;
  printing: string;
  market_price: number;
  market_price_as_of: string;
  low_price: number;
  median_price: number;
  lowest_with_shipping: number;
  price_updated_at: string;
  image_url: string;
};

type TCGAPISearch_Meta = {
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
};

type TCGAPISearch_RateLimit = {
  daily_limit: number;
  daily_remaining: number;
  daily_reset: string;
};

type TCGAPISearch_Response = {
  data: TCGAPISearch_Data[];
  meta: TCGAPISearch_Meta;
  rate_limit: TCGAPISearch_RateLimit;
};

/* Example Result:
{
  data: [
    {
      id: 6803,
      name: 'Pikachu',
      clean_name: 'pikachu',
      number: '055/217',
      rarity: 'Common',
      tcgplayer_id: 675867,
      product_type: 'Cards',
      foil_only: 0,
      total_listings: 1435,
      shipping_category_id: 1,
      game_name: 'Pokemon',
      game_slug: 'pokemon',
      set_name: 'ME: Ascended Heroes',
      printing: 'Normal',
      market_price: 0.29,
      market_price_as_of: '2026-10-01',
      low_price: 0.01,
      median_price: 0.3,
      lowest_with_shipping: 0.01,
      price_updated_at: '2026-10-01T08:22:43.000Z',
      image_url: 'https://product-images.tcgplayer.com/fit-in/400x400/675867.jpg'
    }
  ],
  meta: { total: 621, page: 1, per_page: 1, has_more: true },
  rate_limit: {
    daily_limit: 100,
    daily_remaining: 96,
    daily_reset: '2026-10-02T00:00:00.000Z'
  }
}
*/

/*
 * Performs a fuzzy search in TCGAPI's database (which links back to TCGPlayer's database) for a card based on its name and game.
 * Other parameters could be added later, I think.
 *
 * @param {string} cardName The name of the card
 * @param {string} game: The name of the game
 * @param {number} perPage How many matching cards to return, best match first (default 1, TCGAPI max 200)
 * @throws {Error} If the fetch request fails
 * @throws {Error} If the HTTP code is not 200
 * @returns {Promise<TCGAPISearch_Response>} Info about the card
 */
async function tcgapi_dev_search(cardName: string, game: string, perPage: number = 1): Promise<TCGAPISearch_Response> {
  const API_URL = `https://api.tcgapi.dev/v1/search?q=${encodeURIComponent(cardName)}&game=${encodeURIComponent(game)}&per_page=${perPage}`;

  try {
    const response = await fetch(API_URL, {
      method: 'GET',
      headers: {
        'X-API-Key': API_KEY,
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`TCGAPI Search Error (HTTP): ${response.status}`);
    }

    const output = await response.json();
    return output;
  }
  catch (error) {
    throw new Error(`TCGAPI Search Error (Node): Status: ${error}`);
  }
}

// Convert one TCGAPI search result into our MarketData shape
function to_market_data(card: TCGAPISearch_Data): MarketData {
  return {
    marketplace: 'TCGplayer',
    marketPrice: card.market_price ?? null,
    lowPrice: card.low_price ?? null,
    medianPrice: card.median_price ?? null,
    lowestWithShipping: card.lowest_with_shipping ?? null,
    listingsCount: card.total_listings ?? null,
    marketPriceAsOf: card.market_price_as_of ?? null,
    card: {
      name: card.name,
      setName: card.set_name ?? null,
      number: card.number ?? null,
      rarity: card.rarity ?? null,
      printing: card.printing ?? null,
      imageUrl: card.image_url ?? null,
      url: `https://www.tcgplayer.com/product/${card.tcgplayer_id}`,
      tcgplayerId: card.tcgplayer_id ?? null,
    },
  };
}

// Function to get all TCGplayer market data for a card
// One search gives us every field, so this only uses 1 of our 100 daily requests
async function get_tcgPlayer_market_data(cardName: string, game: string): Promise<MarketData | null>{
  // Search TCGAPI for cards
  const cardResult = await tcgapi_dev_search(cardName, game);

  // Get the first card for now, might not be the right one
  const card = cardResult.data[0];

  if(!card){
    return null;
  }

  return to_market_data(card);
}


// Am going to move routes into /src/market
// Keep all api function here, /src/market/market.controller.ts will then call these functions as needed
// Routes should stay out of /src/external if possible
/*
function register_tcgapi_dev_search(app: Express): void {
  app.get('/api/external/tcgapi-dev-search', async (req: Request, res: Response): Promise<void> => {
    const card_name = req.query.card_name as string;
    const game_name = req.query.game_name as string;

    if (!card_name) {
      res.status(400).json({ error: 'Missing or invalid card_name.' });
      return;
    }

    if (!game_name) {
      res.status(400).json({ error: 'Missing or invalid game_name.' });
      return;
    }

    try {
      const json = await tcgapi_dev_search(card_name, game_name);
      res.status(200).json(json);
      return;
    }
    catch (error) {
      res.status(500).json({ error: 'No cards found matching query' });
      return;
    }
  });
}*/

export {
  tcgapi_dev_search,
  get_tcgPlayer_market_data
}
