// A display name (and profile picture) shows wherever other people see a seller or buyer: the Sellers page, the storefront, the
// card search, offers and the chat. Against a real database, so the SQL that adds them is checked. The username still identifies
// the person (the storefront address, who an offer is with), so it is always there next to the display name.
import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import { fake_req, fake_res } from '../helpers/http.ts';
import { use_test_database } from '../helpers/db.ts';

const db = await use_test_database();
const storefronts = await import('../../src/api/storefronts/storefronts.controller.ts');
const offers = await import('../../src/api/offers/offers.service.ts');
const messages = await import('../../src/api/messages/messages.service.ts');
after(() => db.close());

let seller: number, buyer: number;
const CARD = { tcgplayerId: 100, printing: 'Holofoil' };

async function get(handler: (req: never, res: never) => unknown, init: { params?: Record<string, string>; query?: Record<string, string> } = {}) {
  const res = fake_res();
  await handler(fake_req(init) as never, res as never);
  return res;
}

beforeEach(async () => {
  await db.reset_data();
  seller = await db.make_user('seller');
  buyer = await db.make_user('buyer');
  await db.publish_card(seller, { ...CARD, cardName: 'Charizard ex', price: 50 });
});

describe('a seller with a display name and a picture', () => {
  beforeEach(async () => {
    await db.query(
      "UPDATE users SET display_name = 'Charizard Cove', avatar = $2, avatar_type = 'image/jpeg', avatar_updated_at = now() WHERE id = $1",
      [seller, Buffer.from([0xff, 0xd8, 0xff, 0xe0])],
    );
  });

  it('shows on the Sellers page, with the username that makes the link', async () => {
    const { sellers } = (await get(storefronts.get_sellers)).body as { sellers: { username: string; displayName: string | null; avatarUrl: string | null }[] };
    assert.equal(sellers[0]!.username, 'seller');
    assert.equal(sellers[0]!.displayName, 'Charizard Cove');
    assert.match(sellers[0]!.avatarUrl!, new RegExp(`^/api/users/${seller}/avatar\\?v=\\d+$`));
  });

  it('shows on the storefront, which is still found by username, not by display name', async () => {
    const found = (await get(storefronts.get_storefront, { params: { username: 'seller' } })).body as { username: string; displayName: string | null; avatarUrl: string | null };
    assert.deepEqual([found.username, found.displayName], ['seller', 'Charizard Cove']);
    assert.match(found.avatarUrl!, /^\/api\/users\/\d+\/avatar\?v=\d+$/);
    assert.equal((await get(storefronts.get_storefront, { params: { username: 'Charizard Cove' } })).statusCode, 404);
  });

  it('shows on the card search', async () => {
    const found = (await get(storefronts.search_cards, { query: { q: 'charizard' } })).body as { cards: { seller: string; sellerDisplayName: string | null }[] };
    assert.deepEqual([found.cards[0]!.seller, found.cards[0]!.sellerDisplayName], ['seller', 'Charizard Cove']);
  });

  it('shows to the buyer on an offer, and to the seller on the same one', async () => {
    await offers.make_offer(buyer, { sellerUsername: 'seller', ...CARD, amount: 40, note: null });
    const sent = (await offers.list_negotiations(buyer, 'buyer'))[0]!;
    assert.deepEqual([sent.seller, sent.sellerDisplayName, sent.buyer, sent.buyerDisplayName], ['seller', 'Charizard Cove', 'buyer', null]);
    const received = (await offers.list_negotiations(seller, 'seller'))[0]!;
    assert.equal(received.sellerDisplayName, 'Charizard Cove');
  });

  it('shows in the chat next to the message they sent', async () => {
    const made = await offers.make_offer(buyer, { sellerUsername: 'seller', ...CARD, amount: 40, note: null });
    const chat = await messages.send_message(seller, made.id, 'text', 'Thanks, shipping Monday');
    assert.deepEqual([chat[0]!.sender, chat[0]!.senderDisplayName], ['seller', 'Charizard Cove']);
  });
});

describe('a seller with neither', () => {
  it('has null for both, so the screens fall back to the username and initials', async () => {
    const found = (await get(storefronts.get_storefront, { params: { username: 'seller' } })).body as { displayName: string | null; avatarUrl: string | null };
    assert.deepEqual([found.displayName, found.avatarUrl], [null, null]);
    const { sellers } = (await get(storefronts.get_sellers)).body as { sellers: { displayName: string | null; avatarUrl: string | null }[] };
    assert.deepEqual([sellers[0]!.displayName, sellers[0]!.avatarUrl], [null, null]);
  });
});

describe('what a change to the display name does', () => {
  it('shows at once on existing offers, because offers keep user ids, not names', async () => {
    const made = await offers.make_offer(buyer, { sellerUsername: 'seller', ...CARD, amount: 40, note: null });
    assert.equal((await offers.list_negotiations(buyer, 'buyer'))[0]!.sellerDisplayName, null);
    await db.query("UPDATE users SET display_name = 'New Name' WHERE id = $1", [seller]);
    const after = (await offers.list_negotiations(buyer, 'buyer'))[0]!;
    assert.equal(after.id, made.id);
    assert.equal(after.sellerDisplayName, 'New Name');
  });
});
