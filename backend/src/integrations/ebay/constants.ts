// Fixed facts about eBay's APIs: where they live, which permissions we ask a seller for, and the card category we list in.
// Nothing here reads config or the database, so it's safe to import from anywhere

export type EbayEnvironment = 'sandbox' | 'production';

export interface EbayHosts {
  api: string;     // Sell APIs (Inventory, Account) and the token endpoint
  apiz: string;    // The Identity API lives on this separate host
  auth: string;    // Where the seller signs in and agrees to our permissions
  listing: string; // Where a published listing can be viewed, as <listing>/itm/<listing id>
}

export const EBAY_HOSTS: Record<EbayEnvironment, EbayHosts> = {
  production: {
    api: 'https://api.ebay.com',
    apiz: 'https://apiz.ebay.com',
    auth: 'https://auth.ebay.com',
    listing: 'https://www.ebay.com',
  },
  sandbox: {
    api: 'https://api.sandbox.ebay.com',
    apiz: 'https://apiz.sandbox.ebay.com',
    auth: 'https://auth.sandbox.ebay.com',
    listing: 'https://www.sandbox.ebay.com',
  },
};

// What we ask the seller to allow. Each is a URL, and the seller sees them as plain-English lines on eBay's consent page
export const EBAY_SCOPES = [
  'https://api.ebay.com/oauth/api_scope/sell.inventory',         // Create and end listings
  'https://api.ebay.com/oauth/api_scope/sell.account',           // Read their shipping, payment and return policies
  'https://api.ebay.com/oauth/api_scope/commerce.identity.readonly', // Their eBay username, shown on screen and used to match deletion notices
] as const;

// "Collectible Card Games > CCG Individual Cards": where Pokemon and Magic singles go. It's one of the three trading card
// categories (with 183050 and 261328) that need the graded/ungraded condition details in listing.ts
export const CCG_CATEGORY_ID = '183454';

// eBay's titles can't be longer than this
export const MAX_TITLE_LENGTH = 80;

// Sent as Content-Language, which eBay's Inventory API requires on the calls that write a listing
export const CONTENT_LANGUAGE = 'en-US';

// Our name for a ship-from address saved on a seller's eBay account. eBay doesn't let an address be edited once it's saved, so
// a changed postal code is a new location with a new key, and later offers use that one. The key is at most 36 characters on eBay.
// 'deckflip-' + a user id + '-' + the time in base 36 stays well under that (about 26)
export function new_location_key(userId: number): string {
  return `deckflip-${userId}-${Date.now().toString(36)}`;
}

// The page of a live listing
export function listing_url(env: EbayEnvironment, listingId: string): string {
  return `${EBAY_HOSTS[env].listing}/itm/${encodeURIComponent(listingId)}`;
}
