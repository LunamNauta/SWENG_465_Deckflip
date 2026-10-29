// Shapes the backend's /api/drafts endpoints send and receive (see backend/src/api/drafts/drafts.controller.ts)

export type Game = 'Pokemon' | 'Magic';

export type Condition = 'Near Mint' | 'Lightly Played' | 'Moderately Played' | 'Heavily Played' | 'Damaged';

// 'None' when the card isn't graded
export type GradingAuthority = 'None' | 'PSA' | 'BGS' | 'CGC';

// A saved draft, as GET /api/drafts/getUserDrafts and DELETE /api/drafts/deleteDraft/:id send it
export interface Draft {
  id: number;
  game: Game;
  cardName: string;
  setName: string;
  cardNumber: string | null; // Null for cards printed without a number (Alpha-era Magic, some promos)
  printing: string;
  tcgplayerId: number | null; // The exact card picked in the Editor. Null on mock drafts
  cardsightId: string | null; // CardSight's id, from the scanner. Null when the card was typed in
  imageUrl: string | null; // The card's TCGplayer image. Null on mock drafts
  condition: Condition;
  language: string;
  gradingAuthority: GradingAuthority;
  grade: string | null;
  certNumber: string | null;
}

// Everything the user enters about a card. POST /api/drafts/addDraft takes this as its body
export interface DraftInput {
  // Identifies the card
  game: Game;
  cardName: string;
  setName: string;
  cardNumber: string;
  printing: string;
  tcgplayerId: number | null; // The exact card picked in the Editor. Null until one is picked
  cardsightId: string | null; // CardSight's id when the picked card matches the scan. Lets Pricing skip the eBay card search

  // Describes this copy
  condition: Condition;
  language: string;
  gradingAuthority: GradingAuthority;
  grade: string; // Ignored by the backend unless the card is graded
  certNumber: string; // Ignored by the backend unless the card is graded
}
