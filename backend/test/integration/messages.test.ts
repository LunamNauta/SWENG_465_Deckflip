// The chat between a buyer and a seller, against a real database: finding the negotiation a message belongs to
// through a chain of counter-offers, unread counts, and the rate limit's time window.
import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import { use_test_database } from '../helpers/db.ts';

const db = await use_test_database();
const messages = await import('../../src/api/messages/messages.service.ts');
const offers = await import('../../src/api/offers/offers.service.ts');
after(() => db.close());

let seller: number, buyer: number, stranger: number, first: number, newest: number;

beforeEach(async () => {
  await db.reset_data();
  seller = await db.make_user('seller');
  buyer = await db.make_user('buyer');
  stranger = await db.make_user('stranger');
  await db.publish_card(seller, { tcgplayerId: 100, printing: 'Holofoil', cardName: 'Charizard ex', price: 50 });
  // offer 1 (buyer) -> 2 (seller counter) -> 3 (buyer counter)
  const a = await offers.make_offer(buyer, { sellerUsername: 'seller', tcgplayerId: 100, printing: 'Holofoil', amount: 30, note: null });
  const b = await offers.counter_offer(seller, a.id, 45, null);
  const c = await offers.counter_offer(buyer, b.id, 40, null);
  first = a.id;
  newest = c.id;
});

async function status_of(promise: Promise<unknown>): Promise<number> {
  try { await promise; } catch (err) { assert.ok(err instanceof messages.MessageError, String(err)); return err.status; }
  assert.fail('expected a MessageError');
}

describe('the chat of a negotiation', () => {
  it('is one chat from the first offer to the newest counter, stored against the first offer', async () => {
    await messages.send_message(buyer, first, 'text', 'sent while looking at the first offer');
    await messages.send_message(seller, newest, 'text', 'sent from the newest');
    await messages.send_message(buyer, 2, 'address', '1 Main St');
    const stored = await db.query<{ offer_id: number }>('SELECT offer_id FROM order_messages');
    assert.deepEqual(stored.map((r) => r.offer_id), [first, first, first]);
    for (const offerId of [1, 2, 3]) {
      const chat = await messages.list_messages(buyer, offerId);
      assert.deepEqual(chat.map((m) => [m.sender, m.kind]), [['buyer', 'text'], ['seller', 'text'], ['buyer', 'address']], `offer ${offerId}`);
    }
  });

  it('is shut to everyone else, and to offers that do not exist', async () => {
    await messages.send_message(buyer, newest, 'text', 'private');
    assert.equal(await status_of(messages.list_messages(stranger, newest)), 404);
    assert.equal(await status_of(messages.send_message(stranger, newest, 'text', 'hi')), 404);
    assert.equal(await status_of(messages.list_messages(buyer, 9999)), 404);
    assert.equal((await db.query('SELECT 1 FROM order_messages')).length, 1);
  });

  it('keeps another negotiation\'s messages out', async () => {
    const other = await db.make_user('other');
    await db.publish_card(other, { tcgplayerId: 200, printing: 'Normal', cardName: 'Pikachu', price: 5 });
    const theirs = await offers.make_offer(buyer, { sellerUsername: 'other', tcgplayerId: 200, printing: 'Normal', amount: 4, note: null });
    await messages.send_message(buyer, theirs.id, 'text', 'about pikachu');
    await messages.send_message(buyer, newest, 'text', 'about charizard');
    assert.deepEqual((await messages.list_messages(buyer, newest)).map((m) => m.body), ['about charizard']);
    assert.deepEqual((await messages.list_messages(buyer, theirs.id)).map((m) => m.body), ['about pikachu']);
  });
});

describe('unread and read', () => {
  // Sending a message reads the chat for the sender, which marks the other person's messages read. So an unread
  // count is set up with plain inserts here, the way a message arrives while the other person is away
  const say = (senderId: number, body: string) => db.query('INSERT INTO order_messages (offer_id, sender_id, body) VALUES ($1, $2, $3)', [first, senderId, body]);

  it('counts what the other person sent, and reading the chat clears it', async () => {
    await say(seller, 'one');
    await say(seller, 'two');
    await say(buyer, 'mine');
    const unread = async (who: number, side: 'buyer' | 'seller') => (await offers.list_negotiations(who, side))[0]!.unreadMessages;
    assert.equal(await unread(buyer, 'buyer'), 2);
    assert.equal(await unread(seller, 'seller'), 1);

    await messages.list_messages(buyer, newest);
    assert.equal(await unread(buyer, 'buyer'), 0);
    assert.equal(await unread(seller, 'seller'), 1, 'the seller has not read the buyer\'s message yet');
    const rows = await db.query<{ body: string; read_at: Date | null }>('SELECT body, read_at FROM order_messages ORDER BY id');
    assert.deepEqual(rows.map((r) => [r.body, r.read_at !== null]), [['one', true], ['two', true], ['mine', false]]);
  });

  it('sending a message counts as reading the chat', async () => {
    await say(seller, 'question');
    await messages.send_message(buyer, newest, 'text', 'answer');
    assert.equal((await offers.list_negotiations(buyer, 'buyer'))[0]!.unreadMessages, 0);
  });
});

describe('the rate limit', () => {
  it('stops the 21st message in five minutes, counting every chat, and only the sender', async () => {
    for (let i = 0; i < 20; i++) await messages.send_message(buyer, newest, 'text', `m${i}`);
    assert.equal(await status_of(messages.send_message(buyer, newest, 'text', 'too many')), 429);
    await messages.send_message(seller, newest, 'text', 'the seller is not limited by the buyer');
    assert.equal((await db.query('SELECT 1 FROM order_messages')).length, 21);
  });

  it('forgets messages older than five minutes', async () => {
    for (let i = 0; i < 20; i++) await messages.send_message(buyer, newest, 'text', `m${i}`);
    await db.query("UPDATE order_messages SET created_at = now() - interval '301 seconds'");
    await messages.send_message(buyer, newest, 'text', 'allowed again');
    await db.query("UPDATE order_messages SET created_at = now() - interval '299 seconds' WHERE id <= 5");
    assert.equal((await db.query('SELECT 1 FROM order_messages')).length, 21);
  });
});

describe('message length', () => {
  it('stores exactly 1500 characters, including accented and emoji text', async () => {
    await messages.send_message(buyer, newest, 'text', 'é'.repeat(1500));
    await messages.send_message(buyer, newest, 'text', '🙂'.repeat(750));
    const rows = await db.query<{ n: number }>('SELECT char_length(body) AS n FROM order_messages ORDER BY id');
    assert.deepEqual(rows.map((r) => r.n), [1500, 750]);
  });
});
