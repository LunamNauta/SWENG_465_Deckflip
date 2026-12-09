// src/util/scanEntries.ts: reading a scan, finding the scanned card in the catalog, and the rules for a card being confirmed.
// Run with `npm test -w frontend`. Plain node:test, no browser and no React.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyMatch, blankEntry, cardToSend, changeGame, entriesFromState, entryFromPricing, entryFromScan, findScan, gameOf, gradingOf,
  hasWork, isReady, matchFailed, matchScan, matchesScan, pickName, pickSet, pickVersion, readDetection, readPricingCard,
  readScans, readScansFromState, restorePicked, sameCardName, setField, setScore, statusOf, subtitleOf, titleOf, versionLabel,
} from '../src/util/scanEntries.ts';
import type { EditorEntry, GetJson } from '../src/util/scanEntries.ts';

// A catalog card
function version(over: Record<string, unknown> = {}) {
  return {
    tcgplayerId: 1, cardName: 'Charizard', setName: 'Base Set', cardNumber: '4/102', variant: null, rarity: 'Holo Rare',
    printings: ['Holofoil', 'Normal'], imageUrl: 'https://img/1_200w.jpg', fullName: 'Charizard (4/102)', ...over,
  } as never as import('../src/types/cards.ts').CardVersion;
}

const scanOf = (over: Record<string, unknown> = {}) => ({
  cardsightId: 'cs-1', game: 'Pokemon', cardName: 'Charizard', setName: 'Base', cardNumber: '4', grading: null, ...over,
}) as never as import('../src/types/scanner.ts').ScannedCard;

// A fake backend for matchScan: the card names of each game (a plain list means Pokemon), and versions per game and name.
// Records the URLs asked for
function catalog(names: string[] | Record<string, string[]>, versions: Record<string, ReturnType<typeof version>[]>) {
  const byGame: Record<string, string[]> = Array.isArray(names) ? { Pokemon: names } : names;
  const asked: string[] = [];
  const get: GetJson = async (url) => {
    asked.push(url);
    const params = new URLSearchParams(url.split('?')[1]);
    if (url.startsWith('/api/cards/names')) return (byGame[params.get('game') ?? ''] ?? []).filter((n) => n.toLowerCase().includes((params.get('q') ?? '').toLowerCase()));
    if (url.startsWith('/api/cards/versions')) {
      const list = versions[`${params.get('game')}:${params.get('name')}`] ?? [];
      const q = params.get('q');
      return q ? list.filter((v) => (v.cardNumber ?? '').startsWith(q)) : list;
    }
    throw new Error(`unexpected ${url}`);
  };
  return { get, asked };
}

describe('gameOf and gradingOf', () => {
  it('reads the game from the first attribute that names one', () => {
    assert.equal(gameOf(['pokemon-holo-rare']), 'Pokemon');
    assert.equal(gameOf(['mtg-rare']), 'Magic');
    assert.equal(gameOf(['baseball-rookie']), null);
    assert.equal(gameOf(), null);
  });

  it('reads PSA, BGS (also written Beckett) and CGC slabs, whatever the case', () => {
    const slab = (name: string) => ({ company: { name }, grade: { value: ' 9.5 ' }, certNumber: ' 123 ' });
    assert.deepEqual(gradingOf(slab('PSA')), { authority: 'PSA', grade: '9.5', certNumber: '123' });
    assert.equal(gradingOf(slab('bgs'))?.authority, 'BGS');
    assert.equal(gradingOf(slab('Beckett'))?.authority, 'BGS');
    assert.equal(gradingOf(slab('cgc'))?.authority, 'CGC');
  });

  it('gives null for a raw card, or a company the Editor does not have', () => {
    assert.equal(gradingOf(undefined), null);
    assert.equal(gradingOf({ company: { name: 'SGC' } }), null);
    assert.equal(gradingOf({}), null);
  });

  it('copes with a slab missing its grade and certificate', () => {
    assert.deepEqual(gradingOf({ company: { name: 'PSA' } }), { authority: 'PSA', grade: '', certNumber: '' });
  });
});

describe('readDetection and readScans', () => {
  it('turns a recognised detection into a scanned card, with its photo and slab', () => {
    const scan = readDetection({
      identified: true, thumbnail: 'data:image/jpeg;base64,AAA',
      card: { id: 'cs-9', name: 'Pikachu', number: '25', releaseName: 'Base', attributes: ['pokemon-common'] },
      grading: { company: { name: 'PSA' }, grade: { value: '10' }, certNumber: '999' },
    });
    assert.deepEqual(scan, {
      cardsightId: 'cs-9', game: 'Pokemon', cardName: 'Pikachu', setName: 'Base', cardNumber: '25',
      grading: { authority: 'PSA', grade: '10', certNumber: '999' }, thumbnail: 'data:image/jpeg;base64,AAA',
    });
  });

  it('keeps a card CardSight did not recognise, with its photo and nothing else', () => {
    const scan = readDetection({ identified: false, thumbnail: 'data:x', card: {} });
    assert.deepEqual(scan, { cardsightId: null, game: null, cardName: '', setName: '', cardNumber: '', grading: null, thumbnail: 'data:x' });
  });

  it('treats a detection with an id but no name as not recognised, and ignores its slab', () => {
    const scan = readDetection({ card: { id: 'x' }, grading: { company: { name: 'PSA' } } });
    assert.equal(scan.cardsightId, null);
    assert.equal(scan.grading, null);
  });

  it('works when thumbnails are absent and the card is missing its optional fields', () => {
    const scan = readDetection({ card: { id: 'a', name: 'B' } });
    assert.equal('thumbnail' in scan, false);
    assert.deepEqual([scan.setName, scan.cardNumber, scan.game], ['', '', null]);
  });

  it('keeps the backend order and every detection', () => {
    const scans = readScans({ detections: [{ card: { id: '1', name: 'A' } }, { identified: false, card: {} }, { card: { id: '3', name: 'C' } }] });
    assert.deepEqual(scans.map((s) => s.cardName), ['A', '', 'C']);
  });

  it('gives an empty list for a scan with no detections', () => {
    assert.deepEqual(readScans({}), []);
    assert.deepEqual(readScans({ detections: [] }), []);
  });
});

describe('reading router state', () => {
  it('reads the scans the Scanner sent, and skips malformed ones', () => {
    const good = scanOf();
    const state = { scans: [good, null, 5, { cardName: 1 }, { cardName: 'x' }, { ...scanOf({ cardsightId: null }) }] };
    assert.deepEqual(readScansFromState(state), [good, scanOf({ cardsightId: null })]);
  });

  it('gives nothing for state that is not a scan', () => {
    for (const state of [undefined, null, 'x', {}, { scans: 'no' }, { scan: scanOf() }, { scans: {} }]) {
      assert.deepEqual(readScansFromState(state), [], JSON.stringify(state));
    }
  });

  it('reads the card Pricing sent back', () => {
    const card = { game: 'Magic', cardName: 'Island', setName: 'A', cardNumber: '1', printing: 'Normal', tcgplayerId: 5, cardsightId: null };
    assert.deepEqual(readPricingCard({ pricingCard: card }), card);
    assert.equal(readPricingCard({ pricingCard: null }), null);
    assert.equal(readPricingCard({ pricingCard: { nope: 1 } }), null);
    assert.equal(readPricingCard(undefined), null);
  });
});

describe('names, sets and numbers are compared the way the catalog needs', () => {
  it('compares card names with case but not punctuation', () => {
    assert.equal(sameCardName('Mr. Mime', 'Mr Mime'), true);
    assert.equal(sameCardName('Charizard ex', 'Charizard EX'), false);
  });

  it('scores a set name: same, contained, or different', () => {
    assert.equal(setScore('Base Set', 'Base'), 2);
    assert.equal(setScore('SWSH07: Evolving Skies', 'Evolving Skies'), 2);
    assert.equal(setScore('Base Set (Shadowless)', 'Base'), 1);
    assert.equal(setScore('Jungle', 'Base'), 0);
    assert.equal(setScore('', 'Base'), 0);
  });

  it('matchesScan accepts the scanned card in the form, however CardSight wrote the set and number', () => {
    const card = { ...blankEntry().card, cardName: 'Charizard', setName: 'Base Set', cardNumber: '004/102' };
    assert.equal(matchesScan(card, scanOf()), true);
  });

  it('matchesScan rejects another name, set, number or game, and a scan that was not recognised', () => {
    const base = { ...blankEntry().card, cardName: 'Charizard', setName: 'Base Set', cardNumber: '4/102' };
    assert.equal(matchesScan({ ...base, cardName: 'Blastoise' }, scanOf()), false);
    assert.equal(matchesScan({ ...base, setName: 'Jungle' }, scanOf()), false);
    assert.equal(matchesScan({ ...base, cardNumber: '5/102' }, scanOf()), false);
    assert.equal(matchesScan({ ...base, game: 'Magic' }, scanOf()), false);
    assert.equal(matchesScan(base, scanOf({ cardsightId: null })), false);
  });

  it('matchesScan does not insist on a game, set or number the scan did not read', () => {
    const base = { ...blankEntry().card, cardName: 'Charizard', setName: 'Base Set', cardNumber: '4/102' };
    assert.equal(matchesScan(base, scanOf({ game: null, setName: '', cardNumber: '' })), true);
  });
});

describe('matchScan', () => {
  it('finds the exact card when one version fits', async () => {
    const v = version();
    const { get } = catalog(['Charizard'], { 'Pokemon:Charizard': [v, version({ tcgplayerId: 2, setName: 'Jungle', cardNumber: '9/64' })] });
    const match = await matchScan(scanOf(), 'Pokemon', get);
    assert.equal(match.cardName, 'Charizard');
    assert.equal(match.setName, 'Base Set');
    assert.equal(match.version, v);
  });

  it('keeps only exact numbers: scanning 4 does not pick 40', async () => {
    const { get } = catalog(['Charizard'], { 'Pokemon:Charizard': [version({ cardNumber: '40/102' }), version({ tcgplayerId: 3, cardNumber: '4/102' })] });
    const match = await matchScan(scanOf(), 'Pokemon', get);
    assert.equal(match.version?.tcgplayerId, 3);
  });

  it('gives only the name when no version has the number', async () => {
    const { get } = catalog(['Charizard'], { 'Pokemon:Charizard': [version({ cardNumber: '40/102' })] });
    const match = await matchScan(scanOf(), 'Pokemon', get);
    assert.deepEqual([match.cardName, match.setName, match.version], ['Charizard', null, null]);
  });

  it('does not guess between two sets that fit equally, and says how many versions fit', async () => {
    const { get } = catalog(['Charizard'], {
      'Pokemon:Charizard': [version({ tcgplayerId: 1, setName: 'Base Set (Shadowless)' }), version({ tcgplayerId: 2, setName: 'Base Set (Unlimited)' })],
    });
    // Both sets contain 'Base' and neither is a better fit, so nothing is chosen for the person
    const match = await matchScan(scanOf({ setName: 'Base' }), 'Pokemon', get);
    assert.equal(match.cardName, 'Charizard');
    assert.equal(match.setName, null);
    assert.equal(match.version, null);
    assert.equal(match.candidates, 2);
  });

  it('prefers the set that fits best when one does', async () => {
    const { get } = catalog(['Charizard'], {
      'Pokemon:Charizard': [version({ tcgplayerId: 1, setName: 'Base Set' }), version({ tcgplayerId: 2, setName: 'Base Set (Shadowless)' })],
    });
    const match = await matchScan(scanOf({ setName: 'Base' }), 'Pokemon', get);
    assert.equal(match.setName, 'Base Set');
    assert.equal(match.version?.tcgplayerId, 1);
  });

  it('gives the set but not the version when several printings share the number', async () => {
    const { get } = catalog(['Charizard'], {
      'Pokemon:Charizard': [version({ tcgplayerId: 1 }), version({ tcgplayerId: 2, variant: 'Shadowless' })],
    });
    const match = await matchScan(scanOf(), 'Pokemon', get);
    assert.equal(match.setName, 'Base Set');
    assert.equal(match.version, null);
    assert.equal(match.candidates, 2);
  });

  it('never turns "Charizard ex" into "Charizard EX"', async () => {
    const { get } = catalog(['Charizard EX', 'Charizard ex'], { 'Pokemon:Charizard ex': [version({ cardName: 'Charizard ex' })] });
    const match = await matchScan(scanOf({ cardName: 'Charizard ex' }), 'Pokemon', get);
    assert.equal(match.cardName, 'Charizard ex');
  });

  it('accepts a different case only when it is the single such name', async () => {
    const one = catalog(['CHARIZARD'], { 'Pokemon:CHARIZARD': [version({ cardName: 'CHARIZARD' })] });
    assert.equal((await matchScan(scanOf({ cardName: 'charizard' }), 'Pokemon', one.get)).cardName, 'CHARIZARD');
    const two = catalog(['CHARIZARD', 'Charizard'], {});
    // 'charizard' equals neither exactly; both fit ignoring case, so it is ambiguous
    assert.equal((await matchScan(scanOf({ cardName: 'charizard' }), 'Pokemon', two.get)).cardName, null);
  });

  it('finds nothing when the catalog has no such name', async () => {
    const { get } = catalog(['Pikachu'], {});
    assert.deepEqual(await matchScan(scanOf(), 'Pokemon', get), { cardName: null, setName: null, version: null, candidates: 0 });
  });

  it('lets a failed request through', async () => {
    await assert.rejects(matchScan(scanOf(), 'Pokemon', async () => { throw new Error('offline'); }), /offline/);
  });
});

describe('findScan', () => {
  it('searches only the game the scan names', async () => {
    const { get, asked } = catalog(['Charizard'], { 'Pokemon:Charizard': [version()] });
    const match = await findScan(scanOf(), 'Magic', get);
    assert.equal(match.game, 'Pokemon');
    assert.ok(asked.every((url) => url.includes('game=Pokemon')));
  });

  it('tries Pokemon then Magic when the scan does not say, and reports where it was found', async () => {
    const { get } = catalog({ Magic: ['Island'] }, { 'Magic:Island': [version({ cardName: 'Island', setName: 'Alpha', cardNumber: '295' })] });
    const match = await findScan(scanOf({ game: null, cardName: 'Island', setName: 'Alpha', cardNumber: '295' }), 'Pokemon', get);
    assert.equal(match.game, 'Magic');
    assert.equal(match.cardName, 'Island');
  });

  it('keeps the form on its game when nothing is found and the scan did not say', async () => {
    const { get } = catalog([], {});
    assert.equal((await findScan(scanOf({ game: null }), 'Magic', get)).game, 'Magic');
  });
});

describe('making entries', () => {
  it('gives each entry its own key', () => {
    const keys = new Set([blankEntry(), blankEntry(), entryFromScan(scanOf())].map((e) => e.key));
    assert.equal(keys.size, 3);
  });

  it('starts a recognised scan matching, filled in with what CardSight read', () => {
    const entry = entryFromScan(scanOf({ cardNumber: '4/102' }));
    assert.equal(entry.fill.state, 'matching');
    assert.deepEqual([entry.card.game, entry.card.cardName, entry.card.setName, entry.card.cardNumber, entry.card.cardsightId], ['Pokemon', 'Charizard', 'Base', '4/102', 'cs-1']);
    assert.equal(entry.picked, null);
  });

  it('starts an unrecognised card empty, ready to fill in by hand, with its photo kept', () => {
    const entry = entryFromScan(scanOf({ cardsightId: null, cardName: '', setName: '', cardNumber: '', game: null, thumbnail: 'data:x' }));
    assert.equal(entry.fill.state, 'unrecognised');
    assert.equal(entry.card.cardName, '');
    assert.equal(entry.card.game, 'Pokemon');
    assert.equal(entry.scan?.thumbnail, 'data:x');
  });

  it('fills a slab\'s grading in', () => {
    const entry = entryFromScan(scanOf({ grading: { authority: 'PSA', grade: '10', certNumber: '77' } }));
    assert.deepEqual([entry.card.gradingAuthority, entry.card.grade, entry.card.certNumber], ['PSA', '10', '77']);
  });

  it('restores the card coming back from Pricing', () => {
    const entry = entryFromPricing({ game: 'Magic', cardName: 'Island', setName: 'Alpha', cardNumber: '295', printing: 'Normal', tcgplayerId: 5, cardsightId: 'z' });
    assert.deepEqual([entry.card.game, entry.card.cardName, entry.card.tcgplayerId, entry.fill.state], ['Magic', 'Island', 5, 'none']);
  });

  it('builds the entries a visit starts with: scans first, then Pricing, then one empty form', () => {
    assert.equal(entriesFromState({ scans: [scanOf(), scanOf({ cardName: 'B' })] }).length, 2);
    assert.equal(entriesFromState({ pricingCard: { game: 'Magic', cardName: 'Island', setName: '', cardNumber: '', printing: 'Normal', tcgplayerId: 1, cardsightId: null } })[0]?.card.cardName, 'Island');
    const empty = entriesFromState(undefined);
    assert.equal(empty.length, 1);
    assert.equal(empty[0]?.card.cardName, '');
  });
});

describe('changes the person makes', () => {
  const picked = (): EditorEntry => ({ ...entryFromScan(scanOf()), picked: version(), card: { ...entryFromScan(scanOf()).card, cardName: 'Charizard', setName: 'Base Set', cardNumber: '4/102', tcgplayerId: 1 } });

  it('mark the card as edited and clear an old save error', () => {
    const entry = { ...blankEntry(), error: 'boom' };
    const next = setField(entry, 'condition', 'Damaged');
    assert.deepEqual([next.card.condition, next.edited, next.error], ['Damaged', true, null]);
    assert.equal(entry.edited, false, 'the original is not changed');
  });

  it('picking another name drops the exact card, and the same name keeps it', () => {
    assert.equal(pickName(picked(), 'Blastoise').picked, null);
    assert.equal(pickName(picked(), 'Blastoise').card.tcgplayerId, null);
    assert.notEqual(pickName(picked(), 'Charizard').picked, null);
  });

  it('picking another set drops the exact card, and the same set keeps it', () => {
    assert.equal(pickSet(picked(), 'Jungle').picked, null);
    assert.notEqual(pickSet(picked(), 'Base Set').picked, null);
  });

  it('picking a number fills in name, set, number, id and the first printing', () => {
    const next = pickVersion(blankEntry(), version());
    assert.deepEqual([next.card.cardName, next.card.setName, next.card.cardNumber, next.card.tcgplayerId, next.card.printing], ['Charizard', 'Base Set', '4/102', 1, 'Holofoil']);
    assert.equal(next.picked?.tcgplayerId, 1);
  });

  it('defaults to Normal when TCGplayer has no printings, and clearing the number keeps name and set', () => {
    assert.equal(pickVersion(blankEntry(), version({ printings: [] })).card.printing, 'Normal');
    const cleared = pickVersion(picked(), null);
    assert.deepEqual([cleared.picked, cleared.card.tcgplayerId, cleared.card.cardName], [null, null, 'Charizard']);
  });

  it('changing the game starts the card fields over and fixes an impossible language', () => {
    const entry = setField(picked(), 'language', 'Japanese');
    const magic = changeGame({ ...entry, card: { ...entry.card, game: 'Magic' } }, 'Pokemon');
    assert.deepEqual([magic.card.game, magic.card.cardName, magic.card.setName, magic.picked, magic.card.language], ['Pokemon', '', '', null, 'English']);
    const keep = changeGame(setField(blankEntry(), 'language', 'Japanese'), 'Magic');
    assert.equal(keep.card.language, 'Japanese');
  });
});

describe('applyMatch', () => {
  const found = (over: Record<string, unknown> = {}) => ({ cardName: 'Charizard', setName: 'Base Set', version: version(), candidates: 1, ...over });

  it('picks the exact card when the lookup found one', () => {
    const next = applyMatch(entryFromScan(scanOf()), found());
    assert.equal(next.fill.state, 'matched');
    assert.equal(next.picked?.tcgplayerId, 1);
    assert.deepEqual([next.card.cardName, next.card.setName, next.card.cardNumber, next.card.tcgplayerId], ['Charizard', 'Base Set', '4/102', 1]);
    assert.equal(next.edited, false, 'a lookup is not an edit');
    assert.ok(isReady(next));
  });

  it('keeps what the person already changed', () => {
    const edited = setField(entryFromScan(scanOf()), 'condition', 'Damaged');
    assert.equal(applyMatch(edited, found()), edited);
    assert.equal(matchFailed(edited, 'offline'), edited);
  });

  it('fills in name and set and asks for the number when more than one printing fits', () => {
    const next = applyMatch(entryFromScan(scanOf()), found({ version: null, candidates: 3 }));
    assert.equal(next.fill.state, 'partial');
    assert.match(next.fill.note, /3 printings/);
    assert.equal(next.picked, null);
    assert.equal(next.card.setName, 'Base Set');
  });

  it('only fills in the name when the set was not decided', () => {
    const entry = entryFromScan(scanOf({ setName: 'Weird' }));
    const next = applyMatch(entry, found({ setName: null, version: null, candidates: 0 }));
    assert.equal(next.card.setName, 'Weird');
    assert.equal(next.fill.state, 'partial');
  });

  it('says the card is not in the catalog when even the name is not', () => {
    const next = applyMatch(entryFromScan(scanOf()), { cardName: null, setName: null, version: null, candidates: 0 });
    assert.equal(next.fill.state, 'unmatched');
    assert.equal(next.card.cardName, 'Charizard', 'what CardSight read stays, to search from');
  });

  it('moves the form to the game the card was found in', () => {
    const onMagic = setField(blankEntry(), 'language', 'Japanese');
    const entry = { ...onMagic, edited: false, card: { ...onMagic.card, game: 'Magic' as const } };
    const next = applyMatch(entry, { game: 'Pokemon', cardName: 'X', setName: 'Y', version: version({ cardName: 'X', setName: 'Y' }), candidates: 1 });
    assert.deepEqual([next.card.game, next.card.language], ['Pokemon', 'English']);
  });

  it('reports a failed lookup', () => {
    const next = matchFailed(entryFromScan(scanOf()), 'offline');
    assert.equal(next.fill.state, 'unmatched');
    assert.match(next.fill.note, /offline/);
  });

  it('restores the exact card after Pricing, keeping the chosen printing when it still exists', () => {
    const entry = entryFromPricing({ game: 'Pokemon', cardName: 'Charizard', setName: 'Base Set', cardNumber: '4/102', printing: 'Normal', tcgplayerId: 1, cardsightId: null });
    assert.equal(restorePicked(entry, version(), 'Normal').card.printing, 'Normal');
    assert.equal(restorePicked(entry, version(), 'Gone').card.printing, 'Holofoil');
    assert.equal(restorePicked(setField(entry, 'condition', 'Damaged'), version(), 'Normal').picked, null, 'not over an edit');
  });
});

describe('ready, status and what is sent', () => {
  const ready = () => applyMatch(entryFromScan(scanOf()), { cardName: 'Charizard', setName: 'Base Set', version: version(), candidates: 1 });

  it('is ready once an exact card is picked', () => {
    assert.equal(isReady(blankEntry()), false);
    assert.equal(isReady(ready()), true);
  });

  it('needs a grade on a graded card', () => {
    const graded = setField(ready(), 'gradingAuthority', 'PSA');
    assert.equal(isReady(graded), false);
    assert.equal(isReady(setField(graded, 'grade', '  ')), false);
    assert.equal(isReady(setField(graded, 'grade', '9')), true);
  });

  it('labels each state', () => {
    assert.deepEqual(statusOf(entryFromScan(scanOf())), { label: 'Looking up…', tone: 'cyan' });
    assert.deepEqual(statusOf(ready()), { label: 'Ready', tone: 'green' });
    assert.deepEqual(statusOf(blankEntry()), { label: 'Needs details', tone: 'amber' });
    assert.deepEqual(statusOf(setField(ready(), 'gradingAuthority', 'PSA')), { label: 'Needs grade', tone: 'amber' });
    assert.deepEqual(statusOf({ ...ready(), error: 'x' }), { label: 'Not saved', tone: 'rose' });
  });

  it('stops saying "looking up" once the person starts typing', () => {
    assert.notEqual(statusOf(setField(entryFromScan(scanOf()), 'condition', 'Damaged')).label, 'Looking up…');
  });

  it('sends CardSight\'s id only while the picked card is the scanned one', () => {
    assert.equal(cardToSend(ready()).cardsightId, 'cs-1');
    assert.equal(cardToSend(pickName(ready(), 'Blastoise')).cardsightId, null);
    assert.equal(cardToSend({ ...blankEntry() }).cardsightId, null);
  });

  it('knows when there is something to lose', () => {
    assert.equal(hasWork(blankEntry()), false);
    assert.equal(hasWork(setField(blankEntry(), 'cardName', 'x')), true);
    assert.equal(hasWork(ready()), true);
  });

  it('titles and describes a card in the list', () => {
    assert.equal(titleOf(blankEntry(), 2), 'Card 3');
    assert.equal(titleOf(ready(), 0), 'Charizard');
    assert.equal(subtitleOf(blankEntry()), 'Not identified yet');
    assert.equal(subtitleOf(ready()), 'Base Set · 4/102');
    assert.equal(subtitleOf(setField(setField(ready(), 'gradingAuthority', 'PSA'), 'grade', '10')), 'Base Set · 4/102 · PSA 10');
    assert.equal(versionLabel(version({ cardNumber: null, variant: 'Alpha' })), 'No number · Alpha');
  });
});
