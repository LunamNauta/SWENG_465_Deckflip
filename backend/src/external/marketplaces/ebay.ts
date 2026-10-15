import type { MarketData, MarketplaceClient } from './types.ts';

const EBAY_API = 'https://api.ebay.com';
const CCG_INDIVIDUAL_CARDS_CATEGORY = '183454';

type EbayMoney = { value: string; currency: string };

type EbayTokenResponse = {
  access_token: string;
  expires_in: number; // seconds
};

type EbayItemSummary = {
  itemId: string;
  title: string;
  price?: EbayMoney;
  itemWebUrl?: string;
  image?: { imageUrl?: string };
  shippingOptions?: { shippingCost?: EbayMoney }[];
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
    const detail = (await response.text()).slice(0, 300);
    throw new Error(`eBay token error (HTTP ${response.status}): ${detail}`);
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

  // No matches: eBay sends 204 with an empty body instead of a JSON result
  if (response.status === 204) return { total: 0, itemSummaries: [] };

  if (!response.ok) {
    throw new Error(`eBay search error (HTTP): ${response.status}`);
  }

  return response.json();
}

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function round_cents(amount: number): number {
  return Math.round(amount * 100) / 100;
}

// USD amount, or null when the value is missing or in another currency. Shipping of 0 is valid.
function usd(amount: EbayMoney | undefined): number | null {
  if (!amount || amount.currency !== 'USD') return null;
  const value = Number(amount.value);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function search_url(query: string): string {
  return `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(query)}&_sacat=${CCG_INDIVIDUAL_CARDS_CATEGORY}`;
}

// Active Buy It Now listings for this card. The Browse API has asking prices, not sold prices.
// Returns null when nothing priced in USD is listed.
export async function get_ebay_market_data(cardName: string, game: string): Promise<MarketData | null> {
  const query = `${cardName} ${game}`.trim();
  const result = await ebay_search(query);

  const listings = (result.itemSummaries ?? []).flatMap((item) => {
    const price = usd(item.price);
    if (price === null || price <= 0) return [];
    const shipping = item.shippingOptions
      ?.map((option) => usd(option.shippingCost))
      .find((cost) => cost !== null) ?? null;
    return [{ price, shipping, imageUrl: item.image?.imageUrl ?? null }];
  });

  if (listings.length === 0) return null;

  const prices = listings.map((listing) => listing.price).sort((a, b) => a - b);
  const withShipping = listings
    .filter((listing) => listing.shipping !== null)
    .map((listing) => listing.price + listing.shipping!);

  return {
    marketplace: 'eBay',
    marketPrice: round_cents(median(prices)),
    lowPrice: prices[0]!,
    medianPrice: round_cents(median(prices)),
    lowestWithShipping: withShipping.length > 0 ? round_cents(Math.min(...withShipping)) : null,
    listingsCount: result.total,
    marketPriceAsOf: new Date().toISOString().slice(0, 10),
    card: {
      name: cardName,
      setName: null,
      number: null,
      rarity: null,
      printing: null,
      imageUrl: listings.find((listing) => listing.imageUrl)?.imageUrl ?? null,
      url: search_url(query),
      tcgplayerId: null,
    },
  };
}

export const ebay: MarketplaceClient = {
  name: 'eBay',

  async getQuote(cardName, game) {
    const data = await get_ebay_market_data(cardName, game);
    if (data?.marketPrice == null) return null;

    return {
      marketplace: 'eBay',
      marketPrice: data.marketPrice,
      lowPrice: data.lowPrice ?? undefined,
      listingsCount: data.listingsCount ?? undefined,
      url: data.card.url ?? undefined,
    };
  },
};
