import type { Express } from 'express';
import { requireAuth } from '../../core/auth.middleware.ts';
import { get_card_names, get_card_sets, get_card_versions } from './cards.controller.ts';

export function register_cards_api(app: Express): void {
  // All three need a logged-in user, since only the Editor uses them

  // GET /api/cards/names?game=Pokemon&q=charz - Card names that fuzzy match what the user typed
  app.get('/api/cards/names', requireAuth, get_card_names);

  // GET /api/cards/sets?game=Pokemon&name=Charizard ex&q=obs - Sets that have this card, narrowed by q if given
  app.get('/api/cards/sets', requireAuth, get_card_sets);

  // GET /api/cards/versions?game=Pokemon&name=Charizard ex&set=SV03: Obsidian Flames - Every version of the card in that set
  app.get('/api/cards/versions', requireAuth, get_card_versions);
}
