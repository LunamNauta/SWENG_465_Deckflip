// SQL for payment_accounts (a seller's Stripe account) and payments (one buyer's payment for one accepted offer).
// See db/init/06_payments.sql for the columns. Every status change checks the old status in the same statement, so a
// webhook arriving twice, or at the same time as the buyer coming back to the page, can't do anything twice
import { query } from '../../core/db.ts';

export type PaymentStatus = 'pending' | 'paid' | 'expired' | 'failed';

export interface PaymentAccount {
  stripeAccountId: string;
  ready: boolean;
}

export interface PaymentRow {
  id: number;
  offerId: number;
  sellerId: number;
  buyerId: number;
  amountCents: number;
  feeCents: number;
  status: PaymentStatus;
  stripeSessionId: string | null;
  createdAt: Date;
  paidAt: Date | null;
}

const SELECT_PAYMENTS = `
  SELECT id, offer_id AS "offerId", seller_id AS "sellerId", buyer_id AS "buyerId", amount_cents AS "amountCents",
         fee_cents AS "feeCents", status, stripe_session_id AS "stripeSessionId", created_at AS "createdAt", paid_at AS "paidAt"
  FROM payments`;

//-----------------
// Seller accounts
//-----------------

export async function db_get_account(userId: number): Promise<PaymentAccount | null> {
  const rows = await query<PaymentAccount>(
    'SELECT stripe_account_id AS "stripeAccountId", ready FROM payment_accounts WHERE user_id = $1',
    [userId],
  );
  return rows[0] ?? null;
}

/*
 * Remembers the seller's Stripe account. If they already have one (two clicks at once), keeps the first and returns it
 */
export async function db_save_account(userId: number, stripeAccountId: string): Promise<PaymentAccount> {
  await query(
    'INSERT INTO payment_accounts (user_id, stripe_account_id) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING',
    [userId, stripeAccountId],
  );
  return (await db_get_account(userId))!;
}

export async function db_set_account_ready(userId: number, ready: boolean): Promise<void> {
  await query('UPDATE payment_accounts SET ready = $2, updated_at = now() WHERE user_id = $1 AND ready <> $2', [userId, ready]);
}

// Which of these users can be paid right now, as far as we last heard from Stripe
export async function db_ready_sellers(userIds: number[]): Promise<Set<number>> {
  if (userIds.length === 0) return new Set();
  const rows = await query<{ userId: number }>(
    'SELECT user_id AS "userId" FROM payment_accounts WHERE user_id = ANY($1::int[]) AND ready',
    [userIds],
  );
  return new Set(rows.map((row) => row.userId));
}

// A user's name and email for Stripe
export async function db_get_contact(userId: number): Promise<{ username: string; email: string } | null> {
  const rows = await query<{ username: string; email: string }>('SELECT username, email FROM users WHERE id = $1', [userId]);
  return rows[0] ?? null;
}

//-----------------
// Payments
//-----------------

// The payment that settled each offer (paid), or is waiting on the buyer (pending). Offers with neither are left out.
// An offer has at most one of each (unique indexes), so this is one row per offer
export async function db_payments_for_offers(offerIds: number[]): Promise<PaymentRow[]> {
  if (offerIds.length === 0) return [];
  return await query<PaymentRow>(`${SELECT_PAYMENTS} WHERE offer_id = ANY($1::int[]) AND status IN ('paid', 'pending')`, [offerIds]);
}

export async function db_get_pending_payment(offerId: number): Promise<PaymentRow | null> {
  const rows = await query<PaymentRow>(`${SELECT_PAYMENTS} WHERE offer_id = $1 AND status = 'pending'`, [offerId]);
  return rows[0] ?? null;
}

export async function db_has_paid_payment(offerId: number): Promise<boolean> {
  const rows = await query<{ found: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM payments WHERE offer_id = $1 AND status = 'paid') AS found`,
    [offerId],
  );
  return rows[0]?.found ?? false;
}

export async function db_get_payment_by_session(sessionId: string): Promise<PaymentRow | null> {
  const rows = await query<PaymentRow>(`${SELECT_PAYMENTS} WHERE stripe_session_id = $1`, [sessionId]);
  return rows[0] ?? null;
}

/*
 * Starts a payment that is waiting on the buyer.
 *
 * @throws The database's unique violation (code 23505) if this offer already has one waiting
 * @returns {Promise<number>} The new payment's id
 */
export async function db_create_payment(offerId: number, sellerId: number, buyerId: number, amountCents: number, feeCents: number): Promise<number> {
  const rows = await query<{ id: number }>(
    `INSERT INTO payments (offer_id, seller_id, buyer_id, amount_cents, fee_cents) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [offerId, sellerId, buyerId, amountCents, feeCents],
  );
  return rows[0]!.id;
}

export async function db_set_payment_session(paymentId: number, sessionId: string): Promise<void> {
  await query('UPDATE payments SET stripe_session_id = $2 WHERE id = $1', [paymentId, sessionId]);
}

// Gives up on a payment waiting on the buyer, so the offer can start a new one. Null if it wasn't waiting anymore
export async function db_end_payment(paymentId: number, status: 'expired' | 'failed'): Promise<boolean> {
  const rows = await query<{ id: number }>(
    `UPDATE payments SET status = $2 WHERE id = $1 AND status = 'pending' RETURNING id`,
    [paymentId, status],
  );
  return rows.length > 0;
}

// Same, found by Stripe's session id. Used by the webhook
export async function db_end_payment_by_session(sessionId: string, status: 'expired' | 'failed'): Promise<boolean> {
  const rows = await query<{ id: number }>(
    `UPDATE payments SET status = $2 WHERE stripe_session_id = $1 AND status = 'pending' RETURNING id`,
    [sessionId, status],
  );
  return rows.length > 0;
}

/*
 * Marks the payment for a Checkout session as paid. A payment that was marked expired or failed can still turn out
 * paid (a bank transfer that took days), so those count too. Nothing happens if it's already paid.
 *
 * @throws The database's unique violation (code 23505) if a different payment for the same offer is already paid
 * @returns {Promise<PaymentRow | null>} The payment that just became paid, or null if there was nothing to change
 */
export async function db_mark_paid(sessionId: string, paymentIntentId: string | null): Promise<PaymentRow | null> {
  const rows = await query<PaymentRow>(
    `UPDATE payments SET status = 'paid', paid_at = now(), stripe_payment_intent_id = $2
     WHERE stripe_session_id = $1 AND status <> 'paid'
     RETURNING id, offer_id AS "offerId", seller_id AS "sellerId", buyer_id AS "buyerId", amount_cents AS "amountCents",
               fee_cents AS "feeCents", status, stripe_session_id AS "stripeSessionId", created_at AS "createdAt", paid_at AS "paidAt"`,
    [sessionId, paymentIntentId],
  );
  return rows[0] ?? null;
}
