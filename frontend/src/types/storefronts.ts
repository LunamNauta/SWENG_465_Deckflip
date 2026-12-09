// Shapes the backend's public /api/storefronts endpoints send (see backend/src/api/storefronts/storefronts.repo.ts)

import type { Game } from './drafts';

// GET /api/storefronts: one seller on the Sellers page
export interface SellerSummary {
  username: string;       // Their address (/u/<username>). Never changes
  displayName: string | null; // What to show for them instead of the username, or null to show the username
  avatarUrl: string | null;   // Their profile picture's address on the backend, or null
  memberSince: string;    // ISO date, when they signed up
  cardCount: number;      // Published cards
  totalValue: number;     // USD, the sum of those cards' prices. A card with no price counts as 0
  marketplaces: string[]; // Every site any of their published cards is listed on, A to Z
}

// One of a seller's newest cards, shown on their card on the Sellers page
export interface PreviewCard {
  tcgplayerId: number;
  cardName: string;
  cardImage: string | null;
  printing: string;
  price: number | null; // USD. Null when the seller published it without a price
}

// A seller on the Sellers page, with a look at what they sell
export interface SellerPreview extends SellerSummary {
  previewCards: PreviewCard[]; // Their newest published cards, at most 4
}

export interface SellerList {
  sellers: SellerPreview[]; // Most cards first, then by username
}

// One published card on a storefront
export interface StorefrontCard {
  tcgplayerId: number;
  cardName: string;
  setName: string;
  cardNumber: string | null;
  printing: string;         // TCGplayer's printing, e.g. 'Normal' or 'Holofoil'. Not the condition
  cardImage: string | null;
  game: Game;
  condition: string | null; // 'Near Mint' for a raw card, or the grade for a graded one, e.g. 'PSA 10'
  price: number | null;     // USD. Null when the seller published it without a price
  marketplaces: string[];
  offerAccepted: boolean;   // The seller accepted an offer on this card, so it takes no new offers
}

// GET /api/storefronts/:username: the seller's summary plus every published card, newest first
export interface Storefront extends SellerSummary {
  cards: StorefrontCard[];
}

// GET /api/storefronts/search/cards?q=: a published card, and the seller who has it
export interface CardForSale extends StorefrontCard {
  seller: string; // Username. Their storefront is at /u/<seller>
  sellerDisplayName: string | null; // What to show for them instead of the username, or null
}

export interface CardSearchResult {
  query: string;         // What was searched for, trimmed
  cards: CardForSale[];  // Cheapest first, at most 60
}
