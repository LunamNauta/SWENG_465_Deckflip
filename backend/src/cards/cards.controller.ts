// Search over existing_cards for the Editor's fields. Each field is filtered by the ones before it: name -> set -> number

import type { Request, Response } from 'express';
import { db_get_card_sets, db_get_card_versions, db_search_card_names } from './cards.repo.ts';
import type { ExistingCard } from './cards.repo.ts';

const GAMES: ExistingCard['game'][] = ['Pokemon', 'Magic'];

function is_game(value: unknown): value is ExistingCard['game'] {
  return typeof value === 'string' && (GAMES as string[]).includes(value);
}

// A query string value with the spaces trimmed off, or null if it's missing or empty
function query_text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

const INVALID_GAME = `Missing or invalid game. Must be one of: ${GAMES.join(', ')}.`;

// GET /api/cards/names?game=Pokemon&q=charz - Card names that fuzzy match what the user typed
export async function get_card_names(req: Request, res: Response): Promise<void> {
  const { game } = req.query;
  const text = query_text(req.query.q);

  if (!is_game(game)) {
    res.status(400).json({ error: INVALID_GAME });
    return;
  }

  if (text === null) {
    res.status(400).json({ error: 'Missing q (what the user typed).' });
    return;
  }

  try {
    res.status(200).json(await db_search_card_names(game, text));
  }
  catch (err) {
    console.error('Failed to search card names:', err);
    res.status(500).json({ error: 'Failed to search card names.' });
  }
}

// GET /api/cards/sets?game=Pokemon&name=Charizard ex&q=obs - Sets that have this card. q is optional
export async function get_card_sets(req: Request, res: Response): Promise<void> {
  const { game } = req.query;
  const name = query_text(req.query.name);

  if (!is_game(game)) {
    res.status(400).json({ error: INVALID_GAME });
    return;
  }

  if (name === null) {
    res.status(400).json({ error: 'Missing name (the card name picked in the name field).' });
    return;
  }

  try {
    res.status(200).json(await db_get_card_sets(game, name, query_text(req.query.q)));
  }
  catch (err) {
    console.error('Failed to get card sets:', err);
    res.status(500).json({ error: 'Failed to get card sets.' });
  }
}

// GET /api/cards/versions?game=Pokemon&name=Charizard ex&set=SV03: Obsidian Flames - Every version of the card in that set
export async function get_card_versions(req: Request, res: Response): Promise<void> {
  const { game } = req.query;
  const name = query_text(req.query.name);
  const set = query_text(req.query.set);

  if (!is_game(game)) {
    res.status(400).json({ error: INVALID_GAME });
    return;
  }

  if (name === null || set === null) {
    res.status(400).json({ error: 'Missing name or set (the ones picked in the name and set fields).' });
    return;
  }

  try {
    res.status(200).json(await db_get_card_versions(game, name, set));
  }
  catch (err) {
    console.error('Failed to get card versions:', err);
    res.status(500).json({ error: 'Failed to get card versions.' });
  }
}
