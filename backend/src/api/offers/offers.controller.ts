// Offers on storefront cards: a buyer makes one, then the two sides accept, decline, counter or withdraw.
// Data flow: Storefront and Offers screens -> /api/offers -> here (reads the request) -> offers.service.ts (the rules)
//   -> offers.repo.ts
// Every route needs a logged-in user, so requireAuth has set res.locals.userId

import type { Request, Response } from 'express';
import { logger } from '../../core/logger.ts';
import { is_db_id, is_filled } from '../../core/validation.ts';
import {
  accept_offer, counter_offer, decline_offer, list_negotiations, make_offer, OfferError, withdraw_offer,
} from './offers.service.ts';

const log = logger('offers');

// $0.01 to $99,999.99, the most a NUMERIC(12, 2) price in this app goes up to
const MIN_CENTS = 1;
const MAX_CENTS = 9_999_999;
const MAX_NOTE_LENGTH = 500;

// A dollar amount rounded to cents, or what's wrong with it
function read_amount(value: unknown): number | string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Missing or invalid amount. Send a number of dollars, e.g. 42.5.';
  const cents = Math.round(value * 100);
  if (cents < MIN_CENTS || cents > MAX_CENTS) return 'amount must be from 0.01 to 99999.99.';
  return cents / 100;
}

// The optional note, trimmed: null when it's left out or blank. A string result is what's wrong with it
function read_note(value: unknown): { note: string | null } | string {
  if (value === undefined || value === null) return { note: null };
  if (typeof value !== 'string') return 'Invalid note. Send text, or leave it out.';
  const note = value.trim();
  if (note.length > MAX_NOTE_LENGTH) return `note can be at most ${MAX_NOTE_LENGTH} characters.`;
  return { note: note === '' ? null : note };
}

// The :id in /api/offers/:id/..., or null if it isn't a valid id
function read_offer_id(req: Request): number | null {
  const id = Number(req.params.id);
  return is_db_id(id) ? id : null;
}

// Runs the service call and answers with its result. OfferError carries its own status; anything else is a 500
async function answer(res: Response, status: number, what: string, run: () => Promise<unknown>): Promise<void> {
  try {
    res.status(status).json(await run());
  }
  catch (err) {
    if (err instanceof OfferError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    log.error(`Failed to ${what}`, err);
    res.status(500).json({ error: `Failed to ${what}.` });
  }
}

// GET /api/offers?box=received|sent - received: offers on your cards. sent: offers you made on other sellers' cards.
// Grouped into negotiations, newest activity first
export async function get_offers(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  const { box } = req.query;
  if (box !== 'received' && box !== 'sent') {
    res.status(400).json({ error: 'Missing or invalid box. Use received or sent.' });
    return;
  }
  await answer(res, 200, 'list offers', async () => ({
    offers: await list_negotiations(userId, box === 'received' ? 'seller' : 'buyer'),
  }));
}

// POST /api/offers - Make an offer on a card from someone's storefront
export async function post_offer(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  const { sellerUsername, tcgplayerId, printing, amount, note } = (req.body ?? {}) as Record<string, unknown>;

  if (!is_filled(sellerUsername)) {
    res.status(400).json({ error: 'Missing or invalid sellerUsername.' });
    return;
  }
  if (!is_db_id(tcgplayerId)) {
    res.status(400).json({ error: 'Missing or invalid tcgplayerId.' });
    return;
  }
  if (!is_filled(printing)) {
    res.status(400).json({ error: 'Missing or invalid printing.' });
    return;
  }
  const dollars = read_amount(amount);
  if (typeof dollars === 'string') {
    res.status(400).json({ error: dollars });
    return;
  }
  const message = read_note(note);
  if (typeof message === 'string') {
    res.status(400).json({ error: message });
    return;
  }

  await answer(res, 201, 'make the offer', () => make_offer(userId, {
    sellerUsername: sellerUsername.trim(), tcgplayerId, printing: printing.trim(), amount: dollars, note: message.note,
  }));
}

// POST /api/offers/:id/accept - Agree to the newest offer in a negotiation
export async function post_accept(req: Request, res: Response): Promise<void> {
  const id = read_offer_id(req);
  if (id === null) {
    res.status(400).json({ error: 'Invalid offer id.' });
    return;
  }
  await answer(res, 200, 'accept the offer', () => accept_offer(res.locals.userId, id));
}

// POST /api/offers/:id/decline - Turn the offer down, which ends the negotiation
export async function post_decline(req: Request, res: Response): Promise<void> {
  const id = read_offer_id(req);
  if (id === null) {
    res.status(400).json({ error: 'Invalid offer id.' });
    return;
  }
  await answer(res, 200, 'decline the offer', () => decline_offer(res.locals.userId, id));
}

// POST /api/offers/:id/counter - Answer with a different amount. The other person then accepts, declines or counters
export async function post_counter(req: Request, res: Response): Promise<void> {
  const id = read_offer_id(req);
  if (id === null) {
    res.status(400).json({ error: 'Invalid offer id.' });
    return;
  }
  const { amount, note } = (req.body ?? {}) as Record<string, unknown>;
  const dollars = read_amount(amount);
  if (typeof dollars === 'string') {
    res.status(400).json({ error: dollars });
    return;
  }
  const message = read_note(note);
  if (typeof message === 'string') {
    res.status(400).json({ error: message });
    return;
  }
  await answer(res, 201, 'counter the offer', () => counter_offer(res.locals.userId, id, dollars, message.note));
}

// POST /api/offers/:id/withdraw - Take back an offer you made, while it's still waiting
export async function post_withdraw(req: Request, res: Response): Promise<void> {
  const id = read_offer_id(req);
  if (id === null) {
    res.status(400).json({ error: 'Invalid offer id.' });
    return;
  }
  await answer(res, 200, 'withdraw the offer', () => withdraw_offer(res.locals.userId, id));
}
