import * as dotenv from 'dotenv';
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

type TCGAPISearch_Result = {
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
 * @throws {Error} If the fetch request fails
 * @throws {Error} If the HTTP code is not 200
 * @returns {Promise<TCGAPISearch_Result>} Info about the card
 */
async function tcgapi_dev_search(cardName: string, game: string): Promise<TCGAPISearch_Result> {
  const API_URL = `https://api.tcgapi.dev/v1/search?q=${encodeURIComponent(cardName)}&game=${encodeURIComponent(game)}&per_page=1`;

  try {
    const response = await fetch(API_URL, {
      method: 'GET',
      headers: {
        'X-API-Key': API_KEY,
        'Accept': 'application/json',
      },
    });
    if (!response.ok) {
      throw new Error(`TCGAPI Search Error (HTTP): Status: ${response.status} - ${response.statusText}`);
    }

    const json = await response.json();
    return json;
  }
  catch (error) {
    throw new Error(`TCGAPI Search Error (Node): Status: ${error}`);
  }
}

export { tcgapi_dev_search }
