// Turns one of our drafts into what eBay needs to list it: a title, a condition, item specifics, a description and the
// two payloads (the inventory item and the offer). Pure functions: nothing here calls eBay or the database, so every rule
// can be tested on its own. The ids for graders, grades and conditions come from the eBay page linked above the tables.
//
// Everything that can stop a card from being listed is collected in `problems`, so the screen can show all of them at once
// and not just the first one eBay would have rejected. `warnings` are things worth knowing that don't stop the listing.

import { CCG_CATEGORY_ID, MAX_TITLE_LENGTH } from './constants.ts';

//--------
// Shapes
//--------

// The part of a drafts row (api/drafts/drafts.repo.ts) listing needs
export interface ListingDraft {
  id: number;
  game: 'Pokemon' | 'Magic';
  cardName: string;
  setName: string;
  cardNumber: string | null;
  printing: string;
  imageUrl: string | null;
  condition: string;                          // 'Near Mint', 'Lightly Played', ...
  language: string;
  gradingAuthority: 'PSA' | 'BGS' | 'CGC' | null; // null = not graded
  grade: string | null;
  certNumber: string | null;
}

// What the seller can change before publishing. Anything left out is made from the draft
export interface ListingOptions {
  title?: string | undefined;
  imageUrls?: string[] | undefined;
}

// eBay's condition descriptor: a numeric name (27501 = grader) and the numeric ids of its values. A certification number
// is the one free-text descriptor, so it's sent as additionalInfo instead
export interface ConditionDescriptor {
  name: string;
  values?: string[];
  additionalInfo?: string;
}

export interface BuiltListing {
  sku: string;
  title: string;
  description: string;                  // HTML
  categoryId: string;
  imageUrls: string[];
  usesStockPhoto: boolean;              // True when the only photo is the catalog image, not the seller's own card
  condition: 'LIKE_NEW' | 'USED_VERY_GOOD'; // Trading cards: LIKE_NEW means graded, USED_VERY_GOOD means ungraded
  conditionLabel: string;               // For the screen, e.g. 'Graded: PSA 10' or 'Ungraded: Near Mint or Better'
  conditionDescriptors: ConditionDescriptor[];
  aspects: Record<string, string[]>;    // eBay calls these item specifics
  problems: string[];
  warnings: string[];
}

export interface OfferPolicies {
  fulfillmentPolicyId: string;
  paymentPolicyId: string;
  returnPolicyId: string;
}

//-----------------
// eBay's id tables
//-----------------
// From eBay's "Condition Descriptor IDs for Trading Cards" (category 183454, Collectible Card Games Individual Cards):
// https://developer.ebay.com/api-docs/user-guides/static/mip-user-guide/mip-enum-condition-descriptor-ids-for-trading-cards.html
// Ungraded card games use different ids than sports cards do (400015-400017 here, 400011-400013 for sports), so don't
// reuse a table found in an answer about baseball cards.

const GRADER_DESCRIPTOR = '27501';
const GRADE_DESCRIPTOR = '27502';
const CERT_DESCRIPTOR = '27503';
const CARD_CONDITION_DESCRIPTOR = '40001';

// The graders our drafts allow (GRADING_AUTHORITIES in api/drafts/drafts.controller.ts)
const GRADER_IDS: Record<'PSA' | 'BGS' | 'CGC', string> = {
  PSA: '275010',
  BGS: '275013',
  CGC: '275015',
};

// 10 down to 1 in halves. eBay numbers them in order, but the ids aren't a simple count (after 9 they gain a digit), so spell them out
const GRADE_IDS: Record<string, string> = {
  '10': '275020', '9.5': '275021', '9': '275022', '8.5': '275023', '8': '275024', '7.5': '275025', '7': '275026',
  '6.5': '275027', '6': '275028', '5.5': '275029', '5': '2750210', '4.5': '2750211', '4': '2750212', '3.5': '2750213',
  '3': '2750214', '2.5': '2750215', '2': '2750216', '1.5': '2750217', '1': '2750218',
};
const AUTHENTIC_GRADE_ID = '2750219';

// eBay allows at most 30 characters in a certification number
const MAX_CERT_LENGTH = 30;

// Our conditions (CONDITIONS in api/drafts/drafts.controller.ts) to eBay's for card games. eBay has no 'Damaged'
const CARD_CONDITION: Record<string, { id: string; label: string; tag: string }> = {
  'Near Mint': { id: '400010', label: 'Near Mint or Better', tag: 'NM' },
  'Lightly Played': { id: '400015', label: 'Lightly Played (Excellent)', tag: 'LP' },
  'Moderately Played': { id: '400016', label: 'Moderately Played (Very Good)', tag: 'MP' },
  'Heavily Played': { id: '400017', label: 'Heavily Played (Poor)', tag: 'HP' },
  Damaged: { id: '400017', label: 'Heavily Played (Poor)', tag: 'DMG' },
};

// How the Game item specific is written on eBay
const GAME_ASPECT: Record<ListingDraft['game'], string> = {
  Pokemon: 'Pokémon TCG',
  Magic: 'Magic: The Gathering',
};

// Short forms for the title, where every character counts
const GAME_TITLE_TAG: Record<ListingDraft['game'], string> = {
  Pokemon: 'Pokémon TCG',
  Magic: 'MTG',
};

//-----------
// The pieces
//-----------

// TCGplayer set names start with a code ('SV03: Obsidian Flames'). Buyers search by the name, so drop the code.
// Only a short all-capitals-and-digits prefix counts as a code, so 'Magic: The Gathering' is left alone
export function clean_set_name(setName: string): string {
  const colon = setName.indexOf(':');
  if (colon > 0 && /^[A-Z0-9]{2,6}$/.test(setName.slice(0, colon))) {
    const rest = setName.slice(colon + 1).trim();
    if (rest !== '') return rest;
  }
  return setName.trim();
}

// TCGplayer's printing names as eBay's Finish item specific writes them, or null for a plain card
function finish_of(printing: string): string | null {
  const text = printing.replace(/\bHolofoil\b/g, 'Holo').trim();
  return text === '' || text === 'Normal' ? null : text;
}

// The finish for the Finish item specific. eBay's values are 'Regular', 'Holo', 'Reverse Holo', 'Foil', ...
function finish_aspect(printing: string): string {
  if (/Reverse/.test(printing)) return 'Reverse Holo';
  if (/Holofoil/.test(printing)) return 'Holo';
  if (/Foil/.test(printing)) return 'Foil';
  return 'Regular';
}

// The grade as eBay's id, or null if eBay has no such grade. Graders write them many ways: '10', '9.5', 'GEM MT 10', 'Pristine 10'
function grade_id(grade: string): string | null {
  const text = grade.trim();
  if (/^authentic/i.test(text)) return AUTHENTIC_GRADE_ID;
  const match = /(\d{1,2}(?:\.\d)?)/.exec(text);
  const number = match?.[1];
  if (number === undefined) return null;
  // '9.0' and '9' are the same grade
  const normalized = number.endsWith('.0') ? number.slice(0, -2) : number;
  return GRADE_IDS[normalized] ?? null;
}

// The graded or ungraded half of a listing. Graded needs the grader, the grade and (optionally) the certificate number.
// Ungraded needs one of eBay's four-ish condition names. A card eBay can't describe becomes a problem, not a guess
function describe_condition(draft: ListingDraft): Pick<BuiltListing, 'condition' | 'conditionLabel' | 'conditionDescriptors' | 'problems' | 'warnings'> {
  const problems: string[] = [];
  const warnings: string[] = [];

  if (draft.gradingAuthority !== null) {
    const descriptors: ConditionDescriptor[] = [{ name: GRADER_DESCRIPTOR, values: [GRADER_IDS[draft.gradingAuthority]] }];
    const grade = draft.grade?.trim() ?? '';

    const id = grade === '' ? null : grade_id(grade);
    if (id === null) {
      problems.push(grade === ''
        ? 'This card is graded but has no grade.'
        : `eBay has no grade "${grade}". It accepts 1 to 10 (halves too) and Authentic.`);
    }
    else {
      descriptors.push({ name: GRADE_DESCRIPTOR, values: [id] });
    }

    const cert = draft.certNumber?.trim() ?? '';
    if (cert !== '') {
      if (cert.length > MAX_CERT_LENGTH) warnings.push(`The certification number is longer than eBay's ${MAX_CERT_LENGTH} characters, so it was left off the listing.`);
      else descriptors.push({ name: CERT_DESCRIPTOR, additionalInfo: cert });
    }

    return {
      condition: 'LIKE_NEW',
      conditionLabel: `Graded: ${draft.gradingAuthority} ${grade}`.trim(),
      conditionDescriptors: descriptors,
      problems,
      warnings,
    };
  }

  const mapped = CARD_CONDITION[draft.condition];
  if (!mapped) {
    problems.push(`eBay has no card condition for "${draft.condition}".`);
  }
  else if (draft.condition === 'Damaged') {
    warnings.push('eBay has no "Damaged" condition for card games. It will be listed as Heavily Played, and the description says the card is damaged.');
  }
  return {
    condition: 'USED_VERY_GOOD',
    conditionLabel: `Ungraded: ${mapped?.label ?? draft.condition}`,
    conditionDescriptors: mapped ? [{ name: CARD_CONDITION_DESCRIPTOR, values: [mapped.id] }] : [],
    problems,
    warnings,
  };
}

// The condition as a short tag for the title: 'PSA 10' or 'NM'
function condition_tag(draft: ListingDraft): string {
  if (draft.gradingAuthority !== null) return `${draft.gradingAuthority} ${draft.grade?.trim() ?? ''}`.trim();
  return CARD_CONDITION[draft.condition]?.tag ?? draft.condition;
}

/*
 * An eBay title, at most 80 characters. Starts from the card's name and adds the details buyers search for, most
 * important first, until the next one wouldn't fit. The kept parts are shown in the usual order, so a short title
 * reads the same as a long one with pieces left out.
 *
 * @param {ListingDraft} draft The card
 * @returns {string} e.g. 'Charizard ex 125/197 Obsidian Flames Holo Pokémon TCG PSA 10'
 */
export function build_title(draft: ListingDraft): string {
  const finish = finish_of(draft.printing);
  const language = draft.language.trim() !== '' && draft.language.trim() !== 'English' ? draft.language.trim() : null;

  // keep: lower numbers are kept first when space runs out. The array order is the order they're shown in
  const parts: { text: string | null; keep: number }[] = [
    { text: draft.cardName.trim(), keep: 0 },
    { text: draft.cardNumber?.trim() || null, keep: 1 },
    { text: clean_set_name(draft.setName), keep: 2 },
    { text: finish, keep: 4 },
    { text: language, keep: 5 },
    { text: GAME_TITLE_TAG[draft.game], keep: 6 },
    { text: condition_tag(draft), keep: 3 },
  ];

  // The card's name is always in the title, cut to fit if it has to be. Without it the title says nothing, so it's never
  // dropped to make room for the other parts
  const name = (parts[0]?.text ?? '').slice(0, MAX_TITLE_LENGTH).trim();
  if (parts[0]) parts[0].text = name;

  const chosen = new Set<number>([0]);
  let length = name.length;
  [...parts.entries()]
    .filter(([index, part]) => index !== 0 && part.text !== null && part.text !== '')
    .sort(([, a], [, b]) => a.keep - b.keep)
    .forEach(([index, part]) => {
      const text = part.text ?? '';
      if (length + 1 + text.length <= MAX_TITLE_LENGTH) { // +1 for the space before it
        chosen.add(index);
        length += 1 + text.length;
      }
    });

  return parts.flatMap((part, index) => (chosen.has(index) && part.text ? [part.text] : [])).join(' ');
}

// The item specifics eBay shows on the listing and buyers filter by. Only values we know are sent
export function build_aspects(draft: ListingDraft): Record<string, string[]> {
  const aspects: Record<string, string[]> = {
    Game: [GAME_ASPECT[draft.game]],
    Set: [clean_set_name(draft.setName)],
    'Card Name': [draft.cardName.trim()],
    Language: [draft.language.trim() || 'English'],
    Finish: [finish_aspect(draft.printing)],
  };
  const number = draft.cardNumber?.trim();
  if (number) aspects['Card Number'] = [number];
  if (/1st Edition/i.test(draft.printing)) aspects.Features = ['1st Edition'];
  return aspects;
}

// The seller's text goes into HTML, so '<' and '&' have to be escaped or a card named 'A<B' would break the page
function escape_html(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// The listing's body. Plain and short on purpose: eBay shows the item specifics and photos above it
export function build_description(draft: ListingDraft, title: string, conditionLabel: string, stockPhoto: boolean): string {
  const rows: [string, string][] = [
    ['Game', GAME_ASPECT[draft.game]],
    ['Card', draft.cardName.trim()],
    ['Set', clean_set_name(draft.setName)],
  ];
  if (draft.cardNumber?.trim()) rows.push(['Number', draft.cardNumber.trim()]);
  rows.push(['Finish', finish_aspect(draft.printing)], ['Language', draft.language.trim() || 'English'], ['Condition', conditionLabel]);
  if (draft.gradingAuthority !== null && draft.certNumber?.trim()) rows.push(['Certification number', draft.certNumber.trim()]);
  if (draft.condition === 'Damaged' && draft.gradingAuthority === null) rows.push(['Note', 'This card is damaged. Please ask for photos before buying.']);

  const list = rows.map(([label, value]) => `<li><strong>${escape_html(label)}:</strong> ${escape_html(value)}</li>`).join('');
  const photo = stockPhoto ? '<p>The photo is a stock image of this card. Message the seller for photos of the exact card.</p>' : '';
  return `<h2>${escape_html(title)}</h2><ul>${list}</ul>${photo}`;
}

// TCGplayer's images are 200 or 400 pixels wide. eBay wants at least 500 on the longest side, and 1000+ shows a zoom.
// Their image server makes a 1000x1000 copy on request. A URL in any other form is passed through unchanged
export function large_image_url(imageUrl: string): string {
  return imageUrl.replace(/_(?:200w|400w)\./, '_in_1000x1000.');
}

// The most photos eBay allows on a listing, and the longest URL it accepts for one
const MAX_IMAGES = 24;
const MAX_IMAGE_URL_LENGTH = 500;

// 'DF' + the draft id. eBay's SKUs can't have spaces or symbols. Publishing the same draft again gets the same SKU,
// so a retry updates the half-made listing instead of making a second one
export function sku_for(draftId: number): string {
  return `DF${draftId}`;
}

/*
 * Everything eBay needs to list a draft, plus anything that stops it.
 *
 * @param {ListingDraft} draft The card
 * @param {ListingOptions} options The seller's own title or photos, if they changed them
 * @returns {BuiltListing} problems is empty when it can be sent
 */
export function build_listing(draft: ListingDraft, options: ListingOptions = {}): BuiltListing {
  const problems: string[] = [];
  const warnings: string[] = [];

  const condition = describe_condition(draft);
  problems.push(...condition.problems);
  warnings.push(...condition.warnings);

  // The seller can write their own title. It still has to fit
  let title = build_title(draft);
  if (options.title !== undefined) {
    const own = options.title.trim();
    if (own === '') problems.push('The title is empty.');
    else if (own.length > MAX_TITLE_LENGTH) problems.push(`The title is ${own.length} characters. eBay's limit is ${MAX_TITLE_LENGTH}.`);
    else title = own;
  }

  // Photos: the seller's, or the catalog image
  let imageUrls: string[];
  let usesStockPhoto: boolean;
  if (options.imageUrls !== undefined && options.imageUrls.length > 0) {
    imageUrls = options.imageUrls.map((url) => url.trim());
    usesStockPhoto = false;
    if (imageUrls.length > MAX_IMAGES) problems.push(`eBay allows ${MAX_IMAGES} photos at most.`);
    if (imageUrls.some((url) => !/^https:\/\/\S+$/.test(url) || url.length > MAX_IMAGE_URL_LENGTH)) {
      problems.push(`Every photo has to be a web address starting with https:// and under ${MAX_IMAGE_URL_LENGTH} characters.`);
    }
  }
  else if (draft.imageUrl) {
    imageUrls = [large_image_url(draft.imageUrl)];
    usesStockPhoto = true;
    warnings.push('This listing uses the stock card image from TCGplayer. eBay buyers expect photos of the actual card, graded cards especially.');
  }
  else {
    imageUrls = [];
    usesStockPhoto = false;
    problems.push('This card has no image, and eBay needs at least one photo.');
  }

  return {
    sku: sku_for(draft.id),
    title,
    description: build_description(draft, title, condition.conditionLabel, usesStockPhoto),
    categoryId: CCG_CATEGORY_ID,
    imageUrls,
    usesStockPhoto,
    condition: condition.condition,
    conditionLabel: condition.conditionLabel,
    conditionDescriptors: condition.conditionDescriptors,
    aspects: build_aspects(draft),
    problems,
    warnings,
  };
}

//---------
// Payloads
//---------

// The body of PUT /sell/inventory/v1/inventory_item/{sku}: what the item is. Always one copy, since every draft is one card
export function inventory_item_payload(listing: BuiltListing) {
  return {
    product: {
      title: listing.title,
      description: listing.description,
      aspects: listing.aspects,
      imageUrls: listing.imageUrls,
    },
    condition: listing.condition,
    conditionDescriptors: listing.conditionDescriptors,
    availability: { shipToLocationAvailability: { quantity: 1 } },
  };
}

// eBay wants money as a string with two decimals
export function format_price(price: number): string {
  return price.toFixed(2);
}

// The body of POST /sell/inventory/v1/offer: how it's sold. Fixed price, good 'til cancelled, one copy
export function offer_payload(
  listing: BuiltListing,
  options: { price: number; marketplaceId: string; merchantLocationKey: string; policies: OfferPolicies },
) {
  return {
    sku: listing.sku,
    marketplaceId: options.marketplaceId,
    format: 'FIXED_PRICE',
    listingDuration: 'GTC',
    availableQuantity: 1,
    categoryId: listing.categoryId,
    listingDescription: listing.description,
    merchantLocationKey: options.merchantLocationKey,
    listingPolicies: {
      fulfillmentPolicyId: options.policies.fulfillmentPolicyId,
      paymentPolicyId: options.policies.paymentPolicyId,
      returnPolicyId: options.policies.returnPolicyId,
    },
    pricingSummary: { price: { currency: 'USD', value: format_price(options.price) } },
  };
}

// eBay's lowest fixed price, and a ceiling so a typo like 1200000 is caught here instead of at a refused listing
export const MIN_PRICE = 0.99;
export const MAX_PRICE = 99_999.99;

// A price problem, or null if it's fine
export function price_problem(price: unknown): string | null {
  if (typeof price !== 'number' || !Number.isFinite(price)) return 'The price is missing or not a number.';
  if (price < MIN_PRICE) return `eBay's lowest price is $${MIN_PRICE.toFixed(2)}.`;
  if (price > MAX_PRICE) return `The price is over $${MAX_PRICE.toFixed(2)}, which is probably a typo.`;
  return null;
}
