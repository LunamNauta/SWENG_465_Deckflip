// The logic behind scanning several cards and then confirming them in the Editor, kept free of React and of imports
// (other than types) so it can be tested on its own: frontend/test/scanEntries.test.ts.
//
//   Scanner.tsx   turns the backend's answer into ScannedCards with readScans()
//   Editor.tsx    makes one EditorEntry per card (entryFromScan / blankEntry / entryFromPricing), looks each scanned card up in
//                 the TCGplayer catalog (matchScan -> applyMatch), and saves the entries that are ready (isReady)
//
// An EditorEntry is one card being confirmed: the form's values, the exact catalog card picked, and where it came from.
import type { CardVersion } from '../types/cards';
import type { Condition, DraftInput, Game, GradingAuthority } from '../types/drafts';
import type { PricingCard } from '../types/publisher';
import type { ScanDetection, ScanResponse, ScannedCard } from '../types/scanner';

//-------------
// Form options
//-------------

export const CONDITIONS: Condition[] = ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged'];
// The card catalog only has English Pokemon cards so far (Pokemon Japan isn't imported yet), so Japanese is Magic only
export const LANGUAGES: Record<Game, string[]> = {
  Pokemon: ['English'],
  Magic: ['English', 'Japanese'],
};
export const GRADING_AUTHORITIES: GradingAuthority[] = ['None', 'PSA', 'BGS', 'CGC'];

// What the number, printing and tcgplayerId go back to when the picked card is cleared
export const NO_VERSION = { cardNumber: '', tcgplayerId: null, printing: 'Normal' } satisfies Partial<DraftInput>;

export const EMPTY_CARD: DraftInput = {
  game: 'Pokemon',
  cardName: '',
  setName: '',
  ...NO_VERSION,
  cardsightId: null,
  condition: 'Near Mint',
  language: 'English',
  gradingAuthority: 'None',
  grade: '',
  certNumber: '',
};

// How a version shows in the number field, e.g. '223/197' or '342 · Borderless'
export function versionLabel(version: CardVersion): string {
  return [version.cardNumber ?? 'No number', version.variant].filter(Boolean).join(' · ');
}

// The printings the card comes in. TCGplayer hasn't priced some cards (e.g. Alpha's Black Lotus), so those get 'Normal'
export function printingsOf(version: CardVersion): string[] {
  return version.printings.length > 0 ? version.printings : ['Normal'];
}

//---------------------------------------------------
// Reading what the backend's scan endpoint answered
//---------------------------------------------------

// CardSight's attributes start with the game, e.g. 'pokemon-holo-rare' or 'mtg-rare'
export function gameOf(attributes: string[] = []): ScannedCard['game'] {
  if (attributes.some((attribute) => attribute.startsWith('pokemon-'))) return 'Pokemon';
  if (attributes.some((attribute) => attribute.startsWith('mtg-'))) return 'Magic';
  return null;
}

// The grading companies the Editor offers, by the names CardSight might use for them
const GRADING_NAMES: Record<string, GradingAuthority> = { PSA: 'PSA', BGS: 'BGS', BECKETT: 'BGS', CGC: 'CGC' };

// The slab details of a detection, or null for a raw card or a slab from a company the Editor does not have
export function gradingOf(grading: ScanDetection['grading']): ScannedCard['grading'] {
  const authority = GRADING_NAMES[(grading?.company?.name ?? '').trim().toUpperCase()];
  if (!authority) return null;
  return { authority, grade: (grading?.grade?.value ?? '').trim(), certNumber: (grading?.certNumber ?? '').trim() };
}

// One detection as a scanned card. A detection CardSight did not recognise still becomes a card (with no id or name),
// so its picture can be shown and its details filled in by hand
export function readDetection(detection: ScanDetection): ScannedCard {
  const card = detection.card ?? {};
  const recognised = detection.identified !== false && Boolean(card.id && card.name);
  return {
    cardsightId: recognised ? (card.id as string) : null,
    game: gameOf(card.attributes),
    cardName: recognised ? (card.name as string) : '',
    setName: recognised ? (card.releaseName ?? '') : '',
    cardNumber: recognised ? (card.number ?? '') : '',
    grading: recognised ? gradingOf(detection.grading) : null,
    ...(detection.thumbnail ? { thumbnail: detection.thumbnail } : {}),
  };
}

// Every card of the scan, in the order the backend sent them (reading order)
export function readScans(response: ScanResponse): ScannedCard[] {
  return (response.detections ?? []).map(readDetection);
}

// The cards the Scanner sent with navigate('/editor', { state: { scans } }). Anything malformed is skipped
export function readScansFromState(state: unknown): ScannedCard[] {
  if (typeof state !== 'object' || state === null || !('scans' in state) || !Array.isArray(state.scans)) return [];
  return (state.scans as unknown[]).filter((scan): scan is ScannedCard => (
    typeof scan === 'object' && scan !== null
    && 'cardName' in scan && typeof scan.cardName === 'string'
    && 'cardsightId' in scan && (scan.cardsightId === null || typeof scan.cardsightId === 'string')
  ));
}

// The card Pricing sent back with navigate('/editor', { state: { pricingCard } }), or null
export function readPricingCard(state: unknown): PricingCard | null {
  if (typeof state !== 'object' || state === null || !('pricingCard' in state)) return null;
  const card = state.pricingCard as PricingCard | null;
  return card && typeof card.cardName === 'string' ? card : null;
}

//-------------------------------
// Matching a scan to the catalog
//-------------------------------

// Lowercase letters and digits only. Sets also drop a code prefix and the word 'Set' ('SWSH07: Evolving Skies', 'Base Set')
const simplify = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

// Card names are compared WITH case: 'Charizard ex' (Scarlet & Violet) and 'Charizard EX' (XY) are different cards.
// Spacing and punctuation are still ignored ('Mr. Mime' = 'Mr Mime')
export const sameCardName = (a: string, b: string) => a.replace(/[^A-Za-z0-9]/g, '') === b.replace(/[^A-Za-z0-9]/g, '');
const simplifySet = (set: string) => simplify(set.slice(set.indexOf(':') + 1).replace(/\bset\b/gi, ''));
const simplifyNumber = (number: string) => simplify(number.split('/')[0] ?? '').replace(/^0+(?=\d)/, '');

// True if the card picked in the form is the one that was scanned, so CardSight's id belongs to it.
// CardSight and TCGplayer write sets and numbers differently ('Base' vs 'Base Set', '4' vs '4/102')
export function matchesScan(card: DraftInput, scan: ScannedCard): boolean {
  if (!scan.cardsightId) return false;
  if (scan.game !== null && scan.game !== card.game) return false;
  if (!sameCardName(card.cardName, scan.cardName)) return false;
  if (scan.setName && card.setName) {
    const picked = simplifySet(card.setName);
    const scanned = simplifySet(scan.setName);
    if (!picked.includes(scanned) && !scanned.includes(picked)) return false;
  }
  return !scan.cardNumber || !card.cardNumber || simplifyNumber(card.cardNumber) === simplifyNumber(scan.cardNumber);
}

// How well a TCGplayer set name fits CardSight's set name: 2 = same once simplified ('Base Set' / 'Base'),
// 1 = one contains the other ('Base Set (Shadowless)' / 'Base'), 0 = no match
export function setScore(catalogSet: string, scannedSet: string): number {
  const catalog = simplifySet(catalogSet);
  const scanned = simplifySet(scannedSet);
  if (!catalog || !scanned) return 0;
  if (catalog === scanned) return 2;
  return catalog.includes(scanned) || scanned.includes(catalog) ? 1 : 0;
}

// What a scan could be matched to in the TCGplayer catalog. Null where it couldn't be decided
export interface ScanMatch {
  game?: Game;                 // Which catalog it was found in, set by findScan. Only differs from the form's when the scan did not say
  cardName: string | null;
  setName: string | null;
  version: CardVersion | null; // Only when exactly one card fits, so the number can be filled in too
  candidates: number; // How many versions fit the name, number and set. Shown when the user has to pick
}

// Fetches JSON from the backend. Editor.tsx passes apiRequest, a test passes a fake
export type GetJson = (url: string) => Promise<unknown>;

/*
 * Matches a scanned card to the TCGplayer catalog, using the same searches the Editor's fields use.
 *   1. Name: the catalog name that equals the scanned one, case included (the fields only accept catalog names)
 *   2. Number: that card's versions whose number equals the scanned one ('4' = '004/102')
 *   3. Set: the set whose name best fits CardSight's. Only filled in when one set fits best
 *
 * @param {ScannedCard} scan What the Scanner sent
 * @param {Game} game Which catalog to search
 * @param {GetJson} get Fetches JSON from the backend
 * @returns {Promise<ScanMatch>} As much of the card as could be decided
 */
export async function matchScan(scan: ScannedCard, game: Game, get: GetJson): Promise<ScanMatch> {
  const none: ScanMatch = { cardName: null, setName: null, version: null, candidates: 0 };

  const names = (await get(`/api/cards/names?${new URLSearchParams({ game, q: scan.cardName })}`)) as string[];
  // The exact name, case included. If the scan's case fits no name, accept a case-insensitive match only when there's
  // just one, so 'Charizard ex' never turns into 'Charizard EX'
  const exact = names.find((name) => sameCardName(name, scan.cardName));
  const ignoringCase = names.filter((name) => simplify(name) === simplify(scan.cardName));
  const cardName = exact ?? (ignoringCase.length === 1 ? ignoringCase[0]! : null);
  if (!cardName) return none;

  // The backend matches number prefixes ('4' also finds '40'), so keep only exact numbers here
  const params = new URLSearchParams({ game, name: cardName });
  const number = (scan.cardNumber.split('/')[0] ?? '').trim();
  if (number) params.set('q', number);
  const versions = ((await get(`/api/cards/versions?${params}`)) as CardVersion[])
    .filter((version) => !number || (version.cardNumber !== null && simplifyNumber(version.cardNumber) === simplifyNumber(number)));
  if (versions.length === 0) return { ...none, cardName };

  // The best fitting set, if exactly one set fits best. With no scanned set, only when every version is in one set
  const sets = [...new Set(versions.map((version) => version.setName))];
  const scored = sets.map((set) => ({ set, score: scan.setName ? setScore(set, scan.setName) : 1 }));
  const best = Math.max(...scored.map((entry) => entry.score));
  const winners = scored.filter((entry) => entry.score === best);
  const setName = best > 0 && winners.length === 1 ? winners[0]!.set : sets.length === 1 ? sets[0]! : null;
  if (!setName) return { ...none, cardName, candidates: versions.length };

  const inSet = versions.filter((version) => version.setName === setName);
  return { cardName, setName, version: inSet.length === 1 ? inSet[0]! : null, candidates: inSet.length };
}

/*
 * matchScan in the catalog the scan says the card is from. When the scan does not say (CardSight's attributes did not name
 * a game), both catalogs are tried in turn and the first that has the card wins.
 */
export async function findScan(scan: ScannedCard, fallback: Game, get: GetJson): Promise<ScanMatch> {
  const games: Game[] = scan.game ? [scan.game] : ['Pokemon', 'Magic'];
  let last: ScanMatch = { cardName: null, setName: null, version: null, candidates: 0 };
  for (const game of games) {
    const match = await matchScan(scan, game, get);
    last = { ...match, game };
    if (match.cardName !== null) return last;
  }
  // Nothing found anywhere: leave the form on the game it was already on
  return scan.game ? last : { ...last, game: fallback };
}

//----------------------
// One card being edited
//----------------------

// Where the lookup of a scanned card in the catalog stands
export type FillState =
  | 'none'         // Typed in by hand, or restored from Pricing: nothing to look up
  | 'matching'     // The lookup is running
  | 'matched'      // The exact card was found and picked
  | 'partial'      // Some of the card was found, the person has to pick the rest
  | 'unmatched'    // Recognised by CardSight but not found in the catalog
  | 'unrecognised';// Cut out of the photo, but CardSight did not recognise it

export interface EditorEntry {
  key: string;
  card: DraftInput;
  picked: CardVersion | null; // The exact catalog card picked in the number field
  scan: ScannedCard | null;
  fill: { state: FillState; note: string };
  edited: boolean;            // The person has changed the card fields, so a slow lookup must never overwrite them
  error: string | null;       // Why the last save of this card failed
}

let keyCounter = 0;
const nextKey = () => `entry-${++keyCounter}`;

export function blankEntry(): EditorEntry {
  return { key: nextKey(), card: { ...EMPTY_CARD }, picked: null, scan: null, fill: { state: 'none', note: '' }, edited: false, error: null };
}

// A card from the scanner. The scan picks the game and the slab details; the exact catalog card is found by matchScan,
// since drafts need TCGplayer's id
export function entryFromScan(scan: ScannedCard): EditorEntry {
  const recognised = scan.cardsightId !== null;
  return {
    key: nextKey(),
    card: {
      ...EMPTY_CARD,
      game: scan.game ?? EMPTY_CARD.game,
      cardName: scan.cardName,
      setName: scan.setName,
      cardNumber: scan.cardNumber,
      cardsightId: scan.cardsightId,
      ...(scan.grading ? { gradingAuthority: scan.grading.authority, grade: scan.grading.grade, certNumber: scan.grading.certNumber } : {}),
    },
    picked: null,
    scan,
    fill: recognised
      ? { state: 'matching', note: 'Finding this card in the catalog…' }
      : { state: 'unrecognised', note: 'This card was found in the photo but not recognised. Enter its details below.' },
    edited: false,
    error: null,
  };
}

// The card Pricing sent back. Its exact catalog card is restored by the Editor, which fetches the versions
export function entryFromPricing(card: PricingCard): EditorEntry {
  return {
    ...blankEntry(),
    card: {
      ...EMPTY_CARD,
      game: card.game,
      cardName: card.cardName,
      setName: card.setName,
      cardNumber: card.cardNumber,
      tcgplayerId: card.tcgplayerId,
      printing: card.printing,
      cardsightId: card.cardsightId,
    },
  };
}

// The entries a visit to the Editor starts with: every scanned card, else the card coming back from Pricing, else one empty form
export function entriesFromState(state: unknown): EditorEntry[] {
  const scans = readScansFromState(state);
  if (scans.length > 0) return scans.map(entryFromScan);
  const back = readPricingCard(state);
  return [back ? entryFromPricing(back) : blankEntry()];
}

//--- changes the person makes. Each returns a new entry and marks it as edited ---

export function setField<K extends keyof DraftInput>(entry: EditorEntry, field: K, value: DraftInput[K]): EditorEntry {
  return { ...entry, card: { ...entry.card, [field]: value }, edited: true, error: null };
}

// The game decides which catalog the other fields search, so changing it starts every card field over
export function changeGame(entry: EditorEntry, game: Game): EditorEntry {
  return {
    ...entry,
    picked: null,
    card: {
      ...entry.card,
      game,
      cardName: '',
      setName: '',
      ...NO_VERSION,
      // e.g. Magic -> Pokemon while Japanese is picked: Pokemon only has English
      language: LANGUAGES[game].includes(entry.card.language) ? entry.card.language : 'English',
    },
    edited: true,
    error: null,
  };
}

// Name, set and number can be picked in any order. Picking or clearing a name or set keeps the other one,
// but the picked number belongs to one exact card, so it's cleared if that card no longer fits
export function pickName(entry: EditorEntry, cardName: string): EditorEntry {
  const stale = entry.picked !== null && entry.picked.cardName !== cardName;
  return { ...entry, picked: stale ? null : entry.picked, card: { ...entry.card, cardName, ...(stale ? NO_VERSION : {}) }, edited: true, error: null };
}

export function pickSet(entry: EditorEntry, setName: string): EditorEntry {
  const stale = entry.picked !== null && entry.picked.setName !== setName;
  return { ...entry, picked: stale ? null : entry.picked, card: { ...entry.card, setName, ...(stale ? NO_VERSION : {}) }, edited: true, error: null };
}

// An exact card also decides the name and set, so picking the number first fills both in
export function pickVersion(entry: EditorEntry, version: CardVersion | null): EditorEntry {
  return {
    ...entry,
    picked: version,
    card: version === null ? { ...entry.card, ...NO_VERSION } : {
      ...entry.card,
      cardName: version.cardName,
      setName: version.setName,
      cardNumber: version.cardNumber ?? '',
      tcgplayerId: version.tcgplayerId,
      printing: printingsOf(version)[0] ?? 'Normal',
    },
    edited: true,
    error: null,
  };
}

// What the catalog lookup found, filled in unless the person has already changed something
export function applyMatch(entry: EditorEntry, match: ScanMatch): EditorEntry {
  if (entry.edited) return entry;
  const { version } = match;
  // Found in the other game's catalog than the form was on, so move the form there (and keep a language that game has)
  if (match.game && match.game !== entry.card.game) {
    entry = {
      ...entry,
      card: { ...entry.card, game: match.game, language: LANGUAGES[match.game].includes(entry.card.language) ? entry.card.language : 'English' },
    };
  }
  if (version) {
    return {
      ...entry,
      picked: version,
      card: {
        ...entry.card,
        cardName: version.cardName,
        setName: version.setName,
        cardNumber: version.cardNumber ?? '',
        tcgplayerId: version.tcgplayerId,
        printing: printingsOf(version)[0] ?? 'Normal',
      },
      fill: { state: 'matched', note: 'Found in the catalog. Check the details below.' },
    };
  }
  if (match.cardName === null) {
    return { ...entry, fill: { state: 'unmatched', note: "This card isn't in the catalog under that name. Search for it below." } };
  }
  const card = { ...entry.card, cardName: match.cardName, ...(match.setName ? { setName: match.setName } : {}) };
  const note = match.candidates > 1
    ? `${match.candidates} printings fit. Pick the exact card number below.`
    : 'Pick the exact card number below.';
  return { ...entry, card, fill: { state: 'partial', note } };
}

// The lookup could not run (the backend was unreachable)
export function matchFailed(entry: EditorEntry, reason: string): EditorEntry {
  return entry.edited ? entry : { ...entry, fill: { state: 'unmatched', note: `Could not look the card up: ${reason}. Search for it below.` } };
}

// The exact catalog card, restored after coming back from Pricing
export function restorePicked(entry: EditorEntry, version: CardVersion, printing: string): EditorEntry {
  if (entry.edited) return entry;
  return {
    ...entry,
    picked: version,
    card: {
      ...entry.card,
      cardName: version.cardName,
      setName: version.setName,
      cardNumber: version.cardNumber ?? '',
      tcgplayerId: version.tcgplayerId,
      // Keep the printing they had chosen, if this card still offers it
      printing: printingsOf(version).includes(printing) ? printing : (printingsOf(version)[0] ?? 'Normal'),
    },
  };
}

//--- reading an entry ---

export const isGraded = (entry: EditorEntry): boolean => entry.card.gradingAuthority !== 'None';

// Strict: nothing can be saved or priced until an exact card is picked, and a graded card needs its grade
export function isReady(entry: EditorEntry): boolean {
  return entry.picked !== null && (!isGraded(entry) || entry.card.grade.trim() !== '');
}

// Half filled in (so leaving asks first). A blank form just goes
export function hasWork(entry: EditorEntry): boolean {
  return entry.picked !== null || entry.card.cardName !== '' || entry.card.setName !== '';
}

// What gets saved and priced. CardSight's id is only kept while the picked card is the scanned one
export function cardToSend(entry: EditorEntry): DraftInput {
  return { ...entry.card, cardsightId: entry.scan && matchesScan(entry.card, entry.scan) ? entry.scan.cardsightId : null };
}

export type StatusTone = 'green' | 'amber' | 'rose' | 'cyan' | 'neutral';

// The label on an entry's header: whether it can be saved, or what is missing
export function statusOf(entry: EditorEntry): { label: string; tone: StatusTone } {
  if (entry.error) return { label: 'Not saved', tone: 'rose' };
  if (entry.fill.state === 'matching' && !entry.edited) return { label: 'Looking up…', tone: 'cyan' };
  if (isReady(entry)) return { label: 'Ready', tone: 'green' };
  if (entry.picked !== null) return { label: 'Needs grade', tone: 'amber' };
  return { label: 'Needs details', tone: 'amber' };
}

// The header of an entry in the list of cards: its name, or a placeholder when nothing is known yet
export function titleOf(entry: EditorEntry, index: number): string {
  return entry.card.cardName || `Card ${index + 1}`;
}

export function subtitleOf(entry: EditorEntry): string {
  const where = [entry.card.setName, entry.picked ? versionLabel(entry.picked) : entry.card.cardNumber].filter(Boolean).join(' · ');
  const graded = isGraded(entry) ? `${entry.card.gradingAuthority} ${entry.card.grade}`.trim() : '';
  return [where, graded].filter(Boolean).join(' · ') || 'Not identified yet';
}
