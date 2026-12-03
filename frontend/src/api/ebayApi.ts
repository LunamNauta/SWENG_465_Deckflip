// eBay requests shared by Integrations (connect, settings, listings) and Publisher (preview, publish).
// Each one is a thin wrapper over apiRequest, so errors arrive as ApiError with the backend's message

import { apiRequest } from './apiHelper';
import type {
  EbayListing, EbayPolicies, EbayPreview, EbayPublishInput, EbayPublishResult, EbaySettingsInput, EbayStatus,
} from '../types/ebay';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

// Where the user is in setting up eBay. Never calls eBay, so it's cheap to ask on every screen that needs it
export function getEbayStatus(): Promise<EbayStatus> {
  return apiRequest<EbayStatus>('/api/ebay/status');
}

/*
 * The eBay sign-in page's address. The caller sends the browser there, and eBay sends it back to the Integrations screen.
 * It's a request that returns an address, not a plain link, because the request has to carry the login token.
 */
export async function getEbayConnectUrl(): Promise<string> {
  const result = await apiRequest<{ url: string }>('/api/ebay/connect');
  return result.url;
}

// Forget the eBay connection. Listings that are already live stay live on eBay
export function disconnectEbay(): Promise<EbayStatus> {
  return apiRequest<EbayStatus>('/api/ebay/connection', 'DELETE');
}

// The seller's shipping, payment and return policies, from eBay
export function getEbayPolicies(): Promise<EbayPolicies> {
  return apiRequest<EbayPolicies>('/api/ebay/policies');
}

// Turn on business policies on the seller's eBay account. Changes their eBay account, so only call it when they press the button
export function optInToEbayPolicies(): Promise<EbayPolicies> {
  return apiRequest<EbayPolicies>('/api/ebay/policies/opt-in', 'POST', JSON_HEADERS);
}

// Choose the policies and ship-from address to list with. Answers with the new status
export function saveEbaySettings(input: EbaySettingsInput): Promise<EbayStatus> {
  return apiRequest<EbayStatus>('/api/ebay/settings', 'PUT', JSON_HEADERS, input);
}

// What would be listed for a card, without listing it. Needs no eBay connection
export function previewEbayListing(tcgplayerId: number, printing: string): Promise<EbayPreview> {
  const params = new URLSearchParams({ tcgplayerId: String(tcgplayerId), printing });
  return apiRequest<EbayPreview>(`/api/ebay/preview?${params}`);
}

// List a card on eBay. The listing is live when this answers
export function publishToEbay(input: EbayPublishInput): Promise<EbayPublishResult> {
  return apiRequest<EbayPublishResult>('/api/ebay/publish', 'POST', JSON_HEADERS, input);
}

export function getEbayListings(): Promise<EbayListing[]> {
  return apiRequest<EbayListing[]>('/api/ebay/listings');
}

// Take a listing off eBay. id is our listing record's id, not eBay's item number
export function endEbayListing(id: number): Promise<EbayListing> {
  return apiRequest<EbayListing>(`/api/ebay/listings/${id}`, 'DELETE');
}
