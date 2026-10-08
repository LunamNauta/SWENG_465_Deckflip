import type { Request, Response } from 'express';
import { db_get_inventories, db_get_inventory_by_user_id, db_create_inventory, db_add_card_to_inventory, db_rmv_card_from_inventory } from './inventories.repo.ts';

// GET /api/inventory - Retreive all inventories
export async function get_inventories(_req: Request, res: Response): Promise<void> {
    try {
        const inventories = await db_get_inventories();
        res.status(200).json(inventories);
    }
    catch (err) {
        res.status(500).json({error: (err as Error).message});
    }
};

// GET /api/inventory/me - Get the logged in user's inventory
export async function get_user_inventory(_req: Request, res: Response) {
    const user_id: number = res.locals.userId;

    try {
        const user_inv = await db_get_inventory_by_user_id(user_id);
        res.status(200).json(user_inv)
    }
    catch (err) {
        res.status(500).json({ error: "Couldn't retrieve user's inventory"})
    }
};

// POST /api/inventory - Create a new inventory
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
        const newInventory = await db_create_inventory(userId, cards);

        res.status(201).json(newInventory);
    }
    catch (err) {
        res.status(500).json({ error: 'Failed to create inventory.' });
    }
}

export async function update_inventory(req: Request, res: Response): Promise<void> {
    const { userId, card } = req.body;

    if (userId === undefined || typeof userId !== 'number') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid user ID.' });
        return;
    }

    if (card === undefined || typeof card !== 'number') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid card ID.' });
        return;
    }
    try {
        const updInventory = await db_add_card_to_inventory(userId, card);

        res.status(201).json(updInventory);
    }
    catch (err) {
        res.status(500).json({ error: 'Failed to update inventory.' });
    }
}

export async function remove_from_inventory(req: Request, res: Response): Promise<void> {
    const { userId, card } = req.body;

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