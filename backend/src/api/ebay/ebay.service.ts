// The logic behind the eBay endpoints: signing a seller in, keeping their tokens fresh, and publishing a card.
// Kept out of the controller so the controller only reads the request and sends the response.
// Data flow for a publish:
//   ebay.controller.ts -> publish_card() -> drafts table (the card) -> integrations/ebay/listing.ts (what to send)
//   -> eBay: inventory item, offer, publish -> ebay_listings table (the record)
//
// Every function here throws EbayServiceError for things the seller can act on (not connected, missing policy, eBay said
// no). Anything else that's thrown is a bug or a database failure, and the controller answers 500 for it.

import { randomBytes } from 'node:crypto';
import { config } from '../../core/config.ts';
import { decrypt_text, encrypt_text } from '../../core/crypto.ts';
import { logger } from '../../core/logger.ts';
import { EbayApiError } from '../../integrations/ebay/client.ts';
import { EBAY_SCOPES, listing_url, new_location_key } from '../../integrations/ebay/constants.ts';
import type { EbayEnvironment } from '../../integrations/ebay/constants.ts';
import { build_consent_url, exchange_code, get_identity, refresh_access_token } from '../../integrations/ebay/oauth.ts';
import { is_opted_in_to_policies, list_policies, opt_in_to_policies } from '../../integrations/ebay/account-api.ts';
import type { SellerPolicies } from '../../integrations/ebay/account-api.ts';
import {
  create_location, create_offer, delete_offer, get_offer, get_offers_for_sku, publish_offer, put_inventory_item,
  update_offer, withdraw_offer,
} from '../../integrations/ebay/inventory-api.ts';
import {
  build_listing, inventory_item_payload, offer_payload, price_problem,
} from '../../integrations/ebay/listing.ts';
import type { BuiltListing, ListingOptions } from '../../integrations/ebay/listing.ts';
import {
  db_consume_state, db_count_published, db_create_state, db_delete_account, db_end_all_listings,
  db_find_listable_draft, db_find_user_by_ebay_account, db_has_draft_for_card, db_get_account, db_get_listing, db_get_listings,
  db_get_published_for_draft, db_mark_listing_ended, db_mark_listing_failed, db_mark_listing_published,
  db_save_access_token, db_save_account, db_save_settings, db_set_listing_offer, db_start_listing,
} from './ebay.repo.ts';
import type { EbayAccount, EbayListing, ListableDraft } from './ebay.repo.ts';
import type { DeletedAccount } from '../../integrations/ebay/notifications.ts';
import { db_create_draft } from '../drafts/drafts.repo.ts';
import { db_get_inventory_by_user_id } from '../inventories/inventories.repo.ts';
import { draft_from_inventory } from './inventory-draft.ts';

const log = logger('ebay');

//--------
// Errors
//--------

// Something the seller can act on. status is the HTTP status the controller answers with; code lets a client tell them apart
export class EbayServiceError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'EbayServiceError';
    this.status = status;
    this.code = code;
  }
}

// An error from eBay as something to show the seller. Anything that isn't from eBay is passed on untouched
function from_ebay(err: unknown): unknown {
  if (!(err instanceof EbayApiError)) return err;
  // eBay down, slow, or asking us to slow down: nothing wrong with the card, so say to try again
  if (err.status === 0 || err.status === 429 || err.status >= 500) {
    return new EbayServiceError(502, 'ebay_unavailable', `${err.message} Try again in a minute.`);
  }
  // Our token was refused even after a refresh, or the seller took back a permission
  if (err.status === 401 || err.status === 403) {
    return new EbayServiceError(409, 'ebay_not_authorized', `${err.message} Try connecting eBay again.`);
  }
  // eBay looked at the request and said no, e.g. a bad item specific or a policy that doesn't exist
  // 25012: it didn't accept the ship-from address. Its own text doesn't say what to change, so say where
  const hint = err.has_error_id(25012) ? ' Check the city, state and postal code you ship from on the Integrations screen, and save them again.' : '';
  return new EbayServiceError(422, 'ebay_rejected', err.message + hint);
}

function require_configured(): void {
  if (!config.ebayConfigured) {
    throw new EbayServiceError(503, 'ebay_not_configured', 'eBay is not set up on this server. Set EBAY_CLIENT_ID, EBAY_CLIENT_SECRET and EBAY_RU_NAME in backend/.env.');
  }
}

const NOT_CONNECTED = 'Connect your eBay account first.';

//-----------------
// Tokens
//-----------------

// Refresh a little early, so a token never runs out in the middle of a request
const EXPIRY_MARGIN_MS = 60_000;

// The seller's connection, or an error saying to connect. A connection made in the other environment counts as none:
// a sandbox token is useless in production, and the reverse
async function require_account(userId: number): Promise<EbayAccount> {
  const account = await db_get_account(userId);
  if (!account) throw new EbayServiceError(409, 'ebay_not_connected', NOT_CONNECTED);
  if (account.environment !== config.ebayEnvironment) {
    throw new EbayServiceError(409, 'ebay_not_connected', `Your eBay account was connected in ${account.environment}, but this server uses ${config.ebayEnvironment}. Connect again.`);
  }
  return account;
}

// A working access token. Uses the saved one while it's good, otherwise trades the refresh token for a new one
async function access_token_for(account: EbayAccount, forceRefresh: boolean): Promise<string> {
  const key = config.ebayTokenKey;

  if (!forceRefresh && account.access_token_enc && account.access_token_expires_at
    && account.access_token_expires_at.getTime() - Date.now() > EXPIRY_MARGIN_MS) {
    try {
      return decrypt_text(account.access_token_enc, key);
    }
    catch {
      // The key changed, or the value is damaged. A refresh makes a new one
    }
  }

  let refreshToken: string;
  try {
    refreshToken = decrypt_text(account.refresh_token_enc, key);
  }
  catch {
    await db_delete_account(account.user_id);
    throw new EbayServiceError(409, 'ebay_not_connected', 'Your saved eBay connection can no longer be read (the encryption key changed). Connect eBay again.');
  }

  try {
    const grant = await refresh_access_token({
      env: account.environment,
      keys: { clientId: config.ebayClientId, clientSecret: config.ebayClientSecret },
      refreshToken,
    });
    await db_save_access_token(account.user_id, encrypt_text(grant.accessToken, key), grant.accessExpiresAt);
    return grant.accessToken;
  }
  catch (err) {
    // The seller took back our access on eBay, or the refresh token expired. Nothing to retry: they have to sign in again
    if (err instanceof EbayApiError && err.oauthError === 'invalid_grant') {
      await db_delete_account(account.user_id);
      throw new EbayServiceError(409, 'ebay_not_connected', 'eBay no longer accepts your connection (it expired or was removed). Connect eBay again.');
    }
    throw err;
  }
}

interface Auth {
  env: EbayEnvironment;
  token: string;
}

/*
 * Runs eBay calls as the seller. If eBay refuses the token, gets a new one and runs them once more.
 * eBay can end a token early, e.g. when the seller changes their password, so the saved expiry isn't always right.
 */
async function with_seller<T>(userId: number, run: (auth: Auth, account: EbayAccount) => Promise<T>): Promise<T> {
  require_configured();
  const account = await require_account(userId);
  let token = await access_token_for(account, false);
  try {
    return await run({ env: account.environment, token }, account);
  }
  catch (err) {
    if (!(err instanceof EbayApiError) || err.status !== 401) throw err;
    token = await access_token_for(account, true);
    return await run({ env: account.environment, token }, account);
  }
}

//-----------------
// Connecting
//-----------------

/*
 * The eBay page to send the seller to. Saves a random state first, which eBay hands back on the redirect, so
 * finish_connect() knows which user is coming back.
 *
 * @returns {Promise<string>} The URL for the seller's browser
 */
export async function start_connect(userId: number): Promise<string> {
  require_configured();
  const state = randomBytes(24).toString('base64url');
  await db_create_state(state, userId);
  return build_consent_url({ env: config.ebayEnvironment, clientId: config.ebayClientId, ruName: config.ebayRuName, state });
}

/*
 * Finishes signing in, after eBay sent the seller's browser back with a code. Saves the tokens (encrypted) and who they are.
 *
 * @param {string} code The one-time code from eBay
 * @param {string} state The state we made in start_connect()
 * @throws {EbayServiceError} If the state is unknown, used or expired, or eBay refuses the code
 */
export async function finish_connect(code: string, state: string): Promise<void> {
  require_configured();
  const userId = await db_consume_state(state);
  if (userId === null) {
    throw new EbayServiceError(400, 'ebay_bad_state', 'That eBay sign-in link expired or was already used. Start again.');
  }

  try {
    const env = config.ebayEnvironment;
    const grant = await exchange_code({
      env,
      keys: { clientId: config.ebayClientId, clientSecret: config.ebayClientSecret },
      ruName: config.ebayRuName,
      code,
    });

    // The username is nice to show, but a failed lookup shouldn't undo a successful sign-in
    let identity: { userId: string | null; username: string | null } = { userId: null, username: null };
    try {
      identity = await get_identity(env, grant.accessToken);
    }
    catch (err) {
      log.warn("Couldn't read the seller's eBay username", err);
    }

    const key = config.ebayTokenKey;
    await db_save_account({
      userId,
      environment: env,
      ebayUserId: identity.userId,
      ebayUsername: identity.username,
      refreshTokenEnc: encrypt_text(grant.refreshToken, key),
      refreshTokenExpiresAt: grant.refreshExpiresAt,
      accessTokenEnc: encrypt_text(grant.accessToken, key),
      accessTokenExpiresAt: grant.accessExpiresAt,
      scopes: EBAY_SCOPES.join(' '),
    });
    log.info('Connected an eBay account', { userId, environment: env, ebayUsername: identity.username });
  }
  catch (err) {
    throw from_ebay(err);
  }
}

export async function disconnect(userId: number): Promise<void> {
  await db_delete_account(userId);
}

//-----------------
// Status
//-----------------

export interface EbayStatus {
  configured: boolean;            // The server has the keys from the eBay developer portal
  environment: EbayEnvironment;
  connected: boolean;
  username: string | null;
  connectedAt: Date | null;
  policies: { fulfillmentPolicyId: string | null; paymentPolicyId: string | null; returnPolicyId: string | null };
  location: { country: string; postalCode: string; city: string | null; stateOrProvince: string | null } | null;
  activeListings: number;         // Live on eBay right now
  ready: boolean;                 // Everything needed to publish is set
  missing: string[];              // What's left, in plain words, when not ready
}

/*
 * Where the seller is in setting up eBay, for the Integrations screen and for Publisher to decide whether to offer eBay.
 * Never calls eBay, so it's fast and costs nothing.
 *
 * @returns {Promise<EbayStatus>}
 */
export async function get_status(userId: number): Promise<EbayStatus> {
  const environment = config.ebayEnvironment;
  const account = await db_get_account(userId);
  // A connection from the other environment is no use here, so it shows as not connected
  const connected = account !== null && account.environment === environment;
  const activeListings = await db_count_published(userId);

  const status: EbayStatus = {
    configured: config.ebayConfigured,
    environment,
    connected,
    username: connected ? account.ebay_username : null,
    connectedAt: connected ? account.connected_at : null,
    policies: {
      fulfillmentPolicyId: connected ? account.fulfillment_policy_id : null,
      paymentPolicyId: connected ? account.payment_policy_id : null,
      returnPolicyId: connected ? account.return_policy_id : null,
    },
    location: connected && account.ship_postal_code && account.ship_country
      ? { country: account.ship_country, postalCode: account.ship_postal_code, city: account.ship_city, stateOrProvince: account.ship_state }
      : null,
    activeListings,
    ready: false,
    missing: [],
  };

  if (!status.configured) status.missing.push('eBay is not set up on this server.');
  else if (!connected) status.missing.push('Connect your eBay account.');
  else {
    if (!status.policies.fulfillmentPolicyId) status.missing.push('Choose a shipping policy.');
    if (!status.policies.paymentPolicyId) status.missing.push('Choose a payment policy.');
    if (!status.policies.returnPolicyId) status.missing.push('Choose a return policy.');
    // A location saved before city and state were asked for doesn't count: eBay refused to publish those (error 25012)
    if (!status.location || !status.location.city || !status.location.stateOrProvince) {
      status.missing.push('Enter the city, state and postal code you ship from.');
    }
  }
  status.ready = status.missing.length === 0;
  return status;
}

//-----------------
// Policies and address
//-----------------

export interface PoliciesResult extends SellerPolicies {
  optedIn: boolean; // False: the seller doesn't use business policies yet, and the lists are empty until they opt in
}

// The seller's business policies, for the pickers on the Integrations screen
export async function get_policies(userId: number): Promise<PoliciesResult> {
  try {
    return await with_seller(userId, async (auth) => {
      if (!await is_opted_in_to_policies(auth.env, auth.token)) {
        return { optedIn: false, fulfillment: [], payment: [], returns: [] };
      }
      return { optedIn: true, ...await list_policies(auth.env, auth.token, config.ebayMarketplaceId) };
    });
  }
  catch (err) {
    throw from_ebay(err);
  }
}

// Opts the seller in to business policies. They still have to create the policies themselves in Seller Hub
export async function opt_in_policies(userId: number): Promise<void> {
  try {
    await with_seller(userId, (auth) => opt_in_to_policies(auth.env, auth.token));
  }
  catch (err) {
    throw from_ebay(err);
  }
}

export interface SettingsInput {
  fulfillmentPolicyId?: string;
  paymentPolicyId?: string;
  returnPolicyId?: string;
  location?: { country: string; postalCode: string; city: string | null; stateOrProvince: string | null };
}

/*
 * Saves the seller's choices: which policies to list with, and where they ship from.
 * Policy ids are checked against the seller's real policies first, so a wrong id is caught here with a clear message
 * instead of as an eBay error on the first publish. The address is saved on eBay too, since every offer names one.
 */
export async function save_settings(userId: number, input: SettingsInput): Promise<void> {
  try {
    await with_seller(userId, async (auth, account) => {
      const wanted = [input.fulfillmentPolicyId, input.paymentPolicyId, input.returnPolicyId].some((id) => id !== undefined);
      if (wanted) {
        const policies = await list_policies(auth.env, auth.token, config.ebayMarketplaceId);
        const not_theirs = (id: string | undefined, list: { id: string }[], label: string): string | null =>
          id !== undefined && !list.some((policy) => policy.id === id) ? `That ${label} policy isn't on your eBay account.` : null;
        const problem = not_theirs(input.fulfillmentPolicyId, policies.fulfillment, 'shipping')
          ?? not_theirs(input.paymentPolicyId, policies.payment, 'payment')
          ?? not_theirs(input.returnPolicyId, policies.returns, 'return');
        if (problem) throw new EbayServiceError(400, 'ebay_unknown_policy', problem);
      }

      // eBay can't edit a saved address, so a new one is a new location under a new key. Offers made from now on point at it.
      // An address that hasn't changed is left alone, so pressing Save twice doesn't pile up locations on the seller's account
      const unchanged = input.location !== undefined && account.ship_postal_code === input.location.postalCode
        && account.ship_country === input.location.country && account.ship_city === input.location.city
        && account.ship_state === input.location.stateOrProvince && account.merchant_location_key !== null;
      const key = new_location_key(userId);
      if (input.location && !unchanged) await create_location(auth, key, input.location);

      await db_save_settings(userId, {
        ...(input.fulfillmentPolicyId !== undefined ? { fulfillmentPolicyId: input.fulfillmentPolicyId } : {}),
        ...(input.paymentPolicyId !== undefined ? { paymentPolicyId: input.paymentPolicyId } : {}),
        ...(input.returnPolicyId !== undefined ? { returnPolicyId: input.returnPolicyId } : {}),
        ...(input.location && !unchanged ? { location: { key, ...input.location } } : {}),
      });
    });
  }
  catch (err) {
    throw from_ebay(err);
  }
}

//-----------------
// Preview and publish
//-----------------

export interface ListingPreview {
  draftId: number;
  sku: string;
  title: string;
  conditionLabel: string;
  categoryId: string;
  imageUrls: string[];
  usesStockPhoto: boolean;
  problems: string[];
  warnings: string[];
}

const NO_DRAFT = 'No draft of this card is waiting to be listed. It may already be live on eBay.';
const NOT_IN_INVENTORY = "This card isn't a draft in your inventory, so there is nothing to list. It may already be published.";

/*
 * The draft to list for a card.
 *
 * Normally that's the card's draft row. But Search and Collector add cards to the inventory without one, and the Publisher
 * lists every card the inventory calls a draft, so the two disagree about what a draft is. When the card has no draft row
 * at all, make one from its inventory card, the way the Editor would have, rather than refusing a card the user can see.
 * A card that does have a draft row, all of them already live, stays refused: that one really is on eBay.
 *
 * @param create false for a preview, which only shows what would be listed and must not save anything. The draft it
 *               returns then has id 0, which isn't a real row.
 */
export async function listable_draft(userId: number, tcgplayerId: number, printing: string, create: boolean): Promise<ListableDraft> {
  const found = await db_find_listable_draft(userId, tcgplayerId, printing);
  if (found) return found;

  if (await db_has_draft_for_card(userId, tcgplayerId, printing)) throw new EbayServiceError(404, 'ebay_no_draft', NO_DRAFT);

  const made = draft_from_inventory(await db_get_inventory_by_user_id(userId), userId, tcgplayerId, printing);
  if (!made) throw new EbayServiceError(404, 'ebay_no_draft', NOT_IN_INVENTORY);

  const saved = create ? await db_create_draft(made) : { ...made, id: 0 };
  log.info(create ? 'Made a draft from an inventory card to list on eBay' : 'Previewing an inventory card with no draft', { userId, tcgplayerId, printing });
  return {
    id: saved.id,
    tcgplayerId,
    game: made.game,
    cardName: made.card_name,
    setName: made.set_name,
    cardNumber: made.card_number,
    printing: made.printing,
    imageUrl: made.image_url,
    condition: made.condition,
    language: made.language,
    gradingAuthority: made.grading_authority,
    grade: made.grade,
    certNumber: made.cert_number,
  };
}

function preview_of(draft: ListableDraft, listing: BuiltListing): ListingPreview {
  return {
    draftId: draft.id,
    sku: listing.sku,
    title: listing.title,
    conditionLabel: listing.conditionLabel,
    categoryId: listing.categoryId,
    imageUrls: listing.imageUrls,
    usesStockPhoto: listing.usesStockPhoto,
    problems: listing.problems,
    warnings: listing.warnings,
  };
}

/*
 * What would be sent to eBay for a card, without sending it. Publisher shows this so the seller can fix the title
 * and see anything that would stop the listing before they press publish. Doesn't need an eBay connection.
 */
export async function preview_listing(userId: number, tcgplayerId: number, printing: string): Promise<ListingPreview> {
  const draft = await listable_draft(userId, tcgplayerId, printing, false);
  return preview_of(draft, build_listing(draft));
}

export interface PublishInput {
  tcgplayerId: number;
  printing: string;
  price: number;
  title?: string | undefined;
  imageUrls?: string[] | undefined;
}

export interface PublishResult {
  listingRecordId: number;
  listingId: string; // eBay's item number
  offerId: string;
  sku: string;
  url: string;       // The live listing
  title: string;
  price: number;
  warnings: string[]; // From us and from eBay. The listing is live regardless
}

// A card being published right now, as 'userId:tcgplayerId:printing'. A double click would otherwise send two publishes for one card
const publishing = new Set<string>();

/*
 * Lists a card on eBay.
 *
 * The steps, each safe to repeat, so a failure in the middle can simply be retried with the same button:
 *   1. find the draft and work out what to send; stop here if anything is wrong with the card
 *   2. record the attempt
 *   3. create or replace the inventory item (replacing is how a retry fixes a half-made one)
 *   4. create the offer, or update the one an earlier attempt already made
 *   5. publish it
 *
 * @throws {EbayServiceError} Not connected, setup unfinished, a problem with the card, or eBay refused (its reason is the message)
 * @returns {Promise<PublishResult>}
 */
export async function publish_card(userId: number, input: PublishInput): Promise<PublishResult> {
  const priceProblem = price_problem(input.price);
  if (priceProblem) throw new EbayServiceError(400, 'ebay_bad_price', priceProblem);

  // Setup is checked before anything is recorded or sent
  const status = await get_status(userId);
  if (!status.ready) throw new EbayServiceError(409, 'ebay_not_ready', status.missing.join(' '));

  // Locked by card, before the draft is looked up: a double click on a card with no draft yet would otherwise make two
  const lock = `${userId}:${input.tcgplayerId}:${input.printing}`;
  if (publishing.has(lock)) throw new EbayServiceError(409, 'ebay_busy', 'This card is already being published.');
  publishing.add(lock);

  let draft: ListableDraft;
  let built: BuiltListing;
  try {
    draft = await listable_draft(userId, input.tcgplayerId, input.printing, true);
    built = build_listing(draft, { title: input.title, imageUrls: input.imageUrls } satisfies ListingOptions);
    if (built.problems.length > 0) throw new EbayServiceError(422, 'ebay_card_problem', built.problems.join(' '));
  }
  catch (err) {
    publishing.delete(lock);
    throw err;
  }

  // Filled in once the record exists, so a failure afterwards can be written onto it. An object, because TypeScript
  // can't see a plain variable change inside the function passed to with_seller
  const attempt: { recordId: number | null } = { recordId: null };
  try {
    return await with_seller(userId, async (auth, account) => {
      const policies = {
        fulfillmentPolicyId: account.fulfillment_policy_id ?? '',
        paymentPolicyId: account.payment_policy_id ?? '',
        returnPolicyId: account.return_policy_id ?? '',
      };
      // Set together with the postal code, and get_status above won't say ready without it
      const locationKey = account.merchant_location_key;
      if (locationKey === null) throw new EbayServiceError(409, 'ebay_not_ready', 'Enter the city, state and postal code you ship from.');

      const record = await db_start_listing({
        userId, draftId: draft.id, tcgplayerId: draft.tcgplayerId, printing: draft.printing, cardName: draft.cardName,
        sku: built.sku, title: built.title, price: input.price, environment: auth.env,
      });
      attempt.recordId = record.id;

      // 3. What the item is
      await put_inventory_item(auth, built.sku, inventory_item_payload(built));

      // 4. How it's sold. An earlier attempt may have made the offer, and eBay allows one per SKU, so look first
      const offerBody = offer_payload(built, { price: input.price, marketplaceId: config.ebayMarketplaceId, merchantLocationKey: locationKey, policies });
      const existing = (await get_offers_for_sku(auth, built.sku, config.ebayMarketplaceId))[0];

      const warnings = [...built.warnings];
      let offerId: string;
      if (existing) {
        offerId = existing.offerId;
        // Already live (the record was lost, or the seller listed this SKU by hand): don't publish a second time
        if (existing.status === 'PUBLISHED' && existing.listingId) {
          await update_offer(auth, offerId, offerBody);
          const done = await db_mark_listing_published(record.id, offerId, existing.listingId);
          warnings.push('This card was already live on eBay, so its price and details were updated.');
          return result_of(done, warnings);
        }
        await update_offer(auth, offerId, offerBody);
      }
      else {
        offerId = await create_offer(auth, offerBody);
      }
      await db_set_listing_offer(record.id, offerId);

      // 5. Go live
      const published = await publish_offer(auth, offerId);
      warnings.push(...published.warnings);
      const done = await db_mark_listing_published(record.id, offerId, published.listingId);
      log.info('Published a card on eBay', { userId, draftId: draft.id, listingId: published.listingId, price: input.price });
      return result_of(done, warnings);
    });
  }
  catch (err) {
    const failure = from_ebay(err);
    // Leave a trace on the record, so the seller (and we) can see why the last attempt failed
    if (attempt.recordId !== null) {
      await db_mark_listing_failed(attempt.recordId, failure instanceof Error ? failure.message : 'Unknown error').catch((markErr: unknown) => {
        log.warn("Couldn't record the failure", markErr);
      });
    }
    throw failure;
  }
  finally {
    publishing.delete(lock);
  }
}

function result_of(listing: EbayListing, warnings: string[]): PublishResult {
  return {
    listingRecordId: listing.id,
    listingId: listing.listing_id ?? '',
    offerId: listing.offer_id ?? '',
    sku: listing.sku,
    url: listing_url(listing.environment, listing.listing_id ?? ''),
    title: listing.title,
    price: listing.price,
    warnings,
  };
}

//-----------------
// Listings
//-----------------

// A listing for the screen
export interface ListingView {
  id: number;
  draftId: number | null;
  tcgplayerId: number;
  printing: string;
  cardName: string;
  title: string;
  price: number;
  status: 'pending' | 'published' | 'ended';
  listingId: string | null;
  url: string | null;      // Only while it's live
  lastError: string | null;
  environment: EbayEnvironment;
  createdAt: Date;
  publishedAt: Date | null;
  endedAt: Date | null;
}

export function view_listing(listing: EbayListing): ListingView {
  return {
    id: listing.id,
    draftId: listing.draft_id,
    tcgplayerId: listing.tcgplayer_id,
    printing: listing.printing,
    cardName: listing.card_name,
    title: listing.title,
    price: listing.price,
    status: listing.status,
    listingId: listing.listing_id,
    url: listing.status === 'published' && listing.listing_id ? listing_url(listing.environment, listing.listing_id) : null,
    lastError: listing.last_error,
    environment: listing.environment,
    createdAt: listing.created_at,
    publishedAt: listing.published_at,
    endedAt: listing.ended_at,
  };
}

export async function get_listings(userId: number): Promise<ListingView[]> {
  return (await db_get_listings(userId)).map(view_listing);
}

/*
 * Takes a listing off eBay. The offer goes back to unpublished, so the same card can be listed again later.
 * If eBay says the offer wasn't live anyway (it sold, or the seller ended it on eBay), that counts as done.
 *
 * @throws {EbayServiceError} 404 if it isn't this user's listing; not connected; or eBay refused
 */
export async function end_listing(userId: number, id: number): Promise<ListingView> {
  const listing = await db_get_listing(userId, id);
  if (!listing) throw new EbayServiceError(404, 'ebay_no_listing', 'Listing not found.');
  if (listing.status === 'ended') return view_listing(listing);

  // Never published: there's nothing live to end. Remove the half-made offer if there is one, and forget it
  if (listing.status === 'pending') {
    if (listing.offer_id) {
      const offerId = listing.offer_id;
      await with_seller(userId, (auth) => delete_offer(auth, offerId)).catch((err: unknown) => {
        log.warn("Couldn't delete a never-published eBay offer", err);
      });
    }
    return view_listing(await db_mark_listing_ended(listing.id));
  }

  const offerId = listing.offer_id;
  if (!offerId) return view_listing(await db_mark_listing_ended(listing.id, 'No eBay offer was recorded.'));

  try {
    await with_seller(userId, async (auth) => {
      try {
        await withdraw_offer(auth, offerId);
      }
      catch (err) {
        // eBay refused. If the offer isn't live anymore, that's the result we wanted. Otherwise it's a real failure
        if (!(err instanceof EbayApiError) || err.status === 401) throw err;
        const offer = await get_offer(auth, offerId);
        if (offer !== null && offer.status === 'PUBLISHED') throw err;
      }
    });
  }
  catch (err) {
    throw from_ebay(err);
  }
  return view_listing(await db_mark_listing_ended(listing.id));
}

/*
 * Ends every live eBay listing for a draft. Called before a draft is deleted, so deleting a card in Deckflip can't leave
 * it for sale on eBay. If eBay can't end one, this throws and the draft is kept, so the seller can see what's still live.
 */
export async function end_listings_for_draft(userId: number, draftId: number): Promise<void> {
  const live = await db_get_published_for_draft(userId, draftId);
  for (const listing of live) {
    try {
      await end_listing(userId, listing.id);
    }
    catch (err) {
      if (err instanceof EbayServiceError) {
        throw new EbayServiceError(err.status, err.code, `This card is live on eBay and couldn't be taken down: ${err.message}`);
      }
      throw err;
    }
  }
}

//-----------------
// Account deletion
//-----------------

/*
 * eBay says an eBay user closed their account, so everything we keep about it has to go: the tokens, policies and address.
 * Their listings went with the account. Nobody on our side is told, because the Deckflip user did nothing.
 *
 * @returns {Promise<boolean>} Whether we had that eBay account
 */
export async function handle_account_deletion(notice: DeletedAccount): Promise<boolean> {
  const userId = await db_find_user_by_ebay_account(notice.userId, notice.username);
  if (userId === null) return false;
  await db_delete_account(userId);
  await db_end_all_listings(userId, 'The eBay account was closed.');
  log.info('Removed an eBay account after eBay reported it closed', { userId });
  return true;
}
