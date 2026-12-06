// Shapes the backend's /api/offers endpoints send (see backend/src/api/offers/offers.service.ts)

export type OfferStatus = 'pending' | 'accepted' | 'declined' | 'countered' | 'withdrawn';
export type OfferSide = 'buyer' | 'seller';

// received: offers on your cards. sent: offers you made on other sellers' cards
export type OfferBox = 'received' | 'sent';

// One offer in a negotiation
export interface OfferStep {
  id: number;
  amount: number;
  note: string | null;
  madeBy: OfferSide;
  status: OfferStatus;
  createdAt: string;
}

// A buyer and a seller going back and forth on one card, from the first offer to the newest
export interface Negotiation {
  id: number;           // The newest offer's id: the one accept, decline, counter and withdraw act on
  status: OfferStatus;  // The newest offer's status. Never 'countered'
  you: OfferSide;
  seller: string;       // Usernames
  buyer: string;
  card: {
    tcgplayerId: number;
    printing: string;
    cardName: string;
    cardImage: string | null;
    askingPrice: number | null;
  };
  amount: number;       // The newest offer's amount
  yourTurn: boolean;    // Waiting on you: accept, decline or counter
  canWithdraw: boolean; // You made the newest offer and it's still waiting
  steps: OfferStep[];   // Oldest first. steps[0].id never changes, so it names the negotiation
  updatedAt: string;
}

// POST /api/offers
export interface OfferInput {
  sellerUsername: string;
  tcgplayerId: number;
  printing: string;
  amount: number;
  note?: string;
}
