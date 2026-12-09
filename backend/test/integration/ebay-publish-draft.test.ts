// The Publisher lists the inventory's draft cards, but eBay lists from the drafts table. Cards added from Search or Collector
// are in the inventory alone. This checks, against the real SQL, that eBay makes the draft instead of refusing them,
// and still refuses a card that is really live on eBay.
import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import { use_test_database } from '../helpers/db.ts';

const db = await use_test_database();
const service = await import('../../src/api/ebay/ebay.service.ts');
after(() => db.close());

let user: number, other: number;

// One inventory row for a user, like Search's "Add" button leaves it: status 'Draft' and no drafts row
async function add_to_inventory(userId: number, card: { id: number; name: string; printing: string; grade?: string; status?: string }) {
  await db.query(
    `INSERT INTO inventories (user_id, card_id, card_name, set_name, card_number, printing, card_image, game, grade, price, card_status, sites)
     VALUES ($1, $2::int[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::numeric[], $11::text[], $12::text[])`,
    [userId, [card.id], [card.name], ['Obsidian Flames'], ['125/197'], [card.printing], ['https://img/x.jpg'], ['Pokemon'],
      [card.grade ?? 'Near Mint'], [null], [card.status ?? 'Draft'], ['[]']],
  );
}
const drafts_of = (userId: number) => db.query<{ id: number; card_name: string; condition: string }>('SELECT id, card_name, condition FROM drafts WHERE user_id = $1 ORDER BY id', [userId]);

async function code_of(promise: Promise<unknown>): Promise<string> {
  try { await promise; } catch (err) { assert.ok(err instanceof service.EbayServiceError, String(err)); return err.code; }
  assert.fail('expected an EbayServiceError');
}

beforeEach(async () => {
  await db.reset_data();
  user = await db.make_user('seller');
  other = await db.make_user('other');
});

describe('listing a card that is only in the inventory', () => {
  it('makes its draft when publishing, with the condition the inventory has', async () => {
    await add_to_inventory(user, { id: 100, name: 'Charizard ex', printing: 'Holofoil', grade: 'Lightly Played' });
    const draft = await service.listable_draft(user, 100, 'Holofoil', true);

    assert.ok(draft.id > 0);
    assert.equal(draft.condition, 'Lightly Played');
    assert.deepEqual((await drafts_of(user)).map((row) => row.card_name), ['Charizard ex']);
  });

  it('does not make a second draft the next time: the first one is found', async () => {
    await add_to_inventory(user, { id: 100, name: 'Charizard ex', printing: 'Holofoil' });
    const first = await service.listable_draft(user, 100, 'Holofoil', true);
    const second = await service.listable_draft(user, 100, 'Holofoil', true);

    assert.equal(second.id, first.id);
    assert.equal((await drafts_of(user)).length, 1);
  });

  it('only previews, without saving anything, when it is a preview', async () => {
    await add_to_inventory(user, { id: 100, name: 'Charizard ex', printing: 'Holofoil' });
    const preview = await service.preview_listing(user, 100, 'Holofoil');

    assert.match(preview.title, /Charizard ex/);
    assert.equal((await drafts_of(user)).length, 0);
  });

  it('uses an existing draft (made in the Editor) instead of the inventory card', async () => {
    await add_to_inventory(user, { id: 100, name: 'Charizard ex', printing: 'Holofoil', grade: 'Near Mint' });
    const rows = await db.query<{ id: number }>(
      `INSERT INTO drafts (user_id, game, card_name, set_name, card_number, printing, tcgplayer_id, condition)
       VALUES ($1, 'Pokemon', 'Charizard ex', 'Obsidian Flames', '125/197', 'Holofoil', 100, 'Heavily Played') RETURNING id`, [user]);

    const draft = await service.listable_draft(user, 100, 'Holofoil', true);
    assert.equal(draft.id, rows[0]!.id);
    assert.equal(draft.condition, 'Heavily Played');
    assert.equal((await drafts_of(user)).length, 1);
  });
});

describe('still refusing what is not listable', () => {
  it('refuses a card whose only draft is already live on eBay, and does not make another', async () => {
    await add_to_inventory(user, { id: 100, name: 'Charizard ex', printing: 'Holofoil' });
    const draft = await service.listable_draft(user, 100, 'Holofoil', true);
    await db.query(
      `INSERT INTO ebay_listings (user_id, draft_id, tcgplayer_id, printing, card_name, sku, title, price, environment, status)
       VALUES ($1, $2, 100, 'Holofoil', 'Charizard ex', $3, 'Charizard ex', 10, 'sandbox', 'published')`, [user, draft.id, `DF${draft.id}`]);

    assert.equal(await code_of(service.listable_draft(user, 100, 'Holofoil', true)), 'ebay_no_draft');
    assert.equal((await drafts_of(user)).length, 1);
  });

  it('refuses a card that is not in the inventory', async () => {
    assert.equal(await code_of(service.listable_draft(user, 100, 'Holofoil', true)), 'ebay_no_draft');
    assert.equal((await drafts_of(user)).length, 0);
  });

  it('refuses a card the inventory already calls published', async () => {
    await add_to_inventory(user, { id: 100, name: 'Charizard ex', printing: 'Holofoil', status: 'published' });
    assert.equal(await code_of(service.listable_draft(user, 100, 'Holofoil', true)), 'ebay_no_draft');
  });

  it("never uses another user's inventory", async () => {
    await add_to_inventory(other, { id: 100, name: 'Charizard ex', printing: 'Holofoil' });
    assert.equal(await code_of(service.listable_draft(user, 100, 'Holofoil', true)), 'ebay_no_draft');
    assert.equal((await drafts_of(user)).length, 0);
    assert.equal((await drafts_of(other)).length, 0);
  });
});
