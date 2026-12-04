// Search over existing_cards for the Editor's name, set and number fields, which can be filled in any order

// Data flow: Editor.tsx's search fields -> /api/cards/* -> here -> cards.repo.ts -> existing_cards (filled by scripts/import-cards.ts)

import type { Request, Response } from 'express';
import { INVALID_GAME, is_game } from '../../core/games.ts';
import { query_text } from '../../core/validation.ts';
import { get_catalog_prices, get_popular_prices } from '../market/market.service.ts';
import type { CatalogPrintingPrice } from '../market/market.service.ts';
import { db_get_inventory_by_user_id } from '../inventories/inventories.repo.ts';
import { db_get_card_sets, db_get_card_versions, db_list_game_sets, db_list_set_cards, db_list_set_progress, db_popular_cards, db_search_card_names, db_search_catalog, POPULAR_CARD_NAMES } from './cards.repo.ts';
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

// Prices for one product, keyed by printing name in lowercase, first row kept when TCGAPI repeats a printing
function prices_for_card(rows: CatalogPrintingPrice[]): CatalogPrintingPrice[] {
  const kept: CatalogPrintingPrice[] = [];
  for (const row of rows) {
    const printing = row.printing.trim().toLowerCase();
    if (kept.some((price) => price.printing.trim().toLowerCase() === printing)) continue;
    kept.push(row);
  }
  return kept;
}

// GET /api/cards/set-list?game=Pokemon - Every set for that game, newest first
export async function get_game_sets(req: Request, res: Response): Promise<void> {
  const { game } = req.query;

  if (!is_game(game)) {
    res.status(400).json({ error: INVALID_GAME });
    return;
  }

  try {
    res.status(200).json(await db_list_game_sets(game));
  }
  catch (err) {
    log.error('Failed to list card sets', err);
    res.status(500).json({ error: 'Failed to list card sets.' });
  }
}

// GET /api/cards/catalog?game=Pokemon[&q=charizard][&set=Base Set]
// With q, cards from the local TCGplayer catalog plus current prices for that search.
// Without q (or with fewer than 2 characters), the newest printings of popular cards.
// Prices are cached TCGAPI searches; if those fail, cards still come back with prices: []
export async function get_card_catalog(req: Request, res: Response): Promise<void> {
  const { game } = req.query;
  const text = query_text(req.query.q);
  const setName = query_text(req.query.set);

  if (!is_game(game)) {
    res.status(400).json({ error: INVALID_GAME });
    return;
  }

  const popular = text === null || text.length < 2;

  try {
    const found = popular
      ? await db_popular_cards(game, POPULAR_CARD_NAMES[game], setName)
      : await db_search_catalog(game, text, setName);
    const live = popular
      ? await get_popular_prices(game, POPULAR_CARD_NAMES[game])
      : await get_catalog_prices(game, text);
    const byId = new Map<number, CatalogPrintingPrice[]>();
    for (const price of live ?? []) {
      const list = byId.get(price.tcgplayerId) ?? [];
      list.push(price);
      byId.set(price.tcgplayerId, list);
    }

    res.status(200).json({
      cards: found.cards.map((card) => ({
        ...card,
        game,
        prices: prices_for_card(byId.get(card.tcgplayerId) ?? []).map((price) => ({
          printing: price.printing,
          marketPrice: price.marketPrice,
          lowPrice: price.lowPrice,
          priceAsOf: price.priceAsOf,
        })),
      })),
      sets: found.sets,
      livePrices: live !== null,
      popular,
    });
  }
  catch (err) {
    log.error('Failed to search the card catalog', err);
    res.status(500).json({ error: 'Failed to search the card catalog.' });
  }
}

// GET /api/cards/set-progress?game=Pokemon - Every set, with how many of its cards the user owns
export async function get_set_progress(req: Request, res: Response): Promise<void> {
  const { game } = req.query;
  const userId: number = res.locals.userId;

  if (!is_game(game)) {
    res.status(400).json({ error: INVALID_GAME });
    return;
  }

  try {
    const inventory = await db_get_inventory_by_user_id(userId);
    const owned = (inventory?.cardId ?? []).filter((id) => Number.isInteger(id));
    res.status(200).json(await db_list_set_progress(game, owned));
  }
  catch (err) {
    log.error('Failed to list set progress', err);
    res.status(500).json({ error: 'Failed to list set progress.' });
  }
}

// GET /api/cards/in-set?game=Pokemon&set=Base Set - Every card in that set, for the Collector checklist.
// Prices are left off. Pricing a whole set would spend the daily TCGplayer search limit.
export async function get_set_cards(req: Request, res: Response): Promise<void> {
  const { game } = req.query;
  const setName = query_text(req.query.set);

  if (!is_game(game)) {
    res.status(400).json({ error: INVALID_GAME });
    return;
  }
  if (setName === null) {
    res.status(400).json({ error: 'Missing set.' });
    return;
  }

  try {
    const cards = await db_list_set_cards(game, setName);
    res.status(200).json(cards.map((card) => ({ ...card, game })));
  }
  catch (err) {
    log.error('Failed to list cards in a set', err);
    res.status(500).json({ error: 'Failed to list cards in that set.' });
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
