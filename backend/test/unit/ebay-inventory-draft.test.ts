// api/ebay/inventory-draft.ts: how a card that is only in the inventory (added from Search or Collector, no draft row)
// becomes the draft eBay lists from. Before this, the Publisher showed such a card but eBay said "No draft of this card is waiting".
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { draft_from_inventory, parse_inventory_grade } from '../../src/api/ebay/inventory-draft.ts';
import type { Inventory } from '../../src/api/inventories/inventories.repo.ts';

// Two cards: card 0 added from Search (status 'Draft'), card 1 already published
function inventory(over: Partial<Inventory> = {}): Inventory {
  return {
    id: 1, userId: 7,
    cardId: [100, 200], cardName: ['Charizard ex', 'Pikachu'], setName: ['Obsidian Flames', 'Base Set'],
    cardNumber: ['125/197', ''], printing: ['Holofoil', 'Normal'], cardImage: ['https://img/100.jpg', ''],
    game: ['Pokemon', 'Pokemon'], grade: ['Lightly Played', 'PSA 9'], value: [10, 20],
    status: ['Draft', 'published'], sites: [[], ['TCGplayer']],
    ...over,
  };
}

describe('parse_inventory_grade', () => {
  it('reads a condition', () => {
    assert.deepEqual(parse_inventory_grade('Lightly Played'), { condition: 'Lightly Played', gradingAuthority: null, grade: null });
    assert.deepEqual(parse_inventory_grade('  near mint '), { condition: 'Near Mint', gradingAuthority: null, grade: null });
  });

  it('reads a grading company and grade, the way the Editor writes them', () => {
    assert.deepEqual(parse_inventory_grade('PSA 10'), { condition: 'Near Mint', gradingAuthority: 'PSA', grade: '10' });
    assert.deepEqual(parse_inventory_grade('bgs 9.5'), { condition: 'Near Mint', gradingAuthority: 'BGS', grade: '9.5' });
    assert.deepEqual(parse_inventory_grade('CGC 8'), { condition: 'Near Mint', gradingAuthority: 'CGC', grade: '8' });
  });

  it('falls back to Near Mint for anything the drafts table would refuse', () => {
    for (const odd of ['', null, undefined, 'Mint', 'PSA', 'PSA ', 'SGC 10']) {
      assert.deepEqual(parse_inventory_grade(odd), { condition: 'Near Mint', gradingAuthority: null, grade: null }, String(odd));
    }
  });
});

describe('draft_from_inventory', () => {
  it('makes a draft from a card the inventory calls a draft', () => {
    assert.deepEqual(draft_from_inventory(inventory(), 7, 100, 'Holofoil'), {
      user_id: 7, game: 'Pokemon', card_name: 'Charizard ex', set_name: 'Obsidian Flames', card_number: '125/197',
      printing: 'Holofoil', tcgplayer_id: 100, cardsight_id: null, image_url: 'https://img/100.jpg',
      condition: 'Lightly Played', language: 'English', grading_authority: null, grade: null, cert_number: null,
    });
  });

  it('treats the status case-insensitively, since Search saves "Draft" and Publisher saves "published"', () => {
    assert.ok(draft_from_inventory(inventory({ status: ['draft', 'published'] }), 7, 100, 'Holofoil'));
    assert.ok(draft_from_inventory(inventory({ status: ['DRAFT', 'published'] }), 7, 100, 'Holofoil'));
  });

  it('gives null for a card that is already published', () => {
    assert.equal(draft_from_inventory(inventory(), 7, 200, 'Normal'), null);
  });

  it('matches the printing too: TCGplayer gives every printing of a card the same id', () => {
    assert.equal(draft_from_inventory(inventory(), 7, 100, 'Reverse Holofoil'), null);
  });

  it('gives null for a card that is not in the inventory, or when there is no inventory', () => {
    assert.equal(draft_from_inventory(inventory(), 7, 999, 'Holofoil'), null);
    assert.equal(draft_from_inventory(null, 7, 100, 'Holofoil'), null);
  });

  it('turns empty number and image into null, and keeps graded details', () => {
    const graded = inventory({ cardNumber: ['', ''], cardImage: ['', ''], grade: ['PSA 10', 'PSA 9'] });
    const draft = draft_from_inventory(graded, 7, 100, 'Holofoil');
    assert.equal(draft?.card_number, null);
    assert.equal(draft?.image_url, null);
    assert.equal(draft?.grading_authority, 'PSA');
    assert.equal(draft?.grade, '10');
  });

  it('refuses a game the drafts table would reject', () => {
    assert.equal(draft_from_inventory(inventory({ game: ['Yugioh' as never, 'Pokemon'] }), 7, 100, 'Holofoil'), null);
  });
});
