import type { Express } from 'express';
import { requireAuth } from '../../core/auth.middleware.ts';
import { get_messages, post_message } from './messages.controller.ts';

export function register_messages_api(app: Express): void {
  // Every route needs a logged-in user, and only the buyer and seller of a negotiation can use its chat

  // GET /api/messages?offerId= - A negotiation's chat
  app.get('/api/messages', requireAuth, get_messages);

  // POST /api/messages - Send a message (or a shipping address) in a negotiation's chat
  app.post('/api/messages', requireAuth, post_message);
}
