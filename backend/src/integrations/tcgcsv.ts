// Client for tcgcsv.com, a free daily copy of TCGplayer's catalog. TCGplayer no longer gives out API keys, so this is
// how we get its full card list. Docs: https://tcgcsv.com/faq
// Used by the card import (src/scripts/import-cards.ts), never by a request from the frontend

import type { ExistingCard } from '../api/cards/cards.repo.ts';
import { logged_fetch } from '../core/logged-fetch.ts';

const BASE_URL = 'https://tcgcsv.com/tcgplayer';

// tcgcsv asks every client to send a User-Agent that says who it is
const USER_AGENT = 'DeckFlip/1.0 (SWENG 465 student project)';

// TCGplayer's id for each game we support. Pokemon Japan (85) isn't imported yet
export const CATEGORY_IDS: Record<ExistingCard['game'], number> = {
  Magic: 1,
  Pokemon: 3,
};

// Order printings appear in, same as the Editor's PRINTING dropdown. Printings not listed here go last
const PRINTING_ORDER = ['Normal', 'Holofoil', 'Reverse Holofoil', 'Foil', '1st Edition', '1st Edition Holofoil',
  'Unlimited', 'Unlimited Holofoil'];

// Every tcgcsv response has this shape
type TcgcsvResponse<T> = {
  success: boolean;
  errors: string[];
  results: T[];
};

// A set, e.g. { groupId: 23228, name: 'SV03: Obsidian Flames', abbreviation: 'OBF' }
export type TcgcsvGroup = {
  groupId: number;
  name: string;
  abbreviation: string;
};

// Anything TCGplayer sells in a set: single cards, but also booster packs, boxes and decks
type TcgcsvProduct = {
  productId: number;
  name: string;
  imageUrl: string;
  extendedData: { name: string; value: string }[]; // e.g. { name: 'Number', value: '125/197' } or { name: 'Rarity', value: 'Rare' }
};

// What a product sells for in one printing. We only use subTypeName, e.g. 'Reverse Holofoil'
type TcgcsvPrice = {
  productId: number;
  subTypeName: string;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// GET a tcgcsv endpoint and return its results. Retries twice if tcgcsv is down or busy
async function get_results<T>(path: string): Promise<T[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await logged_fetch('tcgcsv', `${BASE_URL}${path}`, { headers: { 'User-Agent': USER_AGENT } });

      // tcgcsv is a folder of static files, so 404 just means there's no file, e.g. a set with nothing priced yet
      if (response.status === 404) return [];
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const body = (await response.json()) as TcgcsvResponse<T>;
      if (!body.success) throw new Error(body.errors.join('; ') || 'tcgcsv said the request failed');
      return body.results;
    }
    catch (err) {
      if (attempt === 3) throw new Error(`GET ${path} failed: ${(err as Error).message}`);
      await wait(2000 * attempt); // 2s, then 4s
    }
  }
}

// Every set in a game, e.g. every Pokemon set
export async function get_groups(categoryId: number): Promise<TcgcsvGroup[]> {
  return await get_results<TcgcsvGroup>(`/${categoryId}/groups`);
}

// Split TCGplayer's product name into the card's name and the version it is. TCGplayer adds suffixes when a set has
// several versions of the same card:
//   'Charizard ex - 223/197'                              -> 'Charizard ex'
//   'Charizard (Black Dot Error)'                         -> 'Charizard', variant 'Black Dot Error'
//   'Lumra, Bellow of the Woods (Borderless) (0342)'      -> 'Lumra, Bellow of the Woods', variant 'Borderless'
//   'Alolan Raichu - SM72 (Prerelease) [Staff]'           -> 'Alolan Raichu', variant 'Prerelease, Staff'
//   'Rare Candy - 2010 (Michael Pramawat)'                -> 'Rare Candy', variant '2010, Michael Pramawat'
//   'Abbey Gargoyles - 1996 Bertrand Lestree (HML) (SB)'  -> 'Abbey Gargoyles', variant '1996 Bertrand Lestree, HML, SB'
//   'Aether Shockwave (French) - "Onde de choc d'Aether"' -> 'Aether Shockwave', variant 'French'
// Names like "'Tis But a Scratch! - Dismember" (an alternate name, then the real one) are left alone
export function split_name(fullName: string): { cardName: string; variant: string | null } {
  let name = fullName.trim();
  const tags: string[] = [];

  while (true) {
    // '(Borderless)' or '[Staff]' at the end
    const tag = name.match(/\s*[([]([^()[\]]*)[)\]]$/);
    if (tag && tag.index !== undefined && tag.index > 0) {
      const text = (tag[1] ?? '').trim();
      // '(0342)' is only the collector number, which the number field already shows
      if (text !== '' && !/^\d+$/.test(text)) tags.unshift(text);
      name = name.slice(0, tag.index).trim();
      continue;
    }

    // ' - "Onde de choc d'Aether"' at the end is the card's name in another language. The tag before it says which
    const translation = name.match(/ - ".*"$/);
    if (translation && translation.index !== undefined && translation.index > 0) {
      name = name.slice(0, translation.index).trim();
      continue;
    }

    // ' - 223/197', ' - 2010' or ' - 1996 Bertrand Lestree' at the end: anything after the last dash with a digit in it
    const dashAt = name.lastIndexOf(' - ');
    const rest = dashAt > 0 ? name.slice(dashAt + 3).trim() : '';
    if (/\d/.test(rest)) {
      // One word is the collector number (sometimes padded differently, e.g. '87/145' for card '087/145'), which the
      // number field already shows. A year or several words say which deck the card came from, so keep those
      if (/\s/.test(rest) || /^(19|20)\d\d$/.test(rest)) tags.unshift(rest);
      name = name.slice(0, dashAt).trim();
      continue;
    }

    break;
  }

  return { cardName: name || fullName, variant: tags.length > 0 ? tags.join(', ') : null };
}

// Every single card in one set, ready to save. Booster packs, boxes and other sealed products are left out
export async function get_set_cards(game: ExistingCard['game'], group: TcgcsvGroup): Promise<ExistingCard[]> {
  const categoryId = CATEGORY_IDS[game];
  const products = await get_results<TcgcsvProduct>(`/${categoryId}/${group.groupId}/products`);
  await wait(250); // tcgcsv's docs pause between requests
  const prices = await get_results<TcgcsvPrice>(`/${categoryId}/${group.groupId}/prices`);

  // Each card's printings, from the prices. A card is priced once per printing it comes in
  const printings = new Map<number, Set<string>>();
  for (const price of prices) {
    const names = printings.get(price.productId) ?? new Set<string>();
    names.add(price.subTypeName);
    printings.set(price.productId, names);
  }

  const cards: ExistingCard[] = [];
  for (const product of products) {
    const extended = new Map(product.extendedData.map((field) => [field.name, field.value]));
    const number = extended.get('Number')?.trim() || null;
    const rarity = extended.get('Rarity')?.trim() || null;

    // Cards have a number or a rarity, sealed products have neither. Alpha-era Magic and some promos only have a rarity.
    // Code Cards (codes for the online game) have a rarity but aren't cards
    if (!number && (!rarity || rarity === 'Code Card')) continue;

    const { cardName, variant } = split_name(product.name);
    cards.push({
      tcgplayer_id: product.productId,
      game,
      card_name: cardName,
      full_name: product.name,
      variant,
      set_name: group.name,
      set_code: group.abbreviation || null,
      card_number: number,
      rarity,
      printings: sort_printings([...(printings.get(product.productId) ?? [])]),
      image_url: product.imageUrl || null,
    });
  }
  return cards;
}

// Put printings in the Editor's order, e.g. ['Reverse Holofoil', 'Normal'] -> ['Normal', 'Reverse Holofoil']
function sort_printings(names: string[]): string[] {
  const rank = (name: string) => {
    const index = PRINTING_ORDER.indexOf(name);
    return index === -1 ? PRINTING_ORDER.length : index;
  };
  return names.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
