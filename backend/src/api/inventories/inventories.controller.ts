// The cards each user owns. Data flow: /api/inventory -> here -> inventories.repo.ts -> inventories table
// No screen uses this yet: the Inventory screen lists drafts. Changes only ever apply to the logged-in user (res.locals.userId)

import type { Request, Response } from 'express';
import { is_db_id } from '../../core/validation.ts';
import {
  db_add_card_to_inventory,
  db_create_inventory,
  db_get_inventories,
  db_get_inventory_by_user_id,
  db_rmv_card_from_inventory,
} from './inventories.repo.ts';

const NO_INVENTORY = 'You have no inventory yet. Create one with POST /api/inventory.';

// GET /api/inventory - Retrieve all inventories
export async function get_inventories(_req: Request, res: Response): Promise<void> {
  try {
    res.status(200).json(await db_get_inventories());
  }
  catch (err) {
    console.error('Failed to get inventories:', err);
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
    console.error('Failed to get user inventory:', err);
    res.status(500).json({ error: "Couldn't retrieve user's inventory" });
  }
}

// POST /api/inventory - Create the logged-in user's inventory. Body: { cards: number[] }. A user has one inventory
export async function post_inventories(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId; // Set by requireAuth
  const { cards } = req.body;

  if (!Array.isArray(cards) || !cards.every(is_db_id)) {
    res.status(400).json({ error: 'Missing or invalid cards. Send a list of card ids.' });
    return;
  }

  try {
    if (await db_get_inventory_by_user_id(userId) !== null) {
      res.status(409).json({ error: 'You already have an inventory.' });
      return;
    }

    res.status(201).json(await db_create_inventory(userId, cards));
  }
  catch (err) {
    console.error('Failed to create inventory:', err);
    res.status(500).json({ error: 'Failed to create inventory.' });
  }
}

// PUT /api/inventory/add - Add one card id to the logged-in user's inventory. Body: { card: number }
export async function add_to_inventory(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId; // Set by requireAuth
  const { card } = req.body;

  if (!is_db_id(card)) {
    res.status(400).json({ error: 'Missing or invalid card id.' });
    return;
  }

  try {
    const inventory = await db_add_card_to_inventory(userId, card);
    if (inventory === null) {
      res.status(404).json({ error: NO_INVENTORY });
      return;
    }

    res.status(200).json(inventory);
  }
  catch (err) {
    console.error('Failed to add card to inventory:', err);
    res.status(500).json({ error: 'Failed to update inventory.' });
  }
}

// PUT /api/inventory/remove - Remove one card id from the logged-in user's inventory. Body: { card: number }
export async function remove_from_inventory(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId; // Set by requireAuth
  const { card } = req.body;

  if (!is_db_id(card)) {
    res.status(400).json({ error: 'Missing or invalid card id.' });
    return;
  }

  try {
    const inventory = await db_rmv_card_from_inventory(userId, card);
    if (inventory === null) {
      res.status(404).json({ error: NO_INVENTORY });
      return;
    }

    res.status(200).json(inventory);
  }
  catch (err) {
    console.error('Failed to remove card from inventory:', err);
    res.status(500).json({ error: 'Failed to remove card from inventory.' });
  }
}
