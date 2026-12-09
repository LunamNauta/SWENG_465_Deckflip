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
  rootId: number;       // The first offer's id. Never changes, so it names the negotiation
  status: OfferStatus;  // The newest offer's status. Never 'countered'
  you: OfferSide;
  seller: string;       // Usernames
  buyer: string;
  sellerDisplayName: string | null; // What to show instead of the username. null: show the username (util/names.ts)
  buyerDisplayName: string | null;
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
  steps: OfferStep[];   // Oldest first
  updatedAt: string;
  unreadMessages: number;         // Chat messages from the other person that you haven't read
  sellerAcceptsPayments: boolean; // The seller connected Stripe, so the buyer can pay on Deckflip
  payment: { status: 'pending' | 'paid'; paidAt: string | null } | null; // pending: Stripe's page was opened, not paid yet
  canPay: boolean;                // You're the buyer, it's accepted and unpaid, and the seller can be paid on Deckflip
}

// POST /api/offers
export interface OfferInput {
  sellerUsername: string;
  tcgplayerId: number;
  printing: string;
  amount: number;
  note?: string;
}
