import { query } from '../db.ts';

// Definition for 'Inventory' resource
export interface Inventory { 
    id: number;
    userId: number;
    cards: number[];
}

export async function db_get_inventories(): Promise<Inventory[]> {
    return await query<Inventory>('SELECT id, user_id AS "userId", cards FROM inventories ORDER BY id DESC');
}

export async function db_get_inventory_by_user_id(userId: number): Promise<Inventory | null> {
    const rows = await query<Inventory>(
        'SELECT id, user_id AS "userId", cards FROM inventories WHERE user_id = $1',
        [userId]
      );
    return rows[0] ?? null;
}

export async function db_create_inventory(user_id: number, cards: number[]) {
    const rows = await query<Inventory>(
        'INSERT INTO inventories (user_id, cards) VALUES ($1, $2) RETURNING id, user_id AS "userId", cards',
        [user_id, cards]
    );
    return rows[0]!;
}

export async function db_add_card_to_inventory(user_id: number, card: number) {
    const rows = await query<Inventory>(
        'UPDATE inventories SET cards = array_append(cards, $2) WHERE user_id = $1 RETURNING id, user_id AS "userId, cards',
        [user_id, card]
      );
    return rows[0] ?? null;
}

/*
export async function db_rmv_card_from_inventory(user_id: number, card: number) {
    const rows = await query<Inventory>(
        'UPDATE inventories SET cards = array_remove(cards, $2) WHERE user_id = $1 RETURNING id, user_id AS "userId, cards',
        [user_id, card]
      );
    return rows[0] ?? null;
}
*/