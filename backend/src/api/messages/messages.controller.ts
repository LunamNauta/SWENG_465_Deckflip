// Messages between a buyer and a seller about one sale (payment details, where to ship).
// Data flow: Offers screen -> /api/messages -> here (reads the request) -> messages.service.ts (the rules) -> messages.repo.ts
// Every route needs a logged-in user, so requireAuth has set res.locals.userId

import type { Request, Response } from 'express';
import { logger } from '../../core/logger.ts';
import { is_db_id } from '../../core/validation.ts';
import { list_messages, MessageError, send_message } from './messages.service.ts';

const log = logger('messages');

// Runs the service call and answers with its result. MessageError carries its own status; anything else is a 500
async function answer(res: Response, status: number, what: string, run: () => Promise<unknown>): Promise<void> {
  try {
    res.status(status).json(await run());
  }
  catch (err) {
    if (err instanceof MessageError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    log.error(`Failed to ${what}`, err);
    res.status(500).json({ error: `Failed to ${what}.` });
  }
}

// GET /api/messages?offerId=12 - The chat for the negotiation that offer 12 belongs to. Marks the other person's messages read
export async function get_messages(req: Request, res: Response): Promise<void> {
  const offerId = Number(req.query.offerId);
  if (!is_db_id(offerId)) {
    res.status(400).json({ error: 'Missing or invalid offerId.' });
    return;
  }
  await answer(res, 200, 'load messages', async () => ({ messages: await list_messages(res.locals.userId, offerId) }));
}

// POST /api/messages - Send a message in a negotiation's chat. kind 'address' marks a shipping address, shown set apart
export async function post_message(req: Request, res: Response): Promise<void> {
  const { offerId, kind, body } = (req.body ?? {}) as Record<string, unknown>;
  if (!is_db_id(offerId)) {
    res.status(400).json({ error: 'Missing or invalid offerId.' });
    return;
  }
  if (kind !== undefined && kind !== 'text' && kind !== 'address') {
    res.status(400).json({ error: 'Invalid kind. Use text or address.' });
    return;
  }
  if (typeof body !== 'string') {
    res.status(400).json({ error: 'Missing or invalid body.' });
    return;
  }
  await answer(res, 201, 'send the message', async () => ({
    messages: await send_message(res.locals.userId, offerId, kind ?? 'text', body),
  }));
}
