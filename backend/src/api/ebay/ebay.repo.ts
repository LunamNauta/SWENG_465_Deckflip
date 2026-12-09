// SQL for the eBay tables (db/init/04_ebay.sql). Columns are snake_case; ebay.controller.ts converts for the frontend.
// Tokens come in and go out encrypted already: this file never sees a plain token (see ebay.service.ts, core/crypto.ts)

import { query } from '../../core/db.ts';
import type { EbayEnvironment } from '../../integrations/ebay/constants.ts';
import type { ListingDraft } from '../../integrations/ebay/listing.ts';

//-----------------
// The connection
//-----------------

// One row of ebay_accounts
export interface EbayAccount {
  user_id: number;
  environment: EbayEnvironment;
  ebay_user_id: string | null;
  ebay_username: string | null;
  refresh_token_enc: string;
  refresh_token_expires_at: Date;
  access_token_enc: string | null;
  access_token_expires_at: Date | null;
  scopes: string;
  fulfillment_policy_id: string | null;
  payment_policy_id: string | null;
  return_policy_id: string | null;
  merchant_location_key: string | null;
  ship_country: string | null;
  ship_postal_code: string | null;
  ship_city: string | null;
  ship_state: string | null;
  connected_at: Date;
  updated_at: Date;
}

export async function db_get_account(userId: number): Promise<EbayAccount | null> {
  const rows = await query<EbayAccount>('SELECT * FROM ebay_accounts WHERE user_id = $1', [userId]);
  return rows[0] ?? null;
}

export interface NewAccount {
  userId: number;
  environment: EbayEnvironment;
  ebayUserId: string | null;
  ebayUsername: string | null;
  refreshTokenEnc: string;
  refreshTokenExpiresAt: Date;
  accessTokenEnc: string;
  accessTokenExpiresAt: Date;
  scopes: string;
}

// Saves a connection after the seller signs in with eBay. Connecting again keeps the policies and address they chose,
// unless it's a different eBay account or the other environment, where those ids mean nothing
export async function db_save_account(account: NewAccount): Promise<void> {
  const keep = `ebay_accounts.environment = EXCLUDED.environment AND ebay_accounts.ebay_user_id IS NOT DISTINCT FROM EXCLUDED.ebay_user_id`;
  await query(
    `INSERT INTO ebay_accounts
       (user_id, environment, ebay_user_id, ebay_username, refresh_token_enc, refresh_token_expires_at,
        access_token_enc, access_token_expires_at, scopes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (user_id) DO UPDATE SET
       fulfillment_policy_id = CASE WHEN ${keep} THEN ebay_accounts.fulfillment_policy_id END,
       payment_policy_id     = CASE WHEN ${keep} THEN ebay_accounts.payment_policy_id END,
       return_policy_id      = CASE WHEN ${keep} THEN ebay_accounts.return_policy_id END,
       merchant_location_key = CASE WHEN ${keep} THEN ebay_accounts.merchant_location_key END,
       ship_country          = CASE WHEN ${keep} THEN ebay_accounts.ship_country END,
       ship_postal_code      = CASE WHEN ${keep} THEN ebay_accounts.ship_postal_code END,
       ship_city             = CASE WHEN ${keep} THEN ebay_accounts.ship_city END,
       ship_state            = CASE WHEN ${keep} THEN ebay_accounts.ship_state END,
       environment = EXCLUDED.environment,
       ebay_user_id = EXCLUDED.ebay_user_id,
       ebay_username = EXCLUDED.ebay_username,
       refresh_token_enc = EXCLUDED.refresh_token_enc,
       refresh_token_expires_at = EXCLUDED.refresh_token_expires_at,
       access_token_enc = EXCLUDED.access_token_enc,
       access_token_expires_at = EXCLUDED.access_token_expires_at,
       scopes = EXCLUDED.scopes,
       connected_at = now(),
       updated_at = now()`,
    [
      account.userId, account.environment, account.ebayUserId, account.ebayUsername, account.refreshTokenEnc,
      account.refreshTokenExpiresAt, account.accessTokenEnc, account.accessTokenExpiresAt, account.scopes,
    ],
  );
}

export async function db_save_access_token(userId: number, accessTokenEnc: string, expiresAt: Date): Promise<void> {
  await query(
    'UPDATE ebay_accounts SET access_token_enc = $2, access_token_expires_at = $3, updated_at = now() WHERE user_id = $1',
    [userId, accessTokenEnc, expiresAt],
  );
}

// Disconnect: forget the tokens, the policies and the address. Listing records stay
export async function db_delete_account(userId: number): Promise<void> {
  await query('DELETE FROM ebay_accounts WHERE user_id = $1', [userId]);
}

// The user an eBay account belongs to, for account deletion notices. eBay names the account by id and username
export async function db_find_user_by_ebay_account(ebayUserId: string | null, ebayUsername: string | null): Promise<number | null> {
  const rows = await query<{ user_id: number }>(
    'SELECT user_id FROM ebay_accounts WHERE ($1::text IS NOT NULL AND ebay_user_id = $1) OR ($2::text IS NOT NULL AND ebay_username = $2) LIMIT 1',
    [ebayUserId, ebayUsername],
  );
  return rows[0]?.user_id ?? null;
}

// What the seller chose on the Integrations screen. Only the fields that are given change
export interface SettingsChange {
  fulfillmentPolicyId?: string;
  paymentPolicyId?: string;
  returnPolicyId?: string;
  location?: { key: string; country: string; postalCode: string; city: string | null; stateOrProvince: string | null };
}

export async function db_save_settings(userId: number, change: SettingsChange): Promise<void> {
  // COALESCE keeps the saved value when the new one is null, so a call that only sets the policies leaves the address alone.
  // A new address replaces the city and state too, even with none, so an old city isn't left next to a new postal code
  await query(
    `UPDATE ebay_accounts SET
       fulfillment_policy_id = COALESCE($2, fulfillment_policy_id),
       payment_policy_id     = COALESCE($3, payment_policy_id),
       return_policy_id      = COALESCE($4, return_policy_id),
       merchant_location_key = COALESCE($5, merchant_location_key),
       ship_country          = COALESCE($6, ship_country),
       ship_postal_code      = COALESCE($7, ship_postal_code),
       ship_city             = CASE WHEN $7::text IS NOT NULL THEN $8 ELSE ship_city END,
       ship_state            = CASE WHEN $7::text IS NOT NULL THEN $9 ELSE ship_state END,
       updated_at = now()
     WHERE user_id = $1`,
    [
      userId, change.fulfillmentPolicyId ?? null, change.paymentPolicyId ?? null, change.returnPolicyId ?? null,
      change.location?.key ?? null, change.location?.country ?? null, change.location?.postalCode ?? null,
      change.location?.city ?? null, change.location?.stateOrProvince ?? null,
    ],
  );
}

//----------------
// Sign-in states
//----------------

// How long a seller has to finish signing in with eBay
const STATE_MINUTES = 10;

export async function db_create_state(state: string, userId: number): Promise<void> {
  // Old ones are never used again, so clear them out whenever a new one is made
  await query(`DELETE FROM ebay_oauth_states WHERE created_at < now() - make_interval(mins => $1)`, [STATE_MINUTES]);
  await query('INSERT INTO ebay_oauth_states (state, user_id) VALUES ($1, $2)', [state, userId]);
}

// Looks the state up and deletes it in one step, so a state can only ever be used once. null if unknown, used, or too old
export async function db_consume_state(state: string): Promise<number | null> {
  const rows = await query<{ user_id: number }>(
    `DELETE FROM ebay_oauth_states WHERE state = $1 AND created_at > now() - make_interval(mins => $2) RETURNING user_id`,
    [state, STATE_MINUTES],
  );
  return rows[0]?.user_id ?? null;
}

//----------
// Drafts
//----------

interface DraftRow {
  id: number;
  game: 'Pokemon' | 'Magic';
  card_name: string;
  set_name: string;
  card_number: string | null;
  printing: string;
  tcgplayer_id: number | null;
  image_url: string | null;
  condition: string;
  language: string;
  grading_authority: 'PSA' | 'BGS' | 'CGC' | null;
  grade: string | null;
  cert_number: string | null;
}

export interface ListableDraft extends ListingDraft {
  tcgplayerId: number;
}

/*
 * The draft to list for a card: the user's newest draft of that card and printing that isn't live on eBay yet.
 * Publisher knows a card by its TCGplayer id and printing, not by a draft id, and a user can have two copies of one card.
 * The drafts table, not the inventory, because only it keeps the condition and the grading details eBay needs.
 * A card that is only in the inventory has no draft yet; ebay.service.ts makes one from the inventory card (inventory-draft.ts).
 *
 * @returns {Promise<ListableDraft | null>} null if there's no such draft, or every copy is already live
 */
export async function db_find_listable_draft(userId: number, tcgplayerId: number, printing: string): Promise<ListableDraft | null> {
  const rows = await query<DraftRow>(
    `SELECT d.id, d.game, d.card_name, d.set_name, d.card_number, d.printing, d.tcgplayer_id, d.image_url,
            d.condition, d.language, d.grading_authority, d.grade, d.cert_number
     FROM drafts d
     WHERE d.user_id = $1 AND d.tcgplayer_id = $2 AND d.printing = $3
       AND NOT EXISTS (SELECT 1 FROM ebay_listings l WHERE l.user_id = d.user_id AND l.draft_id = d.id AND l.status = 'published')
     ORDER BY d.id DESC
     LIMIT 1`,
    [userId, tcgplayerId, printing],
  );
  const row = rows[0];
  if (!row || row.tcgplayer_id === null) return null;
  return {
    id: row.id,
    tcgplayerId: row.tcgplayer_id,
    game: row.game,
    cardName: row.card_name,
    setName: row.set_name,
    cardNumber: row.card_number,
    printing: row.printing,
    imageUrl: row.image_url,
    condition: row.condition,
    language: row.language,
    gradingAuthority: row.grading_authority,
    grade: row.grade,
    certNumber: row.cert_number,
  };
}

// Whether the user has any draft row for this card and printing, listed on eBay or not.
// Used to tell "already live on eBay" apart from "never had a draft" when db_find_listable_draft finds nothing
export async function db_has_draft_for_card(userId: number, tcgplayerId: number, printing: string): Promise<boolean> {
  const rows = await query<{ id: number }>(
    'SELECT id FROM drafts WHERE user_id = $1 AND tcgplayer_id = $2 AND printing = $3 LIMIT 1',
    [userId, tcgplayerId, printing],
  );
  return rows.length > 0;
}

//-----------
// Listings
//-----------

// One row of ebay_listings
export interface EbayListing {
  id: number;
  user_id: number;
  draft_id: number | null;
  tcgplayer_id: number;
  printing: string;
  card_name: string;
  sku: string;
  offer_id: string | null;
  listing_id: string | null;
  status: 'pending' | 'published' | 'ended';
  title: string;
  price: number;
  environment: EbayEnvironment;
  last_error: string | null;
  created_at: Date;
  updated_at: Date;
  published_at: Date | null;
  ended_at: Date | null;
}

export interface NewListing {
  userId: number;
  draftId: number;
  tcgplayerId: number;
  printing: string;
  cardName: string;
  sku: string;
  title: string;
  price: number;
  environment: EbayEnvironment;
}

// Starts (or restarts) the record for a draft, before anything is sent to eBay, so a failure leaves a trace.
// Publishing the same draft again reuses the row, and keeps the offer id it already got
export async function db_start_listing(listing: NewListing): Promise<EbayListing> {
  const rows = await query<EbayListing>(
    `INSERT INTO ebay_listings (user_id, draft_id, tcgplayer_id, printing, card_name, sku, title, price, environment, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending')
     ON CONFLICT (user_id, sku) DO UPDATE SET
       title = EXCLUDED.title, price = EXCLUDED.price, environment = EXCLUDED.environment,
       status = 'pending', last_error = NULL, ended_at = NULL, updated_at = now()
     RETURNING *`,
    [listing.userId, listing.draftId, listing.tcgplayerId, listing.printing, listing.cardName, listing.sku, listing.title, listing.price, listing.environment],
  );
  return rows[0]!;
}

export async function db_set_listing_offer(id: number, offerId: string): Promise<void> {
  await query('UPDATE ebay_listings SET offer_id = $2, updated_at = now() WHERE id = $1', [id, offerId]);
}

export async function db_mark_listing_published(id: number, offerId: string, listingId: string): Promise<EbayListing> {
  const rows = await query<EbayListing>(
    `UPDATE ebay_listings SET status = 'published', offer_id = $2, listing_id = $3, last_error = NULL,
       published_at = now(), ended_at = NULL, updated_at = now()
     WHERE id = $1 RETURNING *`,
    [id, offerId, listingId],
  );
  return rows[0]!;
}

export async function db_mark_listing_failed(id: number, message: string): Promise<void> {
  await query('UPDATE ebay_listings SET last_error = $2, updated_at = now() WHERE id = $1', [id, message.slice(0, 1000)]);
}

export async function db_mark_listing_ended(id: number, note: string | null = null): Promise<EbayListing> {
  const rows = await query<EbayListing>(
    `UPDATE ebay_listings SET status = 'ended', ended_at = now(), updated_at = now(), last_error = $2 WHERE id = $1 RETURNING *`,
    [id, note],
  );
  return rows[0]!;
}

// The user's listings, newest first
// How long a listing that has ended, or that never finished publishing, stays on the Integrations page.
// Only the list is trimmed. The records are kept, since publishing the same draft again reuses its record
export const ENDED_LISTING_VISIBLE_HOURS = 24;
export const UNFINISHED_LISTING_VISIBLE_DAYS = 7;

export async function db_get_listings(userId: number): Promise<EbayListing[]> {
  return await query<EbayListing>(
    `SELECT * FROM ebay_listings
     WHERE user_id = $1
       AND (status = 'published'
         OR (status = 'ended' AND COALESCE(ended_at, updated_at) > now() - make_interval(hours => $2::int))
         OR (status = 'pending' AND updated_at > now() - make_interval(days => $3::int)))
     ORDER BY id DESC LIMIT 200`,
    [userId, ENDED_LISTING_VISIBLE_HOURS, UNFINISHED_LISTING_VISIBLE_DAYS],
  );
}

// One listing, only if it's this user's. Someone else's is the same as one that doesn't exist
export async function db_get_listing(userId: number, id: number): Promise<EbayListing | null> {
  const rows = await query<EbayListing>('SELECT * FROM ebay_listings WHERE user_id = $1 AND id = $2', [userId, id]);
  return rows[0] ?? null;
}

export async function db_get_published_for_draft(userId: number, draftId: number): Promise<EbayListing[]> {
  return await query<EbayListing>(
    `SELECT * FROM ebay_listings WHERE user_id = $1 AND draft_id = $2 AND status = 'published'`,
    [userId, draftId],
  );
}

export async function db_count_published(userId: number): Promise<number> {
  const rows = await query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM ebay_listings WHERE user_id = $1 AND status = 'published'`,
    [userId],
  );
  return rows[0]?.count ?? 0;
}

// When an eBay account is closed, its listings are gone with it
export async function db_end_all_listings(userId: number, note: string): Promise<void> {
  await query(
    `UPDATE ebay_listings SET status = 'ended', ended_at = now(), updated_at = now(), last_error = $2
     WHERE user_id = $1 AND status <> 'ended'`,
    [userId, note],
  );
}
