// SQL for the inventories table: one row per user, with the ids of the cards they own in a single array
import { query } from '../../core/db.ts';
import type { Game } from '../../core/games.ts';

// One row in the inventories table, with user_id renamed to userId for the frontend
export interface Inventory {
    id: number;
    userId: number;
    cardId: number[];
    cardName: string[];
    setName: string[];
    cardNumber: string[] | null;
    printing: string[];
    cardImage: string[];
    game: Game[];
    grade: string[];
    value: number[];
    status: string[]; // Whether it's a draft or a listing.
    sites: string[][];
}

// Each card's crosslisted sites are stored as one JSON text, e.g. '["eBay","TCGplayer"]', so every column is a flat array.
// Postgres can't append to or slice a 2-D array, and its rows can't differ in length ('{}' next to '{"eBay"}')
const sites_to_text = (sites: string[]): string => JSON.stringify(sites);
const read_sites = (row: Inventory): Inventory => ({ ...row, sites: (row.sites as unknown as string[]).map((text) => JSON.parse(text) as string[]) });

// Every user's inventory, newest first
export async function db_get_inventories(): Promise<Inventory[]> {
    return (await query<Inventory>('SELECT id, user_id AS "userId", card_id AS "cardId", card_name AS "cardName", set_name AS "setName", card_number AS "cardNumber", printing, card_image AS "cardImage", game, grade, price AS value, card_status AS status, sites FROM inventories ORDER BY id DESC')).map(read_sites);
  }

// How many of the user's cards are published. Each card's status is one element of card_status, so unnest it to count.
// 0 when the user has no inventory yet
export async function db_count_published(userId: number): Promise<number> {
    const rows = await query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
        FROM inventories i CROSS JOIN LATERAL unnest(i.card_status) AS s(status)
        WHERE i.user_id = $1 AND lower(s.status) = 'published'`,
        [userId]
    );
    return rows[0]?.count ?? 0;
}

// What the user's sold cards sold for, added up. unnest with two arrays pairs each card's status with its price.
// The price is the "Sold for" amount from the card page. ::float8 so pg hands back a number, not a string. 0 with no sales
export async function db_sum_sold(userId: number): Promise<number> {
    const rows = await query<{ total: number }>(
        `SELECT COALESCE(SUM(s.price), 0)::float8 AS total
        FROM inventories i CROSS JOIN LATERAL unnest(i.card_status, i.price) AS s(status, price)
        WHERE i.user_id = $1 AND lower(s.status) = 'sold'`,
        [userId]
    );
    return rows[0]?.total ?? 0;
}

// One user's inventory, or null if they don't have one yet
export async function db_get_inventory_by_user_id(userId: number): Promise<Inventory | null> {
    const rows = await query<Inventory>(
        'SELECT id, user_id AS "userId", card_id AS "cardId", card_name AS "cardName", set_name AS "setName", card_number AS "cardNumber", printing, card_image AS "cardImage", game, grade, price AS value, card_status AS status, sites FROM inventories WHERE user_id = $1',
        [userId]
      );
    return rows[0] ? read_sites(rows[0]) : null;
}

// Create a user's inventory and return the saved row
export async function db_create_inventory(user_id: number, card_id: number[], card_name: string[], set_name: string[], card_number: string[], printing: string[], card_image: string[], game: string[], grade: string[], price: (number | null)[], card_status: string[], sites: string[][]) {
    const rows = await query<Inventory>(
        'INSERT INTO inventories (user_id, card_id, card_name, set_name, card_number, printing, card_image, game, grade, price, card_status, sites) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id, user_id AS "userId", card_id AS "cardId", card_name AS "cardName", set_name AS "setName", card_number AS "cardNumber", printing, card_image AS "cardImage", game, grade, price AS value, card_status AS status, sites',
        [user_id, card_id, card_name, set_name, card_number, printing, card_image,  game, grade, price, card_status, sites.map(sites_to_text)]
    );
    return read_sites(rows[0]!);
}

// Add a card id to the end of the user's cards. Null if the user has no inventory
export async function db_add_card_to_inventory(user_id: number, card_id: number, card_name: string, set_name: string, card_number: string, printing: string, card_image: string, game: string, grade: string, price: number | null, card_status: string, sites: string[]) {
    const rows = await query<Inventory>(
        'UPDATE inventories SET card_id = array_append(card_id, $2), card_name = array_append(card_name, $3), set_name = array_append(set_name, $4), card_number = array_append(card_number, $5), printing = array_append(printing, $6), card_image = array_append(card_image, $7),  game = array_append(game, $8), grade = array_append(grade, $9), price = array_append(price, $10), card_status = array_append(card_status, $11), sites = array_append(sites, $12) WHERE user_id = $1 RETURNING user_id AS "userId", card_id AS "cardId", card_name AS "cardName", set_name AS "setName", card_number AS "cardNumber", printing, card_image AS "cardImage", game, grade, price AS value, card_status AS status, sites',
        [user_id, card_id, card_name, set_name, card_number, printing, card_image,  game, grade, price, card_status, sites_to_text(sites)]
      );
    return rows[0] ? read_sites(rows[0]) : null;
}

// Updates a card in case of any changes (such as going from a draft to a listing). Null if the card does not exist
export async function db_update_card(user_id: number, card_id: number, card_name: string, set_name: string, card_number: string, printing: string, card_image: string, game: string, grade: string, price: number | null, card_status: string, sites: string[]) {
    const rows = await query<Inventory>(
        `WITH target AS (
            SELECT user_id, array_position(card_id, $2) as pos
            FROM inventories
            WHERE user_id = $1
        )
        UPDATE inventories i
        SET
            card_name[t.pos] = $3,
            set_name[t.pos] = $4,
            card_number[t.pos] = $5,
            printing[t.pos] = $6,
            card_image[t.pos] = $7,
            game[t.pos] = $8,
            grade[t.pos] = $9,
            price[t.pos] = $10,
            card_status[t.pos] = $11,
            sites[t.pos] = $12
        FROM target t
        WHERE i.user_id = t.user_id AND t.pos IS NOT NULL
        RETURNING i.user_id AS "userId", card_id AS "cardId", card_name AS "cardName", set_name AS "setName", card_number AS "cardNumber", printing, card_image AS "cardImage", game, grade, price AS value, card_status AS status, sites`,
        [user_id, card_id, card_name, set_name, card_number, printing, card_image, game, grade, price, card_status, sites_to_text(sites)]
      );
    return rows[0] ? read_sites(rows[0]) : null;
}

// Remove one card from the user's cards. Null if the user has no inventory, or nothing matched
// position is optional and 1-based. With it, only the card at that spot goes, and only if it is still rem_card_id,
// so a stale screen can't remove a different copy of the same card. Without it, the first copy goes.
export async function db_rmv_card_from_inventory(user_id: number, rem_card_id: number, position: number | null = null) {
    const rows = await query<Inventory>(
        `WITH target AS (
            SELECT user_id,
                CASE
                    WHEN $3::int IS NULL THEN array_position(card_id, $2)
                    WHEN card_id[$3::int] = $2 THEN $3::int
                END AS pos
            FROM inventories
            WHERE user_id = $1
        )
        UPDATE inventories i
        SET
            card_id = card_id[1:t.pos-1] || card_id[t.pos+1:coalesce(array_length(card_id, 1), 0)],
            card_image = card_image[1:t.pos-1] || card_image[t.pos+1:coalesce(array_length(card_id, 1), 0)],
            card_name = card_name[1:t.pos-1] || card_name[t.pos+1:coalesce(array_length(card_id, 1), 0)],
            set_name = set_name[1:t.pos-1] || set_name[t.pos+1:coalesce(array_length(card_id, 1), 0)],
            card_number = card_number[1:t.pos-1] || card_number[t.pos+1:coalesce(array_length(card_id, 1), 0)],
            printing = printing[1:t.pos-1] || printing[t.pos+1:coalesce(array_length(card_id, 1), 0)],
            game = game[1:t.pos-1] || game[t.pos+1:coalesce(array_length(card_id, 1), 0)],
            grade = grade[1:t.pos-1] || grade[t.pos+1:coalesce(array_length(card_id, 1), 0)],
            price = price[1:t.pos-1] || price[t.pos+1:coalesce(array_length(card_id, 1), 0)],
            card_status = card_status[1:t.pos-1] || card_status[t.pos+1:coalesce(array_length(card_id, 1), 0)],
            sites = sites[1:t.pos-1] || sites[t.pos+1:coalesce(array_length(card_id, 1), 0)]
        FROM target t
        WHERE i.user_id = t.user_id AND t.pos IS NOT NULL
        RETURNING
            id,
            i.user_id AS "userId",
            card_id AS "cardId",
            card_name AS "cardName",
            set_name AS "setName",
            card_number AS "cardNumber",
            printing,
            card_image AS "cardImage",
            game,
            grade,
            price AS "value",
            card_status AS "status",
            sites`,
        [user_id, rem_card_id, position]
    );
    return rows[0] ? read_sites(rows[0]) : null;
}

