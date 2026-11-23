// Shapes the backend's /api/cards endpoints send (see backend/src/api/cards/cards.repo.ts). GET /api/cards/names sends string[]

import type { Game } from './drafts';

// One printing's current TCGplayer price on a catalog search result
export interface CatalogPrintingPrice {
  printing: string;
  marketPrice: number | null;
  lowPrice: number | null;
  priceAsOf: string | null;
}

// GET /api/cards/catalog: one card from the TCGplayer catalog, with whatever live prices matched it
export interface CatalogCard {
  tcgplayerId: number;
  game: Game;
  cardName: string;
  setName: string;
  cardNumber: string | null;
  variant: string | null;
  rarity: string | null;
  printings: string[];
  imageUrl: string | null;
  fullName: string;
  prices: CatalogPrintingPrice[];
}

// GET /api/cards/catalog. livePrices is false when TCGplayer's price search failed; the cards are still listed
export interface CatalogSearch {
  cards: CatalogCard[];
  sets: string[];
  livePrices: boolean;
  popular: boolean; // True when the search box was empty and these are popular cards
}

// GET /api/cards/set-progress: one set and how much of it the logged-in user has collected
export interface SetProgress {
  setName: string;
  total: number;
  owned: number;
}

// GET /api/cards/in-set: one card in a set checklist. No live price; the Collector page only needs the card itself
export interface SetCard {
  tcgplayerId: number;
  game: Game;
  cardName: string;
  setName: string;
  cardNumber: string | null;
  variant: string | null;
  rarity: string | null;
  printings: string[];
  imageUrl: string | null;
  fullName: string;
}

// GET /api/cards/sets: a set, narrowed by the picked card name if there is one
export interface CardSet {
  setName: string;
  setCode: string | null;
  versions: number; // How many versions of the card the set has
}

// GET /api/cards/versions: one exact card. Picking it gives the draft its tcgplayerId,
// and fills in the name and set if the user picked the number first
export interface CardVersion {
  tcgplayerId: number;
  cardName: string;
  setName: string;
  cardNumber: string | null; // Null for cards printed without a number (Alpha-era Magic, some promos)
  variant: string | null; // e.g. 'Borderless'. Null for the regular version
  rarity: string | null;
  printings: string[]; // e.g. ['Normal', 'Reverse Holofoil']. Empty when TCGplayer hasn't priced the card
  imageUrl: string | null;
  fullName: string; // TCGplayer's product name
}
