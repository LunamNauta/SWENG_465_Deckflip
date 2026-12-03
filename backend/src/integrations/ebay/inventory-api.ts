// eBay's Inventory API, the way to list things without the old XML Trading API. Listing a card is three steps:
//   1. an inventory item (what it is: title, photos, condition)          PUT  /inventory_item/{sku}
//   2. an offer (how it's sold: price, policies, category)               POST /offer
//   3. publish the offer, which makes it a live listing                  POST /offer/{offerId}/publish
// The SKU is our own id for the item. Step 1 is safe to repeat (it replaces), which is what makes a retry safe.
// https://developer.ebay.com/api-docs/sell/inventory/overview.html

import { ebay_request, EbayApiError } from './client.ts';
import type { EbayEnvironment } from './constants.ts';

const BASE = '/sell/inventory/v1';

// What we read from an offer. eBay sends much more
export interface OfferSummary {
  offerId: string;
  status: string;           // 'UNPUBLISHED' or 'PUBLISHED'
  listingId: string | null; // Only once it's published
}

interface RawOffer {
  offerId?: unknown;
  status?: unknown;
  listing?: { listingId?: unknown };
}

function summarize_offer(raw: RawOffer): OfferSummary | null {
  if (typeof raw.offerId !== 'string') return null;
  return {
    offerId: raw.offerId,
    status: typeof raw.status === 'string' ? raw.status : 'UNKNOWN',
    listingId: typeof raw.listing?.listingId === 'string' ? raw.listing.listingId : null,
  };
}

interface Auth {
  env: EbayEnvironment;
  token: string;
}

// Creates the item, or replaces it if the SKU already exists
export async function put_inventory_item(auth: Auth, sku: string, item: unknown): Promise<void> {
  await ebay_request<unknown>({ ...auth, method: 'PUT', path: `${BASE}/inventory_item/${encodeURIComponent(sku)}`, body: item, contentLanguage: true });
}

// The offers for a SKU on one marketplace. eBay answers 404 when there are none, which here just means an empty list
export async function get_offers_for_sku(auth: Auth, sku: string, marketplaceId: string): Promise<OfferSummary[]> {
  try {
    const body = await ebay_request<{ offers?: RawOffer[] }>({
      ...auth, method: 'GET', path: `${BASE}/offer`, query: { sku, marketplace_id: marketplaceId },
    });
    return (body?.offers ?? []).flatMap((raw) => summarize_offer(raw) ?? []);
  }
  catch (err) {
    if (err instanceof EbayApiError && err.status === 404) return [];
    throw err;
  }
}

export async function get_offer(auth: Auth, offerId: string): Promise<OfferSummary | null> {
  try {
    const body = await ebay_request<RawOffer>({ ...auth, method: 'GET', path: `${BASE}/offer/${encodeURIComponent(offerId)}` });
    return body ? summarize_offer(body) : null;
  }
  catch (err) {
    if (err instanceof EbayApiError && err.status === 404) return null;
    throw err;
  }
}

// Returns the new offer's id
export async function create_offer(auth: Auth, offer: unknown): Promise<string> {
  const body = await ebay_request<{ offerId?: unknown }>({ ...auth, method: 'POST', path: `${BASE}/offer`, body: offer, contentLanguage: true });
  if (typeof body?.offerId !== 'string') throw new EbayApiError('eBay created the offer but sent no offer id.', 200);
  return body.offerId;
}

// Replaces an offer that isn't published yet (or changes a live one, e.g. its price)
export async function update_offer(auth: Auth, offerId: string, offer: unknown): Promise<void> {
  await ebay_request<unknown>({ ...auth, method: 'PUT', path: `${BASE}/offer/${encodeURIComponent(offerId)}`, body: offer, contentLanguage: true });
}

/*
 * Makes the offer a live listing.
 *
 * @throws {EbayApiError} If eBay refuses. Its message says what's wrong, e.g. a missing item specific or a policy that doesn't exist
 * @returns {Promise<{ listingId: string; warnings: string[] }>} eBay's item number, and anything it flagged but allowed
 */
export async function publish_offer(auth: Auth, offerId: string): Promise<{ listingId: string; warnings: string[] }> {
  const body = await ebay_request<{ listingId?: unknown; warnings?: { message?: unknown; longMessage?: unknown }[] }>({
    ...auth, method: 'POST', path: `${BASE}/offer/${encodeURIComponent(offerId)}/publish`,
  });
  if (typeof body?.listingId !== 'string') throw new EbayApiError('eBay published the offer but sent no listing id.', 200);
  const warnings = (body.warnings ?? []).flatMap((warning) => {
    const text = typeof warning.longMessage === 'string' ? warning.longMessage : warning.message;
    return typeof text === 'string' ? [text] : [];
  });
  return { listingId: body.listingId, warnings };
}

// Ends a live listing. The offer goes back to UNPUBLISHED and can be published again
export async function withdraw_offer(auth: Auth, offerId: string): Promise<void> {
  await ebay_request<unknown>({ ...auth, method: 'POST', path: `${BASE}/offer/${encodeURIComponent(offerId)}/withdraw` });
}

// Removes an offer that was never published
export async function delete_offer(auth: Auth, offerId: string): Promise<void> {
  await ebay_request<unknown>({ ...auth, method: 'DELETE', path: `${BASE}/offer/${encodeURIComponent(offerId)}` });
}

// The seller's ship-from address
export interface ShipFrom {
  country: string;
  postalCode: string;
  city: string | null;
  stateOrProvince: string | null;
}

function location_body(from: ShipFrom) {
  return {
    name: 'Deckflip ship-from address',
    merchantLocationStatus: 'ENABLED',
    locationTypes: ['WAREHOUSE'],
    location: {
      address: {
        country: from.country,
        postalCode: from.postalCode,
        ...(from.city ? { city: from.city } : {}),
        ...(from.stateOrProvince ? { stateOrProvince: from.stateOrProvince } : {}),
      },
    },
  };
}

// eBay's error id when a location with this key already exists
const LOCATION_EXISTS = 25802;

/*
 * Saves the seller's ship-from address on their eBay account under our key, or updates it if one is already there.
 * Every offer names a location, which is how eBay knows where the item ships from.
 */
export async function save_location(auth: Auth, key: string, from: ShipFrom): Promise<void> {
  try {
    await ebay_request<unknown>({ ...auth, method: 'POST', path: `${BASE}/location/${encodeURIComponent(key)}`, body: location_body(from) });
  }
  catch (err) {
    if (!(err instanceof EbayApiError) || !err.has_error_id(LOCATION_EXISTS)) throw err;
    // Already there: change the address. This call takes only the parts that can change
    const { name, location } = location_body(from);
    await ebay_request<unknown>({
      ...auth, method: 'POST', path: `${BASE}/location/${encodeURIComponent(key)}/update_location_details`, body: { name, location },
    });
  }
}
