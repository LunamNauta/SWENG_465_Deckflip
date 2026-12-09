// Offers against a real database: the service and the SQL together, from a storefront offer to an accepted sale.
// The unit tests (test/unit/offers.test.ts) check the rules with an in-memory copy. This checks that the real SQL agrees:
// counters in one statement, accepting declining the rest, the unique rules, and what the screens read back.
import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import { use_test_database } from '../helpers/db.ts';

const db = await use_test_database();
const service = await import('../../src/api/offers/offers.service.ts');
after(() => db.close());

let seller: number, buyer: number, buyer2: number, stranger: number;
const CARD = { tcgplayerId: 100, printing: 'Holofoil' };

beforeEach(async () => {
  await db.reset_data();
  seller = await db.make_user('seller');
  buyer = await db.make_user('buyer');
  buyer2 = await db.make_user('buyer2');
  stranger = await db.make_user('stranger');
  await db.publish_card(seller, { ...CARD, cardName: 'Charizard ex', price: 50 });
});

const offer = (who: number, amount = 40, over: Record<string, unknown> = {}) =>
  service.make_offer(who, { sellerUsername: 'seller', ...CARD, amount, note: null, ...over });

async function status_of(promise: Promise<unknown>): Promise<number> {
  try { await promise; } catch (err) { assert.ok(err instanceof service.OfferError, String(err)); return err.status; }
  assert.fail('expected an OfferError');
}
const statuses = async () => (await db.query<{ id: number; status: string }>('SELECT id, status FROM offers ORDER BY id')).map((r) => `${r.id}:${r.status}`);

describe('making an offer', () => {
  it('saves the offer with the card as the seller\'s inventory has it, and shows it to both sides', async () => {
    const made = await offer(buyer, 40, { note: 'Can pick up Saturday' });
    assert.equal(made.status, 'pending');
    assert.equal(made.you, 'buyer');
    assert.equal(made.seller, 'seller');
    assert.equal(made.amount, 40);
    assert.deepEqual(made.card, { tcgplayerId: 100, printing: 'Holofoil', cardName: 'Charizard ex', cardImage: null, askingPrice: 50 });
    assert.equal(made.canWithdraw, true);
    assert.equal(made.yourTurn, false);

    const inbox = await service.list_negotiations(seller, 'seller');
    assert.equal(inbox.length, 1);
    assert.equal(inbox[0]!.yourTurn, true);
    assert.equal(inbox[0]!.steps[0]!.note, 'Can pick up Saturday');
    assert.equal((await service.list_negotiations(seller, 'buyer')).length, 0, 'the seller\'s sent box is empty');
    assert.equal((await service.list_negotiations(stranger, 'seller')).length, 0);
  });

  it('refuses a card the seller has not published, an unknown seller, and your own card', async () => {
    assert.equal(await status_of(offer(buyer, 40, { tcgplayerId: 999 })), 404);
    assert.equal(await status_of(offer(buyer, 40, { printing: 'Normal' })), 404);
    assert.equal(await status_of(offer(buyer, 40, { sellerUsername: 'nobody' })), 404);
    assert.equal(await status_of(offer(seller)), 400);
    await db.query("UPDATE inventories SET card_status = ARRAY['Draft']");
    assert.equal(await status_of(offer(buyer)), 404, 'a card that is not published cannot be bought');
  });

  it('turns a second open offer on the same card from the same buyer into 409 (the database\'s unique rule)', async () => {
    await offer(buyer);
    assert.equal(await status_of(offer(buyer, 45)), 409);
    await offer(buyer2); // another buyer is fine
    assert.equal((await db.query('SELECT 1 FROM offers')).length, 2);
  });
});

describe('answering an offer', () => {
  it('counter and counter-back are one chain: each counter marks the old offer countered in the same statement', async () => {
    const first = await offer(buyer, 30);
    const second = await service.counter_offer(seller, first.id, 45, 'Closer to my price');
    assert.deepEqual(await statuses(), ['1:countered', '2:pending']);
    assert.equal(second.id, 2);
    assert.equal(second.rootId, 1);
    assert.equal(second.yourTurn, false);

    const third = await service.counter_offer(buyer, second.id, 40, null);
    assert.deepEqual(await statuses(), ['1:countered', '2:countered', '3:pending']);
    assert.equal(third.rootId, 1);
    assert.deepEqual(third.steps.map((s) => [s.amount, s.madeBy, s.status]), [[30, 'buyer', 'countered'], [45, 'seller', 'countered'], [40, 'buyer', 'pending']]);
    assert.equal((await db.query('SELECT parent_id FROM offers WHERE id = 3'))[0]!.parent_id, 2);

    const asSeller = (await service.list_negotiations(seller, 'seller'))[0]!;
    assert.equal(asSeller.yourTurn, true);
    assert.equal(asSeller.id, 3);
  });

  it('accepting makes the offer accepted and declines every other pending offer on the same card', async () => {
    const a = await offer(buyer, 40);
    const b = await offer(buyer2, 35);
    await db.publish_card(seller, { tcgplayerId: 101, printing: 'Normal', cardName: 'Pikachu', price: 5 });
    const other = await service.make_offer(buyer, { sellerUsername: 'seller', tcgplayerId: 101, printing: 'Normal', amount: 4, note: null });

    const accepted = await service.accept_offer(seller, a.id);
    assert.equal(accepted.status, 'accepted');
    assert.deepEqual(await statuses(), [`${a.id}:accepted`, `${b.id}:declined`, `${other.id}:pending`]);
    const row = (await db.query<{ responded_at: Date | null }>('SELECT responded_at FROM offers WHERE id = $1', [a.id]))[0]!;
    assert.ok(row.responded_at instanceof Date);
  });

  it('refuses to accept a second offer on a card whose sale is already agreed (409), and nobody can offer on it', async () => {
    const a = await offer(buyer, 40);
    await service.accept_offer(seller, a.id);
    assert.equal(await status_of(offer(buyer2, 60)), 409);
    // an offer that somehow stayed pending (written straight to the table) still cannot be accepted
    const rows = await db.query<{ id: number }>(
      `INSERT INTO offers (seller_id, buyer_id, tcgplayer_id, printing, card_name, amount, made_by)
       VALUES ($1, $2, 100, 'Holofoil', 'Charizard ex', 60, 'buyer') RETURNING id`, [seller, buyer2]);
    assert.equal(await status_of(service.accept_offer(seller, rows[0]!.id)), 409);
    assert.equal((await db.query("SELECT 1 FROM offers WHERE status = 'accepted'")).length, 1);
  });

  it('decline and withdraw close a pending offer; a closed one cannot be answered again', async () => {
    const a = await offer(buyer);
    const declined = await service.decline_offer(seller, a.id);
    assert.equal(declined.status, 'declined');
    assert.equal(await status_of(service.accept_offer(seller, a.id)), 409);
    assert.equal(await status_of(service.decline_offer(seller, a.id)), 409);

    const b = await offer(buyer, 41);
    assert.equal((await service.withdraw_offer(buyer, b.id)).status, 'withdrawn');
    assert.equal(await status_of(service.withdraw_offer(buyer, b.id)), 409);
    await offer(buyer, 42); // after a decline or withdraw the buyer can offer again
  });

  it('only the two people in an offer can see or answer it', async () => {
    const a = await offer(buyer);
    for (const who of [stranger, buyer2]) {
      assert.equal(await status_of(service.accept_offer(who, a.id)), 404);
      assert.equal(await status_of(service.withdraw_offer(who, a.id)), 404);
    }
    assert.equal(await status_of(service.accept_offer(buyer, a.id)), 409, 'the buyer cannot accept their own offer');
    assert.equal(await status_of(service.withdraw_offer(seller, a.id)), 409, 'the seller cannot withdraw it');
    assert.equal(await status_of(service.accept_offer(seller, 9999)), 404);
    assert.equal((await statuses())[0], '1:pending');
  });

  it('a counter needs a different amount', async () => {
    const a = await offer(buyer, 40);
    assert.equal(await status_of(service.counter_offer(seller, a.id, 40, null)), 400);
    assert.deepEqual(await statuses(), ['1:pending']);
  });

  it('two answers at once to the same offer: one wins, the other is told it changed', async () => {
    const a = await offer(buyer, 40);
    const results = await Promise.allSettled([service.accept_offer(seller, a.id), service.decline_offer(seller, a.id)]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    const loser = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    assert.ok(loser.reason instanceof service.OfferError);
    assert.equal(loser.reason.status, 409);
    assert.equal((await db.query("SELECT 1 FROM offers WHERE status IN ('accepted', 'declined')")).length, 1);
  });

  it('two sellers\' answers racing for the same card never leave two accepted offers', async () => {
    // Different buyers' offers on one card, both accepted at the same moment. With a real connection pool these run in
    // two database sessions at once, so this is the test for "the seller double-clicks two different offers".
    // One may fail (a deadlock Postgres breaks, or a 409), but the database must never end up with two accepted
    const a = await offer(buyer, 40);
    const b = await offer(buyer2, 41);
    await Promise.allSettled([service.accept_offer(seller, a.id), service.accept_offer(seller, b.id)]);
    const accepted = await db.query("SELECT id FROM offers WHERE status = 'accepted'");
    assert.equal(accepted.length, 1, `accepted offers: ${JSON.stringify(accepted)}`);
    assert.equal((await db.query("SELECT 1 FROM offers WHERE status = 'pending'")).length, 0, 'the loser was declined');
  });
});

describe('reading offers back', () => {
  it('groups counters into one negotiation per card, newest activity first', async () => {
    await db.publish_card(seller, { tcgplayerId: 101, printing: 'Normal', cardName: 'Pikachu', price: 5 });
    const first = await offer(buyer, 30);
    const pikachu = await service.make_offer(buyer, { sellerUsername: 'seller', tcgplayerId: 101, printing: 'Normal', amount: 4, note: null });
    await service.counter_offer(seller, first.id, 45, null);
    const sent = await service.list_negotiations(buyer, 'buyer');
    assert.equal(sent.length, 2);
    assert.deepEqual(sent.map((n) => n.card.cardName), ['Charizard ex', 'Pikachu'], 'the counter made Charizard the newest');
    assert.equal(sent[0]!.steps.length, 2);
    assert.equal(sent[1]!.id, pikachu.id);
  });

  it('says whether the seller can be paid, and offers to pay only the buyer of an accepted sale', async () => {
    const a = await offer(buyer, 40);
    await service.accept_offer(seller, a.id);
    const unpaid = async (who: number, side: 'buyer' | 'seller') => (await service.list_negotiations(who, side))[0]!;

    assert.equal((await unpaid(buyer, 'buyer')).canPay, false, 'the seller has not connected Stripe');
    assert.equal((await unpaid(buyer, 'buyer')).sellerAcceptsPayments, false);

    await db.query("INSERT INTO payment_accounts (user_id, stripe_account_id, ready) VALUES ($1, 'acct_1', true)", [seller]);
    assert.equal((await unpaid(buyer, 'buyer')).canPay, true);
    assert.equal((await unpaid(seller, 'seller')).canPay, false, 'the seller never pays');

    await db.query("INSERT INTO payments (offer_id, seller_id, buyer_id, amount_cents, status, stripe_session_id) VALUES ($1, $2, $3, 4000, 'pending', 'cs_1')", [a.id, seller, buyer]);
    assert.deepEqual({ ...(await unpaid(buyer, 'buyer')).payment, paidAt: undefined }, { status: 'pending', paidAt: undefined });

    await db.query("UPDATE payments SET status = 'paid', paid_at = now()");
    const paid = await unpaid(buyer, 'buyer');
    assert.equal(paid.payment?.status, 'paid');
    assert.ok(paid.payment?.paidAt instanceof Date);
    assert.equal(paid.canPay, false, 'a paid sale cannot be paid again');
  });

  it('counts unread chat messages from the other person only', async () => {
    const a = await offer(buyer, 40);
    await db.query("INSERT INTO order_messages (offer_id, sender_id, body) VALUES ($1, $2, 'one'), ($1, $2, 'two'), ($1, $3, 'mine')", [a.id, seller, buyer]);
    assert.equal((await service.list_negotiations(buyer, 'buyer'))[0]!.unreadMessages, 2);
    assert.equal((await service.list_negotiations(seller, 'seller'))[0]!.unreadMessages, 1);
  });
});
