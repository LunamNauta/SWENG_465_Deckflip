import type { Express } from 'express';
import { requireAuth } from '../../core/auth.middleware.ts';
import { get_offers, post_accept, post_counter, post_decline, post_offer, post_withdraw } from './offers.controller.ts';

export function register_offers_api(app: Express): void {
  // Every route needs a logged-in user, so requireAuth runs first and sets res.locals.userId.
  // :id is always the newest offer in a negotiation. Each answer returns the whole negotiation as the user now sees it

  // GET /api/offers?box=received|sent - Offers on your cards, or offers you made, grouped into negotiations
  app.get('/api/offers', requireAuth, get_offers);

  // POST /api/offers - Make an offer on a card from someone's storefront
  app.post('/api/offers', requireAuth, post_offer);

  // POST /api/offers/:id/accept - Agree to an offer made to you
  app.post('/api/offers/:id/accept', requireAuth, post_accept);

  // POST /api/offers/:id/decline - Turn down an offer made to you
  app.post('/api/offers/:id/decline', requireAuth, post_decline);

  // POST /api/offers/:id/counter - Answer an offer made to you with a different amount
  app.post('/api/offers/:id/counter', requireAuth, post_counter);

  // POST /api/offers/:id/withdraw - Take back an offer you made
  app.post('/api/offers/:id/withdraw', requireAuth, post_withdraw);
}
