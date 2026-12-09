// The rules for offers, kept out of the controller so it only reads the request and sends the response.
// Data flow: offers.controller.ts -> here (who may do what) -> offers.repo.ts -> offers, inventories, users
//
// The rules:
//   - A buyer offers on a card the seller has published, never on their own card, and has one open offer per card at a time
//   - The person who didn't make the newest offer answers it: accept, decline, or counter with a new amount
//   - The person who made it can withdraw it while it's still waiting
//   - Accepting declines every other waiting offer on that card, and no new offers are taken on it after that
//   - Once accepted, the buyer can pay on Stripe if the seller connected an account (api/payments/), and both can chat (api/messages/)
//
// Throws OfferError for anything the user can act on. Anything else is a bug or a database failure (the controller answers 500)

import { logger } from '../../core/logger.ts';
import { db_unread_by_thread } from '../messages/messages.repo.ts';
import { db_payments_for_offers, db_ready_sellers } from '../payments/payments.repo.ts';
import { MIN_CHARGE_CENTS } from '../../integrations/stripe-connect.ts';
import {
  db_accept_offer, db_close_offer, db_counter_offer, db_create_offer, db_find_published_card, db_find_user_id,
  db_get_offer, db_has_accepted_offer, db_list_offers,
} from './offers.repo.ts';
import type { OfferRow, OfferSide, OfferStatus } from './offers.repo.ts';

const log = logger('offers');

// Postgres's code for a unique violation: here, offers_one_pending (one open offer per buyer per card)
const UNIQUE_VIOLATION = '23505';

export class OfferError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'OfferError';
    this.status = status;
  }
}

//-----------------
// What the screen gets
//-----------------

// One offer in a negotiation
export interface OfferStep {
  id: number;
  amount: number;
  note: string | null;
  madeBy: OfferSide;
  status: OfferStatus;
  createdAt: Date;
}

// A buyer and a seller going back and forth on one card, from the first offer to the newest
export interface Negotiation {
  id: number;             // The newest offer's id: the one accept, decline, counter and withdraw act on
  rootId: number;         // The first offer's id. Never changes, so the screen keys on it
  status: OfferStatus;    // The newest offer's status. Never 'countered', since a counter is always newer
  you: OfferSide;         // Which side the signed-in user is on
  seller: string;         // Usernames
  buyer: string;
  sellerDisplayName: string | null; // What to show instead of the username, or null to show the username
  buyerDisplayName: string | null;
  card: {
    tcgplayerId: number;
    printing: string;
    cardName: string;
    cardImage: string | null;
    askingPrice: number | null;
  };
  amount: number;         // The newest offer's amount
  yourTurn: boolean;      // It's waiting on you: accept, decline or counter
  canWithdraw: boolean;   // You made the newest offer and it's still waiting
  steps: OfferStep[];     // Oldest first
  updatedAt: Date;
  unreadMessages: number; // Messages in this negotiation's chat that the other person sent and you haven't read
  sellerAcceptsPayments: boolean; // The seller connected Stripe and can be paid on Deckflip
  payment: { status: 'pending' | 'paid'; paidAt: Date | null } | null; // pending: the buyer opened Stripe's page and hasn't paid yet
  canPay: boolean;        // You're the buyer, it's accepted, it isn't paid, and the seller can be paid on Deckflip
}

// Groups a user's offers into negotiations, newest activity first. Each counter points at the offer it answers,
// so following parentId back finds the first offer, which names the negotiation
function build_negotiations(rows: OfferRow[], side: OfferSide): Negotiation[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const first_of = (row: OfferRow): number => {
    let current = row;
    while (current.parentId !== null && byId.has(current.parentId)) current = byId.get(current.parentId)!;
    return current.id;
  };

  // rows come oldest first, so each chain is already in order
  const chains = new Map<number, OfferRow[]>();
  for (const row of rows) {
    const key = first_of(row);
    chains.set(key, [...(chains.get(key) ?? []), row]);
  }

  return [...chains.values()]
    .map((chain) => {
      const newest = chain[chain.length - 1]!;
      const waiting = newest.status === 'pending';
      return {
        id: newest.id,
        rootId: chain[0]!.id,
        status: newest.status,
        you: side,
        seller: newest.sellerUsername,
        buyer: newest.buyerUsername,
        sellerDisplayName: newest.sellerDisplayName,
        buyerDisplayName: newest.buyerDisplayName,
        card: {
          tcgplayerId: newest.tcgplayerId,
          printing: newest.printing,
          cardName: newest.cardName,
          cardImage: newest.cardImage,
          askingPrice: newest.askingPrice,
        },
        amount: newest.amount,
        yourTurn: waiting && newest.madeBy !== side,
        canWithdraw: waiting && newest.madeBy === side,
        steps: chain.map((step) => ({
          id: step.id, amount: step.amount, note: step.note, madeBy: step.madeBy, status: step.status, createdAt: step.createdAt,
        })),
        updatedAt: newest.respondedAt ?? newest.createdAt,
        // Filled in by add_extras, which needs the database
        unreadMessages: 0,
        sellerAcceptsPayments: false,
        payment: null,
        canPay: false,
      };
    })
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
}

// Adds what lives in other tables: unread chat messages, and whether the sale can be paid or was paid.
// Three queries for the whole list, not three per negotiation
async function add_extras(userId: number, rows: OfferRow[], negotiations: Negotiation[]): Promise<Negotiation[]> {
  if (negotiations.length === 0) return negotiations;
  const sellerOfOffer = new Map(rows.map((row) => [row.id, row.sellerId]));
  const sellerOf = (negotiation: Negotiation): number => sellerOfOffer.get(negotiation.rootId)!;

  const [unread, payments, ready] = await Promise.all([
    db_unread_by_thread(userId, negotiations.map((negotiation) => negotiation.rootId)),
    db_payments_for_offers(negotiations.filter((negotiation) => negotiation.status === 'accepted').map((negotiation) => negotiation.id)),
    db_ready_sellers([...new Set(negotiations.map(sellerOf))]),
  ]);
  const paymentFor = new Map(payments.map((payment) => [payment.offerId, payment]));

  return negotiations.map((negotiation) => {
    const payment = paymentFor.get(negotiation.id);
    const sellerAcceptsPayments = ready.has(sellerOf(negotiation));
    const summary = payment ? { status: payment.status as 'pending' | 'paid', paidAt: payment.paidAt } : null;
    return {
      ...negotiation,
      unreadMessages: unread.get(negotiation.rootId) ?? 0,
      sellerAcceptsPayments,
      payment: summary,
      canPay: negotiation.you === 'buyer' && negotiation.status === 'accepted' && summary?.status !== 'paid'
        && sellerAcceptsPayments && Math.round(negotiation.amount * 100) >= MIN_CHARGE_CENTS,
    };
  });
}

// The negotiation an offer belongs to, as the user sees it
async function negotiation_with(userId: number, side: OfferSide, offerId: number): Promise<Negotiation> {
  const found = (await list_negotiations(userId, side))
    .find((negotiation) => negotiation.steps.some((step) => step.id === offerId));
  if (!found) throw new Error(`Offer ${offerId} isn't in user ${userId}'s ${side} offers`);
  return found;
}

/*
 * The user's negotiations on one side, newest activity first.
 *
 * @param {OfferSide} side 'seller' for offers on the user's cards, 'buyer' for offers they made on other people's
 */
export async function list_negotiations(userId: number, side: OfferSide): Promise<Negotiation[]> {
  const rows = await db_list_offers(userId, side);
  return await add_extras(userId, rows, build_negotiations(rows, side));
}

//-----------------
// Making an offer
//-----------------

export interface OfferInput {
  sellerUsername: string;
  tcgplayerId: number;
  printing: string;
  amount: number;
  note: string | null;
}

export async function make_offer(buyerId: number, input: OfferInput): Promise<Negotiation> {
  const sellerId = await db_find_user_id(input.sellerUsername);
  if (sellerId === null) throw new OfferError(404, `No seller is named ${input.sellerUsername}.`);
  if (sellerId === buyerId) throw new OfferError(400, "You can't make an offer on your own card.");

  const card = await db_find_published_card(sellerId, input.tcgplayerId, input.printing);
  if (!card) throw new OfferError(404, `${input.sellerUsername} isn't selling that card right now.`);

  if (await db_has_accepted_offer(sellerId, input.tcgplayerId, input.printing)) {
    throw new OfferError(409, `${input.sellerUsername} already accepted an offer on this card.`);
  }

  let id: number;
  try {
    id = await db_create_offer({
      sellerId, buyerId, tcgplayerId: input.tcgplayerId, printing: input.printing, card, amount: input.amount, note: input.note,
    });
  }
  catch (err) {
    if ((err as { code?: unknown }).code === UNIQUE_VIOLATION) {
      throw new OfferError(409, `You already have an open offer on this card. Wait for ${input.sellerUsername} to answer it, or withdraw it first.`);
    }
    throw err;
  }

  log.info('Offer made', { offerId: id, sellerId, buyerId, amount: input.amount });
  return negotiation_with(buyerId, 'buyer', id);
}

//-----------------
// Answering an offer
//-----------------

// The offer and which side the user is on. Someone else's offer is 404, the same as one that doesn't exist
async function offer_for(userId: number, offerId: number): Promise<{ offer: OfferRow; side: OfferSide }> {
  const offer = await db_get_offer(offerId);
  if (offer?.sellerId === userId) return { offer, side: 'seller' };
  if (offer?.buyerId === userId) return { offer, side: 'buyer' };
  throw new OfferError(404, 'Offer not found.');
}

function require_pending(offer: OfferRow): void {
  if (offer.status !== 'pending') throw new OfferError(409, `This offer was already ${offer.status}.`);
}

// Accept, decline and counter are for the person the offer was made to
function require_their_offer(offer: OfferRow, side: OfferSide): void {
  require_pending(offer);
  if (offer.madeBy === side) {
    throw new OfferError(409, 'You made this offer, so it\'s waiting on the other person. You can withdraw it instead.');
  }
}

// The repo returns null when the offer changed between reading it and updating it, e.g. the other person withdrew it
async function changed_meanwhile(offerId: number): Promise<OfferError> {
  const now = await db_get_offer(offerId);
  return new OfferError(409, now && now.status !== 'pending' ? `This offer was already ${now.status}.` : 'This offer changed. Reload and try again.');
}

export async function accept_offer(userId: number, offerId: number): Promise<Negotiation> {
  const { offer, side } = await offer_for(userId, offerId);
  require_their_offer(offer, side);

  if (await db_accept_offer(offerId) === null) {
    if (await db_has_accepted_offer(offer.sellerId, offer.tcgplayerId, offer.printing)) {
      throw new OfferError(409, 'An offer on this card was already accepted.');
    }
    throw await changed_meanwhile(offerId);
  }
  log.info('Offer accepted', { offerId, sellerId: offer.sellerId, buyerId: offer.buyerId, amount: offer.amount });
  return negotiation_with(userId, side, offerId);
}

export async function decline_offer(userId: number, offerId: number): Promise<Negotiation> {
  const { offer, side } = await offer_for(userId, offerId);
  require_their_offer(offer, side);
  if (await db_close_offer(offerId, 'declined') === null) throw await changed_meanwhile(offerId);
  return negotiation_with(userId, side, offerId);
}

export async function counter_offer(userId: number, offerId: number, amount: number, note: string | null): Promise<Negotiation> {
  const { offer, side } = await offer_for(userId, offerId);
  require_their_offer(offer, side);
  if (amount === offer.amount) throw new OfferError(400, 'A counter needs a different amount. To agree to this one, accept it.');

  const counterId = await db_counter_offer(offerId, amount, note, side);
  if (counterId === null) throw await changed_meanwhile(offerId);
  return negotiation_with(userId, side, counterId);
}

export async function withdraw_offer(userId: number, offerId: number): Promise<Negotiation> {
  const { offer, side } = await offer_for(userId, offerId);
  require_pending(offer);
  if (offer.madeBy !== side) throw new OfferError(409, "You can only withdraw an offer you made. Decline this one instead.");
  if (await db_close_offer(offerId, 'withdrawn') === null) throw await changed_meanwhile(offerId);
  return negotiation_with(userId, side, offerId);
}
