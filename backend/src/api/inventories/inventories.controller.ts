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
  db_update_card,
} from './inventories.repo.ts';
import { logger } from '../../core/logger.ts';

const log = logger('inventories');

const NO_INVENTORY = 'You have no inventory yet. Create one with POST /api/inventory.';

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

// POST /api/inventory - Create the logged-in user's inventory. Body: { cards: number[] }. A user has one inventory
export async function post_inventories(req: Request, res: Response): Promise<void> {
    const { cardId, cardName, setName, cardNumber, printing, cardImage, game, grade, price, cardStatus, sites } = req.body;
    const userId: number = res.locals.userId; // Set by requireAuth

    if (userId === undefined || typeof userId !== 'number') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid user ID.' });
        return;
    }
    if (cardId === undefined || typeof cardId !== 'number') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid cards.' });
        return;
    }
    if (cardImage === undefined || typeof cardImage !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card image url.' });
        return;
    }
    if (cardName === undefined || typeof cardName !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card name.' });
        return;
    }
    if (setName === undefined || typeof setName !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card set.' });
        return;
    }
    if (cardNumber === undefined) {
        res.status(400).json({ error: 'Bad Request: Invalid card number.' });
        return;
    }
    if (printing === undefined || typeof printing !== 'string') {
        res.status(400).json({ error: 'Bad Request: Invalid card printing.' });
        return;
    }
    if (game === undefined || typeof game !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid trading card game.' });
        return;
    }
    if (grade === undefined || typeof grade !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card grade' });
        return;
    }
    if (price === undefined || typeof price !== 'number') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card value' });
        return;
    }
    if (cardStatus === undefined || typeof cardStatus !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card status' });
        return;
    }
    if (sites === undefined || !Array.isArray(sites) || typeof sites[0] !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid crosslisted sites' });
        return;
    }

    try {
        const newInventory = await db_create_inventory(
            userId, 
            [cardId], 
            [cardName], 
            [setName],
            [printing],
            [cardNumber],
            [cardImage], 
            [game], 
            [grade], 
            [price], 
            [cardStatus], 
            [sites]
        );
        res.status(201).json(newInventory);
    }
    catch (err) {
        res.status(500).json({ error: 'Failed to create inventory.' });
    }
}

// POST /inventory/me/add - Adds a card to the logged-in user's inventory
export async function add_to_inventory(req: Request, res: Response): Promise<void> {
    const { cardId, cardName, setName, cardNumber, printing, cardImage, game, grade, price, cardStatus, sites } = req.body;
    const userId: number = res.locals.userId;

    if (userId === undefined || typeof userId !== 'number') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid user ID.' });
        return;
    }
    if (cardId === undefined || typeof cardId !== 'number') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid cards.' });
        return;
    }
    if (cardImage === undefined || typeof cardImage !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card image url.' });
        return;
    }
    if (cardName === undefined || typeof cardName !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card name.' });
        return;
    }
    if (setName === undefined || typeof setName !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card set.' });
        return;
    }
    if (cardNumber === undefined) {
        res.status(400).json({ error: 'Bad Request: Invalid card number.' });
        return;
    }
    if (printing === undefined || typeof printing !== 'string') {
        res.status(400).json({ error: 'Bad Request: Invalid card printing.' });
        return;
    }
    if (game === undefined || typeof game !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid trading card game.' });
        return;
    }
    if (grade === undefined || typeof grade !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card grade' });
        return;
    }
    if (price === undefined || typeof price !== 'number') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card value' });
        return;
    }
    if (cardStatus === undefined || typeof cardStatus !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card status' });
        return;
    }
    if (sites === undefined || !Array.isArray(sites) || typeof sites[0] !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid crosslisted sites' });
        return;
    }

    try {
        const updInventory = await db_add_card_to_inventory(
            userId, 
            cardId, 
            cardName, 
            setName,
            cardNumber,
            printing,
            cardImage,
            game, 
            grade, 
            price, 
            cardStatus, 
            sites
        );
        res.status(201).json(updInventory);
    }
    catch (err) {
        res.status(500).json({ error: 'Failed to update inventory.' });
    }
}

// PUT /api/inventory/me - Updates the card data for a card in the inventory
export async function update_inventory(req: Request, res: Response): Promise<void> {
    const { cardId, cardName, setName, cardNumber, printing, cardImage, game, grade, price, cardStatus, sites } = req.body;
    const userId: number = res.locals.userId;

    if (userId === undefined || typeof userId !== 'number') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid user ID.' });
        return;
    }
    if (cardId === undefined || typeof cardId !== 'number') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid cards.' });
        return;
    }
    if (cardImage === undefined || typeof cardImage !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card image url.' });
        return;
    }
    if (cardName === undefined || typeof cardName !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card name.' });
        return;
    }
    if (setName === undefined || typeof setName !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card set.' });
        return;
    }
    if (cardNumber === undefined) {
        res.status(400).json({ error: 'Bad Request: Invalid card number.' });
        return;
    }
    if (printing === undefined || typeof printing !== 'string') {
        res.status(400).json({ error: 'Bad Request: Invalid card printing.' });
        return;
    }
    if (game === undefined || typeof game !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid trading card game.' });
        return;
    }
    if (grade === undefined || typeof grade !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card grade' });
        return;
    }
    if (price === undefined || typeof price !== 'number') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card value' });
        return;
    }
    if (cardStatus === undefined || typeof cardStatus !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card status' });
        return;
    }
    if (sites === undefined || !Array.isArray(sites) || typeof sites[0] !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid crosslisted sites' });
        return;
    }

    try {
        const updInventory = await db_update_card(
            userId, 
            cardId, 
            cardName, 
            setName,
            cardNumber,
            printing,
            cardImage,
            game, 
            grade, 
            price, 
            cardStatus, 
            sites
        );
        res.status(201).json(updInventory);
    }
    catch (err) {
        res.status(500).json({ error: 'Failed to update inventory.' });
    } 
}

// DELETE /inventory/me/add - Removes a card from the logged-in user's inventory
export async function remove_from_inventory(req: Request, res: Response): Promise<void> {
    const { card } = req.body;
    const userId: number = res.locals.userId;

    if (userId === undefined || typeof userId !== 'number') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid user ID.' });
        return;
    }
    if (card === undefined || typeof card !== 'number') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card ID.' });
        return;
    }
    
    try {
        const updInventory = await db_rmv_card_from_inventory(userId, card);

        res.status(201).json(updInventory);
    }
    catch (err) {
        res.status(500).json({ error: 'Failed to remove card from inventory.' });
    }
}