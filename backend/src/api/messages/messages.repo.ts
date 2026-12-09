// SQL for order_messages: the short chat between a buyer and a seller about one sale (payment details, shipping address).
// A chat belongs to a negotiation, and a negotiation is named by its first offer (see offers.service.ts), so every
// message points at that first offer. See db/init/06_payments.sql for the columns
import { query } from '../../core/db.ts';

export type MessageKind = 'text' | 'address';

export interface MessageRow {
  id: number;
  senderId: number;
  sender: string; // Username
  senderDisplayName: string | null;
  kind: MessageKind;
  body: string;
  createdAt: Date;
}

// A negotiation as far as messages care: its first offer and the two people in it
export interface Thread {
  rootId: number;
  sellerId: number;
  buyerId: number;
}

/*
 * The negotiation any of its offers belongs to, found by following each counter back to the offer it answered.
 * Null if there is no such offer
 */
export async function db_find_thread(offerId: number): Promise<Thread | null> {
  const rows = await query<Thread>(
    `WITH RECURSIVE up AS (
       SELECT id, parent_id, seller_id, buyer_id FROM offers WHERE id = $1
       UNION ALL
       SELECT o.id, o.parent_id, o.seller_id, o.buyer_id FROM offers o JOIN up ON o.id = up.parent_id
     )
     SELECT id AS "rootId", seller_id AS "sellerId", buyer_id AS "buyerId" FROM up WHERE parent_id IS NULL`,
    [offerId],
  );
  return rows[0] ?? null;
}

// A chat's messages, oldest first
export async function db_list_messages(rootId: number): Promise<MessageRow[]> {
  return await query<MessageRow>(
    `SELECT m.id, m.sender_id AS "senderId", u.username AS sender, u.display_name AS "senderDisplayName", m.kind, m.body, m.created_at AS "createdAt"
     FROM order_messages m JOIN users u ON u.id = m.sender_id
     WHERE m.offer_id = $1
     ORDER BY m.id`,
    [rootId],
  );
}

// Marks everything the other person sent in this chat as read by this user
export async function db_mark_read(rootId: number, userId: number): Promise<void> {
  await query(
    'UPDATE order_messages SET read_at = now() WHERE offer_id = $1 AND sender_id <> $2 AND read_at IS NULL',
    [rootId, userId],
  );
}

export async function db_add_message(rootId: number, senderId: number, kind: MessageKind, body: string): Promise<number> {
  const rows = await query<{ id: number }>(
    'INSERT INTO order_messages (offer_id, sender_id, kind, body) VALUES ($1, $2, $3, $4) RETURNING id',
    [rootId, senderId, kind, body],
  );
  return rows[0]!.id;
}

// How many messages the user sent in the last few seconds, across every chat. Used to slow down a flood
export async function db_count_recent(userId: number, seconds: number): Promise<number> {
  const rows = await query<{ count: number }>(
    `SELECT count(*)::int AS count FROM order_messages
     WHERE sender_id = $1 AND created_at > now() - make_interval(secs => $2)`,
    [userId, seconds],
  );
  return rows[0]?.count ?? 0;
}

// Unread messages per chat, for the chats in rootIds. Chats with none unread are left out
export async function db_unread_by_thread(userId: number, rootIds: number[]): Promise<Map<number, number>> {
  if (rootIds.length === 0) return new Map();
  const rows = await query<{ rootId: number; count: number }>(
    `SELECT offer_id AS "rootId", count(*)::int AS count FROM order_messages
     WHERE offer_id = ANY($2::int[]) AND sender_id <> $1 AND read_at IS NULL
     GROUP BY offer_id`,
    [userId, rootIds],
  );
  return new Map(rows.map((row) => [row.rootId, row.count]));
}
