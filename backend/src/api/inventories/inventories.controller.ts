// The cards each user owns. Data flow: Inventory screen -> /api/inventory -> here -> inventories.repo.ts -> inventories table
// TODO: only /me checks the login. The others trust the userId in the body, so anyone can change any inventory

import type { Request, Response } from 'express';
import {
  db_add_card_to_inventory,
  db_create_inventory,
  db_get_inventories,
  db_get_inventory_by_user_id,
  db_rmv_card_from_inventory,
} from './inventories.repo.ts';

// The body for adding or removing one card: { userId: number, card: number }. Sends the 400 and returns null if invalid
function read_card_change(req: Request, res: Response): { userId: number; card: number } | null {
  const { userId, card } = req.body;

  if (userId === undefined || typeof userId !== 'number') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid user ID.' });
    return null;
  }

  if (card === undefined || typeof card !== 'number') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid card ID.' });
    return null;
  }

  return { userId, card };
}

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

// GET /api/inventory/me - Get the logged-in user's inventory (requireAuth sets res.locals.userId)
export async function get_user_inventory(_req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;

  try {
    res.status(200).json(await db_get_inventory_by_user_id(userId));
  }
  catch (err) {
    console.error('Failed to get user inventory:', err);
    res.status(500).json({ error: "Couldn't retrieve user's inventory" });
  }
}

// POST /api/inventory - Create a new inventory. Body: { userId: number, cards: number[] }
export async function post_inventories(req: Request, res: Response): Promise<void> {
  const { userId, cards } = req.body;

  if (userId === undefined || typeof userId !== 'number') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid user ID.' });
    return;
  }

  if (cards === undefined || !Array.isArray(cards)) {
    res.status(400).json({ error: 'Bad Request: Missing or invalid cards.' });
    return;
  }

  try {
    res.status(201).json(await db_create_inventory(userId, cards));
  }
  catch (err) {
    console.error('Failed to create inventory:', err);
    res.status(500).json({ error: 'Failed to create inventory.' });
  }
}

// PUT /api/inventory/add - Add one card id to a user's inventory
export async function update_inventory(req: Request, res: Response): Promise<void> {
  const change = read_card_change(req, res);
  if (!change) return;

  try {
    res.status(201).json(await db_add_card_to_inventory(change.userId, change.card));
  }
  catch (err) {
    console.error('Failed to add card to inventory:', err);
    res.status(500).json({ error: 'Failed to update inventory.' });
  }
}

// PUT /api/inventory/remove - Remove one card id from a user's inventory
export async function remove_from_inventory(req: Request, res: Response): Promise<void> {
  const change = read_card_change(req, res);
  if (!change) return;

  try {
    res.status(201).json(await db_rmv_card_from_inventory(change.userId, change.card));
  }
  catch (err) {
    console.error('Failed to remove card from inventory:', err);
    res.status(500).json({ error: 'Failed to remove card from inventory.' });
  }
}
