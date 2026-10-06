import type { MarketplaceClient } from './types.ts';

const EBAY_API = 'https://api.ebay.com';
const CCG_INDIVIDUAL_CARDS_CATEGORY = '183454';

type EbayTokenResponse = {
  access_token: string;
  expires_in: number; // seconds
};

type EbayItemSummary = {
  itemId: string;
  title: string;
  price?: { value: string; currency: string };
  itemWebUrl: string;
};

type EbaySearchResponse = {
  total: number;
  itemSummaries?: EbayItemSummary[];
};

let cachedToken: { value: string; expiresAt: number } | null = null;

// eBay application tokens last about 2 hours, so reuse one until shortly before it expires.
async function get_app_token(): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt) {
    return cachedToken.value;
  }

  const clientId = process.env.EBAY_CLIENT_ID;
  const clientSecret = process.env.EBAY_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('eBay is not configured: set EBAY_CLIENT_ID and EBAY_CLIENT_SECRET in backend/.env');
  }

  const response = await fetch(`${EBAY_API}/identity/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      scope: 'https://api.ebay.com/oauth/api_scope',
    }),
  });

  if (!response.ok) {
    throw new Error(`eBay token error (HTTP): ${response.status}`);
  }

  const token: EbayTokenResponse = await response.json();
  cachedToken = {
    value: token.access_token,
    expiresAt: Date.now() + (token.expires_in - 60) * 1000,
  };
  return token.access_token;
}

async function ebay_search(query: string): Promise<EbaySearchResponse> {
  const params = new URLSearchParams({
    q: query,
    category_ids: CCG_INDIVIDUAL_CARDS_CATEGORY,
    filter: 'buyingOptions:{FIXED_PRICE}',
    limit: '50',
  });

  const response = await fetch(`${EBAY_API}/buy/browse/v1/item_summary/search?${params}`, {
    headers: {
      'Authorization': `Bearer ${await get_app_token()}`,
      'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US',
    },
  });

  if (!response.ok) {
    throw new Error(`eBay search error (HTTP): ${response.status}`);
  }

  return response.json();
}

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

// The Browse API only returns active listings, so these are asking prices, not sold prices.
export const ebay: MarketplaceClient = {
  name: 'eBay',

  async getQuote(cardName, game) {
    const query = `${cardName} ${game}`;
    const result = await ebay_search(query);

    const prices = (result.itemSummaries ?? [])
      .filter((item) => item.price?.currency === 'USD')
      .map((item) => Number(item.price!.value))
      .filter((price) => price > 0)
      .sort((a, b) => a - b);

    if (prices.length === 0) {
      return null;
    }

    return {
      marketplace: 'eBay',
      marketPrice: Math.round(median(prices) * 100) / 100,
      lowPrice: prices[0]!,
      listingsCount: result.total,
      url: `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(query)}&_sacat=${CCG_INDIVIDUAL_CARDS_CATEGORY}`,
    };
  },
};
