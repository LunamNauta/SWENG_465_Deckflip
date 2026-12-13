// The cards each user owns. Data flow: /api/inventory -> here -> inventories.repo.ts -> inventories table
// Changes only ever apply to the logged-in user (res.locals.userId)

import type { Request, Response } from 'express';
import {
  db_add_card_to_inventory,
  db_create_inventory,
  db_get_inventories,
  db_get_inventory_by_user_id,
  db_rmv_card_from_inventory,
  db_update_card,
} from './inventories.repo.ts';
import { db_delete_unlisted_draft_for_card } from '../drafts/drafts.repo.ts';
import { logger } from '../../core/logger.ts';

const log = logger('inventories');

const NO_INVENTORY = 'You have no inventory yet. Create one with POST /api/inventory.';
const HAS_INVENTORY = 'You already have an inventory. Add cards with PUT /api/inventory/add.';

// The card fields that POST, PUT add and PUT me all take in the request body
interface CardBody {
  cardId: number;
  cardName: string;
  setName: string;
  cardNumber: string;
  printing: string;
  cardImage: string;
  game: string;
  grade: string;
  price: number | null; // null until the card has been priced
  cardStatus: string;
  sites: string[]; // Empty until the card is crosslisted
}

// Checks the card fields of a request body. Returns the card, or the message for a 400 response
function read_card(body: Record<string, unknown> | undefined): CardBody | string {
  const { cardId, cardName, setName, cardNumber, printing, cardImage, game, grade, price, cardStatus, sites } = body ?? {};

  if (typeof cardId !== 'number') return 'Bad Request: Missing or invalid cards.';
  if (typeof cardImage !== 'string') return 'Bad Request: Missing or invalid card image url.';
  if (typeof cardName !== 'string') return 'Bad Request: Missing or invalid card name.';
  if (typeof setName !== 'string') return 'Bad Request: Missing or invalid card set.';
  if (typeof cardNumber !== 'string') return 'Bad Request: Invalid card number.';
  if (typeof printing !== 'string') return 'Bad Request: Invalid card printing.';
  if (typeof game !== 'string') return 'Bad Request: Missing or invalid trading card game.';
  if (typeof grade !== 'string') return 'Bad Request: Missing or invalid card grade';
  if (price !== null && typeof price !== 'number') return 'Bad Request: Missing or invalid card value';
  if (typeof cardStatus !== 'string') return 'Bad Request: Missing or invalid card status';
  if (!Array.isArray(sites) || !sites.every((site) => typeof site === 'string')) return 'Bad Request: Missing or invalid crosslisted sites';

  return { cardId, cardName, setName, cardNumber, printing, cardImage, game, grade, price, cardStatus, sites };
}

// GET /api/inventory - Retrieve all inventories
export async function get_inventories(_req: Request, res: Response): Promise<void> {
  try {
    res.status(200).json(await db_get_inventories());
  }
  catch (err) {
    log.error('Failed to get inventories', err);
    res.status(500).json({ error: 'Failed to get inventories.' });
  }
}

// GET /api/inventory/me - Get the logged-in user's inventory
export async function get_user_inventory(_req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId; // Set by requireAuth

  try {
    const inventory = await db_get_inventory_by_user_id(userId);
    if (inventory === null) {
      res.status(404).json({ error: NO_INVENTORY });
      return;
    }
    res.status(200).json(inventory);
  }
  catch (err) {
    log.error('Failed to get user inventory', err);
    res.status(500).json({ error: "Couldn't retrieve user's inventory" });
  }
}

// POST /api/inventory - Create the logged-in user's inventory with one card. A user has one inventory, so a second call
// answers 409
export async function post_inventories(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId; // Set by requireAuth

  if (typeof userId !== 'number') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid user ID.' });
    return;
  }
  const card = read_card(req.body);
  if (typeof card === 'string') {
    res.status(400).json({ error: card });
    return;
  }

  try {
    // A second inventory would split the user's cards between two rows, so refuse instead of making one
    if (await db_get_inventory_by_user_id(userId) !== null) {
      res.status(409).json({ error: HAS_INVENTORY });
      return;
    }
    const newInventory = await db_create_inventory(
      userId, [card.cardId], [card.cardName], [card.setName], [card.cardNumber], [card.printing], [card.cardImage],
      [card.game], [card.grade], [card.price], [card.cardStatus], [card.sites],
    );
    res.status(201).json(newInventory);
  }
  catch (err) {
    log.error('Failed to create inventory', err);
    res.status(500).json({ error: 'Failed to create inventory.' });
  }
}

// PUT /api/inventory/add - Adds a card to the logged-in user's inventory, creating the inventory if they have none yet
export async function add_to_inventory(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId; // Set by requireAuth

  if (typeof userId !== 'number') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid user ID.' });
    return;
  }
  const card = read_card(req.body);
  if (typeof card === 'string') {
    res.status(400).json({ error: card });
    return;
  }

  try {
    // Null means the user has no inventory row to add to, so this card becomes their first
    const inventory = await db_add_card_to_inventory(
      userId, card.cardId, card.cardName, card.setName, card.cardNumber, card.printing, card.cardImage,
      card.game, card.grade, card.price, card.cardStatus, card.sites,
    ) ?? await db_create_inventory(
      userId, [card.cardId], [card.cardName], [card.setName], [card.cardNumber], [card.printing], [card.cardImage],
      [card.game], [card.grade], [card.price], [card.cardStatus], [card.sites],
    );
    res.status(201).json(inventory);
  }
  catch (err) {
    log.error('Failed to add card to inventory', err);
    res.status(500).json({ error: 'Failed to update inventory.' });
  }
}

// PUT /api/inventory/me - Updates the card data for a card in the inventory
export async function update_inventory(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId; // Set by requireAuth

  if (typeof userId !== 'number') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid user ID.' });
    return;
  }
  const card = read_card(req.body);
  if (typeof card === 'string') {
    res.status(400).json({ error: card });
    return;
  }

  try {
    const updInventory = await db_update_card(
      userId, card.cardId, card.cardName, card.setName, card.cardNumber, card.printing, card.cardImage,
      card.game, card.grade, card.price, card.cardStatus, card.sites,
    );
    res.status(201).json(updInventory);
  }
  catch (err) {
    log.error('Failed to update card', err);
    res.status(500).json({ error: 'Failed to update inventory.' });
  }
}

// DELETE /api/inventory/remove - Removes a card from the logged-in user's inventory
// Body: { cardId: number, position?: number, printing?: string }. position is the card's 1-based place in the inventory (card i of GET /api/inventory/me is i + 1).
// Send it when the same card can be in the inventory more than once, so the copy the user picked is the one that goes.
// printing is the removed card's printing. With it, the card's unpublished draft is deleted too (a draft with a live eBay listing is kept)
export async function remove_from_inventory(req: Request, res: Response): Promise<void> {
  const { cardId, position, printing } = req.body ?? {};
  const userId: number = res.locals.userId;

  if (typeof userId !== 'number') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid user ID.' });
    return;
  }
  if (typeof cardId !== 'number' || !Number.isInteger(cardId)) {
    res.status(400).json({ error: 'Bad Request: Missing or invalid card ID.' });
    return;
  }
  if (position !== undefined && position !== null && (typeof position !== 'number' || !Number.isInteger(position) || position < 1)) {
    res.status(400).json({ error: 'Bad Request: position must be a whole number from 1.' });
    return;
  }

  if (printing !== undefined && printing !== null && typeof printing !== 'string') {
    res.status(400).json({ error: 'Bad Request: printing must be text.' });
    return;
  }

  try {
    const updInventory = await db_rmv_card_from_inventory(userId, cardId, typeof position === 'number' ? position : null);
    if (!updInventory) {
      res.status(404).json({ error: 'That card is no longer in your inventory. Refresh the page.' });
      return;
    }
    // The card is already gone from the inventory, so a failure here must not turn the removal into an error
    if (typeof printing === 'string') {
      try {
        await db_delete_unlisted_draft_for_card(userId, cardId, printing);
      }
      catch (err) {
        log.error('Removed card but could not clean up its draft', err);
      }
    }
    res.status(200).json(updInventory);
  }
  catch (err) {
    log.error('Failed to remove card from inventory', err);
    res.status(500).json({ error: 'Failed to remove card from inventory.' });
  }
}
