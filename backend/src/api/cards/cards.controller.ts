// Search over existing_cards for the Editor's name, set and number fields, which can be filled in any order

// Data flow: Editor.tsx's search fields -> /api/cards/* -> here -> cards.repo.ts -> existing_cards (filled by scripts/import-cards.ts)

import type { Request, Response } from 'express';
import { INVALID_GAME, is_game } from '../../core/games.ts';
import { query_text } from '../../core/validation.ts';
import { db_get_card_sets, db_get_card_versions, db_search_card_names } from './cards.repo.ts';
import { logger } from '../../core/logger.ts';

const log = logger('cards');

// The Editor's name, set and number fields can be filled in any order. Each route takes the other fields as optional
// filters, so its options always fit what's already picked. Each needs at least one thing to search by

// GET /api/cards/names?game=Pokemon&q=charz[&set=Base Set] - Card names. q = typed text, set = the picked set
export async function get_card_names(req: Request, res: Response): Promise<void> {
  const { game } = req.query;
  const text = query_text(req.query.q);
  const set = query_text(req.query.set);

  if (!is_game(game)) {
    res.status(400).json({ error: INVALID_GAME });
    return;
  }

  if (text === null && set === null) {
    res.status(400).json({ error: 'Missing q (what the user typed) or set (the picked set).' });
    return;
  }

  try {
    res.status(200).json(await db_search_card_names(game, text, set));
  }
  catch (err) {
    log.error('Failed to search card names', err);
    res.status(500).json({ error: 'Failed to search card names.' });
  }
}

// GET /api/cards/sets?game=Pokemon[&name=Charizard ex][&q=obs] - Sets. name = the picked card name, q = typed text
export async function get_card_sets(req: Request, res: Response): Promise<void> {
  const { game } = req.query;
  const name = query_text(req.query.name);
  const text = query_text(req.query.q);

  if (!is_game(game)) {
    res.status(400).json({ error: INVALID_GAME });
    return;
  }

  if (name === null && text === null) {
    res.status(400).json({ error: 'Missing name (the picked card name) or q (what the user typed).' });
    return;
  }

  try {
    res.status(200).json(await db_get_card_sets(game, name, text));
  }
  catch (err) {
    log.error('Failed to get card sets', err);
    res.status(500).json({ error: 'Failed to get card sets.' });
  }
}

// GET /api/cards/versions?game=Pokemon[&name=Charizard ex][&set=Base Set][&q=4/102] - Exact cards, each with its name and set.
// q = the typed card number
export async function get_card_versions(req: Request, res: Response): Promise<void> {
  const { game } = req.query;
  const name = query_text(req.query.name);
  const set = query_text(req.query.set);
  const number = query_text(req.query.q);

  if (!is_game(game)) {
    res.status(400).json({ error: INVALID_GAME });
    return;
  }

  if (name === null && set === null && number === null) {
    res.status(400).json({ error: 'Missing name, set, or q (the typed card number).' });
    return;
  }

  try {
    res.status(200).json(await db_get_card_versions(game, name, set, number));
  }
  catch (err) {
    log.error('Failed to get card versions', err);
    res.status(500).json({ error: 'Failed to get card versions.' });
  }
}
