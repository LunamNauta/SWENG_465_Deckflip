// Shapes the backend's /api/payments and /api/messages endpoints send (see backend/src/api/payments and api/messages)

// GET /api/payments/account
export interface PaymentAccount {
  available: boolean;   // The server has Stripe keys. When false, there's nothing to set up
  connected: boolean;   // The user started setting up a Stripe account
  ready: boolean;       // Stripe will accept money for them
  feePercent: number;   // The share of each sale Deckflip keeps. 0 for none
}

export type MessageKind = 'text' | 'address';

// One message in a negotiation's chat
export interface ChatMessage {
  id: number;
  mine: boolean;
  sender: string; // Username
  senderDisplayName: string | null; // What to show instead of the username, or null
  kind: MessageKind;
  body: string;
  createdAt: string;
}
