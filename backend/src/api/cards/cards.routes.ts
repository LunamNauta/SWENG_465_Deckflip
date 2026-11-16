import type { Express } from 'express';
import { requireAuth } from '../../core/auth.middleware.ts';
import { get_card_catalog, get_card_names, get_card_sets, get_card_versions, get_game_sets } from './cards.controller.ts';

export function register_cards_api(app: Express): void {
  // All three need a logged-in user, since only the Editor uses them

  // The Editor's name, set and number fields can be filled in any order, so each takes the others as optional filters

  // GET /api/cards/set-list?game=Pokemon - Every set for that game, newest first
  app.get('/api/cards/set-list', requireAuth, get_game_sets);

  // GET /api/cards/catalog?game=Pokemon&q=charizard[&set=...] - Catalog search for Inventory, with live TCGplayer prices
  app.get('/api/cards/catalog', requireAuth, get_card_catalog);

  // GET /api/cards/names?game=Pokemon&q=charz[&set=...] - Card names that fuzzy match what the user typed, or every name in a set
  app.get('/api/cards/names', requireAuth, get_card_names);

  // GET /api/cards/sets?game=Pokemon[&name=Charizard ex][&q=obs] - Sets, narrowed by the picked name and/or what was typed
  app.get('/api/cards/sets', requireAuth, get_card_sets);

  // GET /api/cards/versions?game=Pokemon[&name=...][&set=...][&q=4/102] - Exact cards, narrowed by name, set and/or typed number
  app.get('/api/cards/versions', requireAuth, get_card_versions);
}
