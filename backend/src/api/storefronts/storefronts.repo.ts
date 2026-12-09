// SQL for the public storefronts: what anyone, signed in or not, can see about a seller and the cards they've published.
// Reads the users and inventories tables. Only usernames, display names, profile picture addresses, sign-up dates and published
// cards leave this file, never emails, drafts, or anything else a seller hasn't put up for sale
import { query } from '../../core/db.ts';
import type { Game } from '../../core/games.ts';

// The address of a user's profile picture, or null without one, written in SQL so it matches users.controller.ts's public_user.
// The number after ?v= changes with the picture, so the browser's cached copy is never stale
const avatar_url_sql = (user: string): string =>
  `CASE WHEN ${user}.avatar IS NULL THEN NULL
        ELSE '/api/users/' || ${user}.id || '/avatar?v=' || round(EXTRACT(EPOCH FROM ${user}.avatar_updated_at) * 1000)::bigint END`;

// One seller on the Sellers page
export interface SellerSummary {
  username: string;       // Their address (/u/<username>). Never changes
  displayName: string | null; // What to show for them instead, or null to show the username
  avatarUrl: string | null;   // Their profile picture, or null
  memberSince: Date;      // When they signed up (users.created_at)
  cardCount: number;      // Published cards
  totalValue: number;     // Sum of those cards' prices in USD. A card with no price counts as $0
  marketplaces: string[]; // Every site any of their published cards is listed on, A to Z
}

// One of the few cards shown on a seller's card on the Sellers page
export interface PreviewCard {
  tcgplayerId: number;
  cardName: string;
  cardImage: string | null;
  printing: string;
  price: number | null; // USD. Null when the seller published it without a price
}

// How many of a seller's newest cards the Sellers page shows
const PREVIEW_CARDS = 4;

// A seller on the Sellers page: their summary, plus a look at what they sell
export interface SellerPreview extends SellerSummary {
  previewCards: PreviewCard[]; // Their newest published cards, at most PREVIEW_CARDS
}

// What the seller query sends back, before the sites are read and the cards cut down
interface SellerRow {
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  memberSince: Date;
  cardCount: number;
  totalValue: number;
  sites: (string | null)[]; // One JSON text per published card, e.g. '["eBay","TCGplayer"]' (see inventories.repo.ts)
  cards: PreviewCard[];     // Every published card, newest first
}

// One card's sites as inventories.sites stores them. A missing or unreadable value counts as no sites,
// so one bad card can't break the Sellers page for everyone
function parse_sites(text: string | null): string[] {
  if (!text) return [];
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((site): site is string => typeof site === 'string' && site.trim() !== '');
  }
  catch {
    return [];
  }
}

// Every site in a list of stored sites values, once each, A to Z
function distinct_sites(texts: (string | null)[]): string[] {
  return [...new Set(texts.flatMap(parse_sites))].sort((a, b) => a.localeCompare(b));
}

/*
 * Every seller with at least one published card, most cards first, then by username, each with their newest few cards.
 * inventories keeps one list per field, where card i is element i of every list, so unnest() reads the lists side by side
 * to get one row per card. WITH ORDINALITY numbers the cards in the order they were added, so the newest can come first.
 * The published ones are then added up per user.
 *
 * @returns {Promise<SellerPreview[]>} An empty list when nobody has published anything
 */
export async function db_list_sellers(): Promise<SellerPreview[]> {
  const rows = await query<SellerRow>(
    `SELECT u.username,
            u.display_name AS "displayName",
            ${avatar_url_sql('u')} AS "avatarUrl",
            u.created_at AS "memberSince",
            COUNT(*)::int AS "cardCount",
            COALESCE(SUM(c.price), 0) AS "totalValue",
            array_agg(c.sites) AS sites,
            json_agg(json_build_object(
              'tcgplayerId', c.card_id,
              'cardName', c.card_name,
              'cardImage', NULLIF(c.card_image, ''),
              'printing', c.printing,
              'price', c.price
            ) ORDER BY i.id DESC, c.position DESC) AS cards
     FROM users u
     JOIN inventories i ON i.user_id = u.id
     CROSS JOIN LATERAL unnest(i.card_status, i.price, i.sites, i.card_id, i.card_name, i.card_image, i.printing)
       WITH ORDINALITY AS c(status, price, sites, card_id, card_name, card_image, printing, position)
     WHERE lower(c.status) = 'published'
     GROUP BY u.id
     ORDER BY "cardCount" DESC, u.username`,
  );

  return rows.map(({ sites, cards, ...seller }) => ({
    ...seller,
    marketplaces: distinct_sites(sites),
    previewCards: cards.slice(0, PREVIEW_CARDS),
  }));
}

// One published card on a seller's storefront
export interface StorefrontCard {
  tcgplayerId: number;
  cardName: string;
  setName: string;
  cardNumber: string | null;
  printing: string;          // TCGplayer's printing, e.g. 'Normal' or 'Holofoil'. Not the condition
  cardImage: string | null;
  game: Game;
  condition: string | null;  // 'Near Mint' for a raw card, or the grade for a graded one, e.g. 'PSA 10'
  price: number | null;      // USD. Null when the seller published it without a price
  marketplaces: string[];    // Where this card is listed, A to Z
  offerAccepted: boolean;    // The seller accepted an offer on this card, so it takes no new offers (see offers.service.ts)
}

// A seller's whole storefront: the same summary as the Sellers page, plus every card
export interface Storefront extends SellerSummary {
  cards: StorefrontCard[];
}

// What the card query sends back, before the sites are read
interface StorefrontCardRow extends Omit<StorefrontCard, 'marketplaces'> {
  sites: string | null;
}

/*
 * One seller's storefront: who they are and every card they've published, newest first.
 * The username must match exactly. It's never matched against emails, unlike sign in, so this public lookup can't be
 * used to find out whether an email has an account.
 *
 * @param {string} username The seller's username, as in /u/:username
 * @returns {Promise<Storefront | null>} null if no user has that username. A user with nothing published gets cards: []
 */
export async function db_get_storefront(username: string): Promise<Storefront | null> {
  const users = await query<{ id: number; username: string; displayName: string | null; avatarUrl: string | null; memberSince: Date }>(
    `SELECT u.id, u.username, u.display_name AS "displayName", ${avatar_url_sql('u')} AS "avatarUrl", u.created_at AS "memberSince"
     FROM users u WHERE u.username = $1`,
    [username],
  );
  const user = users[0];
  if (!user) return null;

  // WITH ORDINALITY numbers the cards in the order they were added, so the newest can come first
  const rows = await query<StorefrontCardRow>(
    `SELECT c.card_id AS "tcgplayerId",
            c.card_name AS "cardName",
            c.set_name AS "setName",
            NULLIF(c.card_number, '') AS "cardNumber",
            c.printing,
            NULLIF(c.card_image, '') AS "cardImage",
            c.game,
            NULLIF(c.grade, '') AS "condition",
            c.price,
            c.sites,
            EXISTS (
              SELECT 1 FROM offers o
              WHERE o.seller_id = i.user_id AND o.tcgplayer_id = c.card_id AND o.printing = c.printing AND o.status = 'accepted'
            ) AS "offerAccepted"
     FROM inventories i
     CROSS JOIN LATERAL unnest(i.card_id, i.card_name, i.set_name, i.card_number, i.printing, i.card_image, i.game,
                               i.grade, i.price, i.card_status, i.sites)
       WITH ORDINALITY AS c(card_id, card_name, set_name, card_number, printing, card_image, game,
                            grade, price, status, sites, position)
     WHERE i.user_id = $1 AND lower(c.status) = 'published'
     ORDER BY i.id DESC, c.position DESC`,
    [user.id],
  );

  const cards = rows.map(({ sites, ...card }) => ({ ...card, marketplaces: distinct_sites([sites]) }));
  // Added up in cents so the total doesn't pick up floating point noise like 184.26000000000002
  const totalCents = cards.reduce((sum, card) => sum + Math.round((card.price ?? 0) * 100), 0);

  return {
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    memberSince: user.memberSince,
    cardCount: cards.length,
    totalValue: totalCents / 100,
    marketplaces: distinct_sites(rows.map((row) => row.sites)),
    cards,
  };
}

// One published card in the Sellers page's card search: the card, and whose it is
export interface CardForSale extends StorefrontCard {
  seller: string; // Username
  sellerDisplayName: string | null; // What to show for them instead, or null to show the username
}

// Most results one search sends back, so a search for "a" can't dump everyone's inventory
export const SEARCH_LIMIT = 60;

// Makes text safe to put inside an ILIKE pattern: % and _ would otherwise match anything, and \ is the escape character
function like_pattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, '\\$&')}%`;
}

/*
 * Published cards, from every seller, that match each of the search words, cheapest first.
 * A word matches if it's in the card's name, set, collector number, printing or grade. Every word has to match somewhere,
 * in any order, so "charizard obsidian", "obsidian 125" and "charizard psa 10" all work. A card with no price comes last.
 * Reads inventories the same way db_get_storefront does, so a card that isn't published (a draft, sold) never shows up.
 * Only usernames, display names and card details leave this function, never emails.
 *
 * @param {string[]} terms The words typed, already trimmed, with nothing empty
 * @returns {Promise<CardForSale[]>} At most SEARCH_LIMIT cards
 */
export async function db_search_cards(terms: string[]): Promise<CardForSale[]> {
  // $1 is the limit. Each word adds one parameter, used three times
  const words = terms.map((term, index) => {
    const param = `$${index + 2}`;
    return `(c.card_name ILIKE ${param} OR c.set_name ILIKE ${param} OR c.card_number ILIKE ${param}
             OR c.printing ILIKE ${param} OR c.grade ILIKE ${param})`;
  });

  const rows = await query<StorefrontCardRow & { seller: string; sellerDisplayName: string | null }>(
    `SELECT u.username AS seller,
            u.display_name AS "sellerDisplayName",
            c.card_id AS "tcgplayerId",
            c.card_name AS "cardName",
            c.set_name AS "setName",
            NULLIF(c.card_number, '') AS "cardNumber",
            c.printing,
            NULLIF(c.card_image, '') AS "cardImage",
            c.game,
            NULLIF(c.grade, '') AS "condition",
            c.price,
            c.sites,
            EXISTS (
              SELECT 1 FROM offers o
              WHERE o.seller_id = i.user_id AND o.tcgplayer_id = c.card_id AND o.printing = c.printing AND o.status = 'accepted'
            ) AS "offerAccepted"
     FROM inventories i
     JOIN users u ON u.id = i.user_id
     CROSS JOIN LATERAL unnest(i.card_id, i.card_name, i.set_name, i.card_number, i.printing, i.card_image, i.game,
                               i.grade, i.price, i.card_status, i.sites)
       WITH ORDINALITY AS c(card_id, card_name, set_name, card_number, printing, card_image, game,
                            grade, price, status, sites, position)
     WHERE lower(c.status) = 'published'
       ${words.length > 0 ? `AND ${words.join(' AND ')}` : ''}
     ORDER BY c.price ASC NULLS LAST, c.card_name, u.username, c.position DESC
     LIMIT $1`,
    [SEARCH_LIMIT, ...terms.map(like_pattern)],
  );

  return rows.map(({ sites, ...card }) => ({ ...card, marketplaces: distinct_sites([sites]) }));
}
