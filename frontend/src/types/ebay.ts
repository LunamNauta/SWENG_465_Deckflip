// Shapes of the /api/ebay/* answers. The backend's versions are in backend/openapi.yaml (the Ebay* schemas)

export type EbayEnvironment = 'sandbox' | 'production';

// GET /api/ebay/status: where the user is in setting up eBay
export interface EbayStatus {
  configured: boolean;          // The server has the eBay keys. False means nobody can connect until they're added
  environment: EbayEnvironment; // Sandbox is eBay's test site: listings made there aren't real
  connected: boolean;
  username: string | null;      // The seller's eBay username
  connectedAt: string | null;
  policies: {
    fulfillmentPolicyId: string | null; // Shipping
    paymentPolicyId: string | null;
    returnPolicyId: string | null;
  };
  location: { country: string; postalCode: string; city: string | null; stateOrProvince: string | null } | null;
  activeListings: number;       // Live on eBay right now
  ready: boolean;               // Everything needed to publish is set
  missing: string[];            // What's left, in plain words. Empty when ready
}

// One of the seller's business policies on eBay
export interface EbayPolicy {
  id: string;
  name: string;
  description: string | null;
}

// GET /api/ebay/policies
export interface EbayPolicies {
  optedIn: boolean; // False: the seller doesn't use business policies yet, so the lists are empty
  fulfillment: EbayPolicy[]; // Shipping
  payment: EbayPolicy[];
  returns: EbayPolicy[];
}

// PUT /api/ebay/settings. Send any of them
export interface EbaySettingsInput {
  fulfillmentPolicyId?: string;
  paymentPolicyId?: string;
  returnPolicyId?: string;
  location?: { postalCode: string; city: string; stateOrProvince: string; country?: string }; // City and state are required with a location
}

// GET /api/ebay/preview: what would be listed for a card
export interface EbayPreview {
  draftId: number;
  sku: string;
  title: string;            // At most 80 characters
  conditionLabel: string;   // e.g. 'Graded: PSA 10'
  categoryId: string;
  imageUrls: string[];
  usesStockPhoto: boolean;
  problems: string[];       // Would stop the listing
  warnings: string[];       // Worth knowing, but don't stop it
}

// POST /api/ebay/publish
export interface EbayPublishInput {
  tcgplayerId: number;
  printing: string;
  price: number;
  title?: string;
  imageUrls?: string[];
}

export interface EbayPublishResult {
  listingRecordId: number;
  listingId: string;  // eBay's item number
  offerId: string;
  sku: string;
  url: string;        // The live listing
  title: string;
  price: number;
  warnings: string[];
}

export type EbayListingStatus = 'pending' | 'published' | 'ended';

// GET /api/ebay/listings
export interface EbayListing {
  id: number;
  draftId: number | null;
  tcgplayerId: number;
  printing: string;
  cardName: string;
  title: string;
  price: number;
  status: EbayListingStatus; // pending: an attempt failed part way, and lastError says why
  listingId: string | null;
  url: string | null;        // Only while it's live
  lastError: string | null;
  environment: EbayEnvironment;
  createdAt: string;
  publishedAt: string | null;
  endedAt: string | null;
}
