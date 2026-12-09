// SQL for the offers table: a buyer's offer on a published card, and every counter after it.
// A counter is its own row pointing at the offer it answers (parent_id), so one negotiation is a chain of rows.
// See db/init/05_offers.sql for the columns. Every change to an offer's status checks it's still 'pending' in the same
// statement, so two people answering at once can't both win
import { query } from '../../core/db.ts';

export type OfferStatus = 'pending' | 'accepted' | 'declined' | 'countered' | 'withdrawn';
export type OfferSide = 'buyer' | 'seller';

// One row of the offers table, with both usernames
export interface OfferRow {
  id: number;
  sellerId: number;
  sellerUsername: string;
  sellerDisplayName: string | null;
  buyerId: number;
  buyerUsername: string;
  buyerDisplayName: string | null;
  tcgplayerId: number;
  printing: string;
  cardName: string;
  cardImage: string | null;
  askingPrice: number | null;
  amount: number;
  note: string | null;
  madeBy: OfferSide;
  status: OfferStatus;
  parentId: number | null;
  createdAt: Date;
  respondedAt: Date | null;
}

// A published card in a seller's inventory, as an offer copies it
export interface ListedCard {
  cardName: string;
  cardImage: string | null;
  price: number | null;
}

export interface NewOffer {
  sellerId: number;
  buyerId: number;
  tcgplayerId: number;
  printing: string;
  card: ListedCard;
  amount: number;
  note: string | null;
}

const SELECT_OFFERS = `
  SELECT o.id,
         o.seller_id AS "sellerId", s.username AS "sellerUsername", s.display_name AS "sellerDisplayName",
         o.buyer_id AS "buyerId", b.username AS "buyerUsername", b.display_name AS "buyerDisplayName",
         o.tcgplayer_id AS "tcgplayerId", o.printing, o.card_name AS "cardName", o.card_image AS "cardImage",
         o.asking_price AS "askingPrice", o.amount, o.note, o.made_by AS "madeBy", o.status, o.parent_id AS "parentId",
         o.created_at AS "createdAt", o.responded_at AS "respondedAt"
  FROM offers o
  JOIN users s ON s.id = o.seller_id
  JOIN users b ON b.id = o.buyer_id`;

// A user's id by their exact username. Never matched against emails, unlike sign in
export async function db_find_user_id(username: string): Promise<number | null> {
  const rows = await query<{ id: number }>('SELECT id FROM users WHERE username = $1', [username]);
  return rows[0]?.id ?? null;
}

/*
 * The seller's newest published copy of a card, or null if they have no published copy of it.
 * inventories keeps one list per field, so unnest() reads them side by side, one row per card (see storefronts.repo.ts)
 */
export async function db_find_published_card(sellerId: number, tcgplayerId: number, printing: string): Promise<ListedCard | null> {
  const rows = await query<ListedCard>(
    `SELECT c.card_name AS "cardName", NULLIF(c.card_image, '') AS "cardImage", c.price
     FROM inventories i
     CROSS JOIN LATERAL unnest(i.card_id, i.printing, i.card_name, i.card_image, i.price, i.card_status)
       WITH ORDINALITY AS c(card_id, printing, card_name, card_image, price, status, position)
     WHERE i.user_id = $1 AND c.card_id = $2 AND c.printing = $3 AND lower(c.status) = 'published'
     ORDER BY i.id DESC, c.position DESC
     LIMIT 1`,
    [sellerId, tcgplayerId, printing],
  );
  return rows[0] ?? null;
}

// Whether the seller already accepted an offer on this card, from anyone
export async function db_has_accepted_offer(sellerId: number, tcgplayerId: number, printing: string): Promise<boolean> {
  const rows = await query<{ found: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM offers WHERE seller_id = $1 AND tcgplayer_id = $2 AND printing = $3 AND status = 'accepted'
     ) AS found`,
    [sellerId, tcgplayerId, printing],
  );
  return rows[0]?.found ?? false;
}

/*
 * Saves a buyer's first offer on a card.
 *
 * @throws The database's unique violation (code 23505) if the buyer already has a pending offer on this card
 * @returns {Promise<number>} The new offer's id
 */
export async function db_create_offer(offer: NewOffer): Promise<number> {
  const rows = await query<{ id: number }>(
    `INSERT INTO offers (seller_id, buyer_id, tcgplayer_id, printing, card_name, card_image, asking_price, amount, note, made_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'buyer')
     RETURNING id`,
    [offer.sellerId, offer.buyerId, offer.tcgplayerId, offer.printing, offer.card.cardName, offer.card.cardImage,
      offer.card.price, offer.amount, offer.note],
  );
  return rows[0]!.id;
}

// One offer, or null if there's no such id
export async function db_get_offer(id: number): Promise<OfferRow | null> {
  const rows = await query<OfferRow>(`${SELECT_OFFERS} WHERE o.id = $1`, [id]);
  return rows[0] ?? null;
}

// Every offer the user is part of on one side, oldest first. The service groups them into negotiations
export async function db_list_offers(userId: number, side: OfferSide): Promise<OfferRow[]> {
  // side picks one of two fixed column names, never text from the request
  const column = side === 'seller' ? 'o.seller_id' : 'o.buyer_id';
  return await query<OfferRow>(`${SELECT_OFFERS} WHERE ${column} = $1 ORDER BY o.created_at, o.id`, [userId]);
}

// Declines or withdraws a pending offer. Null if it wasn't pending anymore
export async function db_close_offer(id: number, status: 'declined' | 'withdrawn'): Promise<number | null> {
  const rows = await query<{ id: number }>(
    `UPDATE offers SET status = $2, responded_at = now() WHERE id = $1 AND status = 'pending' RETURNING id`,
    [id, status],
  );
  return rows[0]?.id ?? null;
}

/*
 * Accepts a pending offer and declines every other pending offer on the same card, in one statement.
 * Null if the offer wasn't pending anymore, or the seller already accepted a different offer on this card.
 */
export async function db_accept_offer(id: number): Promise<number | null> {
  const rows = await query<{ id: number }>(
    `WITH accepted AS (
       UPDATE offers o SET status = 'accepted', responded_at = now()
       WHERE o.id = $1 AND o.status = 'pending'
         AND NOT EXISTS (
           SELECT 1 FROM offers x
           WHERE x.seller_id = o.seller_id AND x.tcgplayer_id = o.tcgplayer_id AND x.printing = o.printing AND x.status = 'accepted'
         )
       RETURNING o.id, o.seller_id, o.tcgplayer_id, o.printing
     ), others AS (
       UPDATE offers o SET status = 'declined', responded_at = now()
       FROM accepted a
       WHERE o.seller_id = a.seller_id AND o.tcgplayer_id = a.tcgplayer_id AND o.printing = a.printing
         AND o.status = 'pending' AND o.id <> a.id
       RETURNING o.id
     )
     SELECT id FROM accepted`,
    [id],
  );
  return rows[0]?.id ?? null;
}

/*
 * Answers a pending offer with a new amount: marks it countered and adds the counter, pointing back at it, in one statement.
 * Null if the offer wasn't pending anymore.
 *
 * @param {OfferSide} madeBy Who is countering, which is the other side from whoever made offer id
 * @returns {Promise<number | null>} The counter's id
 */
export async function db_counter_offer(id: number, amount: number, note: string | null, madeBy: OfferSide): Promise<number | null> {
  const rows = await query<{ id: number }>(
    `WITH old AS (
       UPDATE offers SET status = 'countered', responded_at = now()
       WHERE id = $1 AND status = 'pending'
       RETURNING *
     )
     INSERT INTO offers (seller_id, buyer_id, tcgplayer_id, printing, card_name, card_image, asking_price, amount, note, made_by, parent_id)
     SELECT seller_id, buyer_id, tcgplayer_id, printing, card_name, card_image, asking_price, $2, $3, $4, id FROM old
     RETURNING id`,
    [id, amount, note, madeBy],
  );
  return rows[0]?.id ?? null;
}
