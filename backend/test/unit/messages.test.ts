// api/messages: the chat between a buyer and a seller. Only those two can read or write it; it is shared across
// the counter-offers of one negotiation; sending is rate-limited; reading marks the other person's messages read.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { answered, fake_req, fake_res } from '../helpers/http.ts';
import { mock_src, quiet_app } from '../helpers/mocks.ts';

const logs = await quiet_app();

const SELLER = 1, BUYER = 2, STRANGER = 3;

interface Row { id: number; rootId: number; senderId: number; sender: string; senderDisplayName: string | null; kind: 'text' | 'address'; body: string; createdAt: Date; readAt: Date | null; ageSeconds: number }
const store = { rows: [] as Row[], nextId: 1, nextRecent: null as number | null, dbDown: false };
// Offers 10 -> 11 -> 12 are one negotiation (12 counters 11 counters 10). Offer 20 is someone else's
const threads: Record<number, { rootId: number; sellerId: number; buyerId: number }> = {
  10: { rootId: 10, sellerId: SELLER, buyerId: BUYER },
  11: { rootId: 10, sellerId: SELLER, buyerId: BUYER },
  12: { rootId: 10, sellerId: SELLER, buyerId: BUYER },
  20: { rootId: 20, sellerId: 8, buyerId: 9 },
};
const names: Record<number, string> = { [SELLER]: 'seller', [BUYER]: 'buyer', [STRANGER]: 'stranger' };
const displayNames: Record<number, string> = { [SELLER]: 'Charizard Cove' }; // The buyer and stranger have none

mock_src('api/messages/messages.repo.ts', {
  db_find_thread: async (offerId: number) => {
    if (store.dbDown) throw new Error('connection refused');
    return threads[offerId] ?? null;
  },
  db_list_messages: async (rootId: number) => store.rows.filter((r) => r.rootId === rootId).map(({ id, senderId, sender, senderDisplayName, kind, body, createdAt }) => ({ id, senderId, sender, senderDisplayName, kind, body, createdAt })),
  db_mark_read: async (rootId: number, userId: number) => {
    for (const row of store.rows) if (row.rootId === rootId && row.senderId !== userId && !row.readAt) row.readAt = new Date();
  },
  db_add_message: async (rootId: number, senderId: number, kind: 'text' | 'address', body: string) => {
    const row: Row = { id: store.nextId++, rootId, senderId, sender: names[senderId] ?? 'x', senderDisplayName: displayNames[senderId] ?? null, kind, body, createdAt: new Date(), readAt: null, ageSeconds: 0 };
    store.rows.push(row);
    return row.id;
  },
  db_count_recent: async (userId: number, seconds: number) =>
    store.nextRecent ?? store.rows.filter((r) => r.senderId === userId && r.ageSeconds < seconds).length,
  db_unread_by_thread: async () => new Map(),
});

const service = await import('../../src/api/messages/messages.service.ts');
const controller = await import('../../src/api/messages/messages.controller.ts');

async function status_of(promise: Promise<unknown>): Promise<number> {
  try { await promise; } catch (err) { assert.ok(err instanceof service.MessageError, String(err)); return err.status; }
  assert.fail('expected a MessageError');
}

beforeEach(() => {
  store.rows = [];
  store.nextId = 1;
  store.nextRecent = null;
  store.dbDown = false;
  logs.length = 0;
});

describe('send_message', () => {
  it('stores the message and returns the whole chat as the sender sees it', async () => {
    const chat = await service.send_message(BUYER, 10, 'text', 'Hi, I paid by Venmo');
    assert.equal(chat.length, 1);
    assert.deepEqual({ ...chat[0], createdAt: undefined }, { id: 1, mine: true, sender: 'buyer', senderDisplayName: null, kind: 'text', body: 'Hi, I paid by Venmo', createdAt: undefined });
    const asSeller = await service.list_messages(SELLER, 10);
    assert.equal(asSeller[0]!.mine, false, 'the other person sees it as theirs-not');
  });

  it("carries the sender's display name next to their username", async () => {
    const chat = await service.send_message(SELLER, 10, 'text', 'Shipped it');
    assert.equal(chat[0]!.sender, 'seller');
    assert.equal(chat[0]!.senderDisplayName, 'Charizard Cove');
  });

  it('trims the text, and refuses an empty or blank message (400)', async () => {
    assert.equal((await service.send_message(BUYER, 10, 'text', '   hello  \n'))[0]!.body, 'hello');
    for (const text of ['', '   ', '\n\t ']) assert.equal(await status_of(service.send_message(BUYER, 10, 'text', text)), 400, JSON.stringify(text));
    assert.equal(store.rows.length, 1);
  });

  it('allows exactly 1500 characters and refuses 1501 (400), matching the database CHECK', async () => {
    await service.send_message(BUYER, 10, 'text', 'x'.repeat(1500));
    assert.equal(await status_of(service.send_message(BUYER, 10, 'text', 'x'.repeat(1501))), 400);
    assert.equal(service.MAX_MESSAGE_LENGTH, 1500);
    // spaces around the text do not count toward the limit
    await service.send_message(BUYER, 10, 'text', ` ${'x'.repeat(1500)} `);
  });

  it('keeps the kind, so a shipping address can be shown set apart', async () => {
    const chat = await service.send_message(BUYER, 10, 'address', '1 Main St');
    assert.equal(chat[0]!.kind, 'address');
  });

  it('is a 404 for an offer that does not exist, and for someone who is not the buyer or seller', async () => {
    assert.equal(await status_of(service.send_message(BUYER, 999, 'text', 'hi')), 404);
    assert.equal(await status_of(service.send_message(STRANGER, 10, 'text', 'let me in')), 404);
    assert.equal(await status_of(service.send_message(BUYER, 20, 'text', 'not mine')), 404);
    assert.equal(store.rows.length, 0);
  });

  it('is limited to 20 messages in 5 minutes per person, across all chats (429)', async () => {
    for (let i = 0; i < 20; i++) await service.send_message(BUYER, 10, 'text', `m${i}`);
    assert.equal(await status_of(service.send_message(BUYER, 10, 'text', 'one too many')), 429);
    assert.equal(store.rows.length, 20);
    // The seller has their own allowance
    await service.send_message(SELLER, 10, 'text', 'reply');
    assert.equal(store.rows.length, 21);
  });

  it('counts only recent messages: ones older than the window do not count', async () => {
    for (let i = 0; i < 20; i++) await service.send_message(BUYER, 10, 'text', `m${i}`);
    for (const row of store.rows) row.ageSeconds = 301;
    await service.send_message(BUYER, 10, 'text', 'fine again');
  });

  it('checks the message before the thread and the rate, so a bad message costs no database lookups', async () => {
    store.nextRecent = 99; // would be 429 if it got that far
    assert.equal(await status_of(service.send_message(BUYER, 10, 'text', '')), 400);
    assert.equal(await status_of(service.send_message(STRANGER, 10, 'text', 'hi')), 404, 'not a member beats rate-limited');
    assert.equal(await status_of(service.send_message(BUYER, 10, 'text', 'hi')), 429);
  });
});

describe('list_messages', () => {
  it('shows one chat for the whole negotiation, whichever offer in it is asked about', async () => {
    await service.send_message(BUYER, 10, 'text', 'first');
    await service.send_message(SELLER, 12, 'text', 'second, sent from the newest counter-offer');
    for (const offerId of [10, 11, 12]) {
      const chat = await service.list_messages(BUYER, offerId);
      assert.deepEqual(chat.map((m) => m.body), ['first', 'second, sent from the newest counter-offer'], `offer ${offerId}`);
    }
  });

  it('keeps chats of different negotiations apart', async () => {
    await service.send_message(BUYER, 10, 'text', 'mine');
    await service.send_message(8, 20, 'text', 'theirs');
    assert.deepEqual((await service.list_messages(BUYER, 10)).map((m) => m.body), ['mine']);
    assert.deepEqual((await service.list_messages(9, 20)).map((m) => m.body), ['theirs']);
  });

  it('is oldest first, and marks "mine" for the viewer', async () => {
    await service.send_message(BUYER, 10, 'text', 'a');
    await service.send_message(SELLER, 10, 'text', 'b');
    await service.send_message(BUYER, 10, 'text', 'c');
    const chat = await service.list_messages(SELLER, 10);
    assert.deepEqual(chat.map((m) => [m.body, m.mine]), [['a', false], ['b', true], ['c', false]]);
  });

  it('marks the other person\'s messages read, and leaves your own unread', async () => {
    await service.send_message(BUYER, 10, 'text', 'from buyer');
    await service.send_message(SELLER, 10, 'text', 'from seller');
    // sending returns list_messages for the sender, so the buyer's own is not marked, and the seller reading marked the buyer's
    const byBuyer = store.rows.find((r) => r.body === 'from buyer')!;
    const bySeller = store.rows.find((r) => r.body === 'from seller')!;
    assert.ok(byBuyer.readAt, 'the seller\'s read marked the buyer\'s message read');
    assert.equal(bySeller.readAt, null);
    await service.list_messages(BUYER, 10);
    assert.ok(bySeller.readAt);
  });

  it('does not mark anything read for someone who cannot read the chat', async () => {
    await service.send_message(BUYER, 10, 'text', 'private');
    assert.equal(await status_of(service.list_messages(STRANGER, 10)), 404);
    assert.equal(await status_of(service.list_messages(STRANGER, 999)), 404);
    assert.equal(store.rows[0]!.readAt, null);
  });
});

describe('messages controller', () => {
  const as_buyer = { userId: BUYER };

  it('GET answers with the messages', async () => {
    await service.send_message(SELLER, 10, 'text', 'hello');
    const res = fake_res(as_buyer);
    await controller.get_messages(fake_req({ query: { offerId: '10' } }) as never, res as never);
    assert.equal(res.statusCode, 200);
    assert.equal((res.body as { messages: { body: string }[] }).messages[0]!.body, 'hello');
  });

  it('GET answers 400 for a missing or invalid offerId', async () => {
    for (const offerId of [undefined, '', 'abc', '0', '-1', '1.5', '99999999999']) {
      const res = fake_res(as_buyer);
      await controller.get_messages(fake_req({ query: { offerId } }) as never, res as never);
      assert.equal(res.statusCode, 400, String(offerId));
    }
  });

  it('GET answers the service\'s status (404) for someone else\'s chat', async () => {
    const res = fake_res({ userId: STRANGER });
    await controller.get_messages(fake_req({ query: { offerId: '10' } }) as never, res as never);
    assert.deepEqual(answered(res), { status: 404, body: { error: 'Offer not found.' } });
  });

  it('POST answers 201 with the chat; kind defaults to text', async () => {
    const res = fake_res(as_buyer);
    await controller.post_message(fake_req({ body: { offerId: 10, body: 'hi' } }) as never, res as never);
    assert.equal(res.statusCode, 201);
    assert.equal((res.body as { messages: { kind: string }[] }).messages[0]!.kind, 'text');
  });

  it('POST answers 400 for a bad offerId, kind or body, and stores nothing', async () => {
    const bad: Record<string, unknown>[] = [
      {}, { offerId: '10', body: 'hi' }, { offerId: 0, body: 'hi' },
      { offerId: 10, body: 5 }, { offerId: 10 }, { offerId: 10, body: null },
      { offerId: 10, kind: 'image', body: 'hi' }, { offerId: 10, kind: null, body: 'hi' },
    ];
    for (const body of bad) {
      const res = fake_res(as_buyer);
      await controller.post_message(fake_req({ body }) as never, res as never);
      assert.equal(res.statusCode, 400, JSON.stringify(body));
    }
    assert.equal(store.rows.length, 0);
  });

  it('POST passes on 429 and an empty-message 400', async () => {
    const res = fake_res(as_buyer);
    await controller.post_message(fake_req({ body: { offerId: 10, body: '   ' } }) as never, res as never);
    assert.deepEqual(answered(res), { status: 400, body: { error: 'Write a message first.' } });
    store.nextRecent = 50;
    const res2 = fake_res(as_buyer);
    await controller.post_message(fake_req({ body: { offerId: 10, body: 'hi' } }) as never, res2 as never);
    assert.equal(res2.statusCode, 429);
  });

  it('answers 500, and logs, when the database fails', async () => {
    store.dbDown = true;
    const get = fake_res(as_buyer);
    await controller.get_messages(fake_req({ query: { offerId: '10' } }) as never, get as never);
    assert.deepEqual(answered(get), { status: 500, body: { error: 'Failed to load messages.' } });
    const post = fake_res(as_buyer);
    await controller.post_message(fake_req({ body: { offerId: 10, body: 'hi' } }) as never, post as never);
    assert.deepEqual(answered(post), { status: 500, body: { error: 'Failed to send the message.' } });
    assert.equal(logs.filter((l) => l.level === 'error').length, 2);
  });
});
