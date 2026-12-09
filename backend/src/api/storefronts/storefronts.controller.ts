// Public storefronts: anyone, signed in or not, can browse the sellers on Deckflip and the cards each one has published.
// Data flow: Sellers and Storefront screens -> GET /api/storefronts[/:username] -> here -> storefronts.repo.ts -> users, inventories
// No route here uses requireAuth, so nothing may depend on res.locals.userId

import type { Request, Response } from 'express';
import { logger } from '../../core/logger.ts';
import { is_filled, query_text } from '../../core/validation.ts';
import { db_get_storefront, db_list_sellers, db_search_cards } from './storefronts.repo.ts';

const log = logger('storefronts');

// Limits on a card search, so one request can't build a huge query
const SEARCH_MIN_LENGTH = 2;
const SEARCH_MAX_LENGTH = 60;
const SEARCH_MAX_WORDS = 6;

// GET /api/storefronts - Every seller with at least one published card, most cards first
export async function get_sellers(_req: Request, res: Response): Promise<void> {
  try {
    res.status(200).json({ sellers: await db_list_sellers() });
  }
  catch (err) {
    log.error('Failed to list sellers', err);
    res.status(500).json({ error: 'Failed to list sellers.' });
  }
}

// GET /api/storefronts/:username - One seller and every card they've published, newest first.
// 404 when no user has that username. A seller with nothing published still answers 200, with cards: []
export async function get_storefront(req: Request, res: Response): Promise<void> {
  const { username } = req.params;

  // Sign up trims usernames before saving them, so a padded one could never match
  if (!is_filled(username)) {
    res.status(400).json({ error: 'Missing or invalid username.' });
    return;
  }

  try {
    const storefront = await db_get_storefront(username.trim());
    if (storefront === null) {
      res.status(404).json({ error: `No seller is named ${username.trim()}.` });
      return;
    }
    res.status(200).json(storefront);
  }
  catch (err) {
    log.error('Failed to load a storefront', err);
    res.status(500).json({ error: 'Failed to load the storefront.' });
  }
}

// GET /api/storefronts/search/cards?q=charizard obsidian - Every published card that matches each word typed (in its name, set,
// number, printing or grade), from every seller, cheapest first. 400 when q is missing, shorter than 2 characters or longer than 60
export async function search_cards(req: Request, res: Response): Promise<void> {
  const text = query_text(req.query.q);
  if (text === null || text.length < SEARCH_MIN_LENGTH || text.length > SEARCH_MAX_LENGTH) {
    res.status(400).json({ error: `Type ${SEARCH_MIN_LENGTH} to ${SEARCH_MAX_LENGTH} characters to search for a card.` });
    return;
  }

  // Words past the limit are ignored: the first few already narrow the search down
  const terms = text.split(/\s+/).slice(0, SEARCH_MAX_WORDS);

  try {
    res.status(200).json({ query: text, cards: await db_search_cards(terms) });
  }
  catch (err) {
    log.error('Failed to search cards for sale', err);
    res.status(500).json({ error: 'Failed to search cards.' });
  }
}
