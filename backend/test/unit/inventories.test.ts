// api/inventories/inventories.controller.ts: POST /api/inventory makes a user's one inventory. A second call used to make
// a second inventory row, which split the user's cards between the two. Now it answers 409 and makes nothing
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { answered, fake_req, fake_res } from '../helpers/http.ts';
import { mock_src, quiet_app } from '../helpers/mocks.ts';

await quiet_app();

// The inventories table: one row per user, which is what the controller has to keep true
const rows = new Map<number, { id: number; userId: number; cardId: number[] }>();
let created = 0;

mock_src('api/inventories/inventories.repo.ts', {
  db_get_inventory_by_user_id: async (userId: number) => rows.get(userId) ?? null,
  db_create_inventory: async (userId: number, cardId: number[]) => {
    created++;
    const row = { id: created, userId, cardId };
    rows.set(userId, row);
    return row;
  },
  db_get_inventories: async () => [...rows.values()],
  db_add_card_to_inventory: async () => null,
  db_update_card: async () => null,
  db_rmv_card_from_inventory: async () => null,
});
mock_src('api/drafts/drafts.repo.ts', { db_delete_unlisted_draft_for_card: async () => null });

const { post_inventories } = await import('../../src/api/inventories/inventories.controller.ts');

// A whole card, as the Editor, Search and Collector send it
const CARD = {
  cardId: 42382, cardName: 'Charizard', setName: 'Base Set', cardNumber: '004/102', printing: 'Holofoil',
  cardImage: 'https://img/42382.jpg', game: 'Pokemon', grade: 'Near Mint', price: null, cardStatus: 'draft', sites: [],
};

async function create(userId: number, body: unknown = CARD) {
  const res = fake_res({ userId });
  await post_inventories(fake_req({ body }) as never, res as never);
  return answered(res);
}

describe('POST /api/inventory', () => {
  beforeEach(() => {
    rows.clear();
    created = 0;
  });

  it('creates the inventory with the card for a user who has none', async () => {
    const { status, body } = await create(7);
    assert.equal(status, 201);
    assert.deepEqual((body as { cardId: number[] }).cardId, [42382]);
    assert.equal(created, 1);
  });

  it('answers 409 and makes nothing when the user already has an inventory', async () => {
    await create(7);
    const second = await create(7);
    assert.equal(second.status, 409);
    assert.match((second.body as { error: string }).error, /already have an inventory/);
    assert.equal(created, 1, 'no second inventory row');
  });

  it("isn't stopped by another user's inventory", async () => {
    await create(7);
    const other = await create(8);
    assert.equal(other.status, 201);
    assert.equal(created, 2);
  });

  it('still checks the card first, before looking for an inventory', async () => {
    await create(7);
    const { status } = await create(7, { ...CARD, cardId: 'not a number' });
    assert.equal(status, 400);
  });
});
