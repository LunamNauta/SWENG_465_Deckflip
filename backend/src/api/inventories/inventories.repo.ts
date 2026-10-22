// SQL for the inventories table: one row per user, with the ids of the cards they own in a single array
import { query } from '../../core/db.ts';

// One row in the inventories table, with user_id renamed to userId for the frontend
export interface Inventory {
  id: number;
  userId: number;
  cards: number[];
}

const INVENTORY_COLUMNS = 'id, user_id AS "userId", cards';

// Every user's inventory, newest first
export async function db_get_inventories(): Promise<Inventory[]> {
  return await query<Inventory>(`SELECT ${INVENTORY_COLUMNS} FROM inventories ORDER BY id DESC`);
}

// One user's inventory, or null if they don't have one yet
export async function db_get_inventory_by_user_id(userId: number): Promise<Inventory | null> {
  const rows = await query<Inventory>(
    `SELECT ${INVENTORY_COLUMNS} FROM inventories WHERE user_id = $1`,
    [userId]
  );
  return rows[0] ?? null;
}

// Create a user's inventory and return the saved row
export async function db_create_inventory(user_id: number, cards: number[]): Promise<Inventory> {
  const rows = await query<Inventory>(
    `INSERT INTO inventories (user_id, cards) VALUES ($1, $2) RETURNING ${INVENTORY_COLUMNS}`,
    [user_id, cards]
  );
  return rows[0]!;
}

// Add a card id to the end of the user's cards. Null if the user has no inventory
export async function db_add_card_to_inventory(user_id: number, card: number): Promise<Inventory | null> {
  const rows = await query<Inventory>(
    `UPDATE inventories SET cards = array_append(cards, $2) WHERE user_id = $1 RETURNING ${INVENTORY_COLUMNS}`,
    [user_id, card]
  );
  return rows[0] ?? null;
}

// Remove every copy of a card id from the user's cards. Null if the user has no inventory
export async function db_rmv_card_from_inventory(user_id: number, card: number): Promise<Inventory | null> {
  const rows = await query<Inventory>(
    `UPDATE inventories SET cards = array_remove(cards, $2) WHERE user_id = $1 RETURNING ${INVENTORY_COLUMNS}`,
    [user_id, card]
  );
  return rows[0] ?? null;
}
