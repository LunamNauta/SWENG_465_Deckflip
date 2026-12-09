// The database itself: the tables the SQL files and initDatabase() build, and the rules the database enforces on its
// own, which the app relies on (one pending offer per card, one payment per offer, message length...).
import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import { use_test_database } from '../helpers/db.ts';

const db = await use_test_database();
after(() => db.close());
beforeEach(() => db.reset_data());

async function code_of(promise: Promise<unknown>): Promise<string | undefined> {
  try { await promise; } catch (err) { return (err as { code?: string }).code; }
  return undefined;
}
const UNIQUE = '23505', CHECK = '23514', FOREIGN_KEY = '23503';

async function offer(sellerId: number, buyerId: number, over: Record<string, unknown> = {}): Promise<number> {
  const row = { amount: 10, status: 'pending', tcgplayerId: 100, printing: 'Holofoil', ...over };
  const rows = await db.query<{ id: number }>(
    `INSERT INTO offers (seller_id, buyer_id, tcgplayer_id, printing, card_name, amount, made_by, status)
     VALUES ($1, $2, $3, $4, 'Charizard', $5, 'buyer', $6) RETURNING id`,
    [sellerId, buyerId, row.tcgplayerId, row.printing, row.amount, row.status],
  );
  return rows[0]!.id;
}

describe('setup', () => {
  it('has every table the app uses', async () => {
    const rows = await db.query<{ table_name: string }>("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
    const names = new Set(rows.map((r) => r.table_name));
    for (const table of ['users', 'refresh_tokens', 'drafts', 'inventories', 'existing_cards', 'ebay_accounts', 'ebay_listings', 'offers', 'payment_accounts', 'payments', 'order_messages', 'market_data_cache', 'card_price_days']) {
      assert.ok(names.has(table), `missing table ${table}`);
    }
  });

  it('can run initDatabase() again on a database that is already set up', async () => {
    const { initDatabase } = await import('../../src/core/db.ts');
    await initDatabase();
    await initDatabase();
  });

  it('keeps the SQL files and initDatabase() in agreement about payments and offers (same columns)', async () => {
    const columns = async (table: string) => (await db.query<{ column_name: string }>(
      'SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY column_name', [table])).map((r) => r.column_name);
    assert.deepEqual(await columns('payments'), ['amount_cents', 'buyer_id', 'created_at', 'currency', 'fee_cents', 'id', 'offer_id', 'paid_at', 'seller_id', 'status', 'stripe_payment_intent_id', 'stripe_session_id']);
    assert.deepEqual(await columns('order_messages'), ['body', 'created_at', 'id', 'kind', 'offer_id', 'read_at', 'sender_id']);
  });
});

describe('users', () => {
  it('refuses a second account with the same username or the same email', async () => {
    await db.make_user('alice');
    assert.equal(await code_of(db.make_user('alice')), UNIQUE);
    assert.equal(await code_of(db.query("INSERT INTO users (username, email, password_hash) VALUES ('alice2', 'alice@example.com', 'x')")), UNIQUE);
  });

  it('removes everything that belongs to a user when the user is deleted', async () => {
    const seller = await db.make_user('seller');
    const buyer = await db.make_user('buyer');
    await db.publish_card(seller, { tcgplayerId: 100, printing: 'Holofoil', cardName: 'Charizard', price: 5 });
    const offerId = await offer(seller, buyer);
    await db.query("INSERT INTO order_messages (offer_id, sender_id, body) VALUES ($1, $2, 'hi')", [offerId, buyer]);
    await db.query("INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, 'h', now() + interval '1 day')", [buyer]);
    await db.query("INSERT INTO payment_accounts (user_id, stripe_account_id) VALUES ($1, 'acct_1')", [seller]);

    await db.query('DELETE FROM users WHERE id = $1', [buyer]);
    for (const table of ['offers', 'order_messages', 'refresh_tokens']) {
      assert.equal((await db.query(`SELECT 1 FROM ${table}`)).length, 0, table);
    }
    assert.equal((await db.query('SELECT 1 FROM payment_accounts')).length, 1, 'the seller\'s own data stays');
  });
});

describe('offers', () => {
  it('needs a positive amount, and different people on the two sides', async () => {
    const a = await db.make_user('a');
    const b = await db.make_user('b');
    assert.equal(await code_of(offer(a, b, { amount: 0 })), CHECK);
    assert.equal(await code_of(offer(a, b, { amount: -5 })), CHECK);
    assert.equal(await code_of(offer(a, a)), CHECK);
  });

  it('only knows the five statuses', async () => {
    const a = await db.make_user('a');
    const b = await db.make_user('b');
    assert.equal(await code_of(offer(a, b, { status: 'maybe' })), CHECK);
  });

  it('allows one pending offer per buyer per card, but another card, another buyer or another status is fine', async () => {
    const seller = await db.make_user('seller');
    const b1 = await db.make_user('b1');
    const b2 = await db.make_user('b2');
    await offer(seller, b1);
    assert.equal(await code_of(offer(seller, b1)), UNIQUE, 'same buyer, same card');
    await offer(seller, b1, { tcgplayerId: 101 });
    await offer(seller, b1, { printing: 'Normal' });
    await offer(seller, b2);
    await offer(seller, b1, { status: 'declined' });
    await offer(seller, b1, { status: 'declined' });
  });

  it('refuses an offer that points at a user that does not exist', async () => {
    const a = await db.make_user('a');
    assert.equal(await code_of(offer(a, 9999)), FOREIGN_KEY);
  });

  it('keeps money to the cent: NUMERIC(12,2) rounds a third decimal', async () => {
    const a = await db.make_user('a');
    const b = await db.make_user('b');
    const id = await offer(a, b, { amount: 12.345 });
    const [row] = await db.query<{ amount: number }>('SELECT amount FROM offers WHERE id = $1', [id]);
    assert.equal(typeof row!.amount, 'number');
    assert.equal(row!.amount, 12.35);
  });
});

describe('payments', () => {
  async function setup() {
    const seller = await db.make_user('seller');
    const buyer = await db.make_user('buyer');
    return { seller, buyer, offerId: await offer(seller, buyer, { status: 'accepted' }) };
  }
  const pay = (offerId: number, seller: number, buyer: number, over: { cents?: number; fee?: number; status?: string; session?: string | null } = {}) =>
    db.query(
      'INSERT INTO payments (offer_id, seller_id, buyer_id, amount_cents, fee_cents, status, stripe_session_id) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [offerId, seller, buyer, over.cents ?? 1000, over.fee ?? 0, over.status ?? 'pending', over.session ?? null],
    );

  it('needs at least 50 cents (Stripe\'s minimum) and a fee that is not negative', async () => {
    const { seller, buyer, offerId } = await setup();
    assert.equal(await code_of(pay(offerId, seller, buyer, { cents: 49 })), CHECK);
    assert.equal(await code_of(pay(offerId, seller, buyer, { fee: -1 })), CHECK);
    await pay(offerId, seller, buyer, { cents: 50 });
  });

  it('allows only one waiting payment per offer, and only one paid payment per offer', async () => {
    const { seller, buyer, offerId } = await setup();
    await pay(offerId, seller, buyer, { session: 'cs_1' });
    assert.equal(await code_of(pay(offerId, seller, buyer, { session: 'cs_2' })), UNIQUE, 'two pending');
    await db.query("UPDATE payments SET status = 'expired' WHERE stripe_session_id = 'cs_1'");
    await pay(offerId, seller, buyer, { session: 'cs_2' });
    await db.query("UPDATE payments SET status = 'paid' WHERE stripe_session_id = 'cs_2'");
    await pay(offerId, seller, buyer, { status: 'expired', session: 'cs_3' });
    assert.equal(await code_of(pay(offerId, seller, buyer, { status: 'paid', session: 'cs_4' })), UNIQUE, 'two paid');
  });

  it('keeps Stripe session ids unique', async () => {
    const { seller, buyer, offerId } = await setup();
    await pay(offerId, seller, buyer, { status: 'expired', session: 'cs_same' });
    assert.equal(await code_of(pay(offerId, seller, buyer, { status: 'expired', session: 'cs_same' })), UNIQUE);
  });

  it('keeps Stripe account ids unique, one per user', async () => {
    const a = await db.make_user('a');
    const b = await db.make_user('b');
    await db.query("INSERT INTO payment_accounts (user_id, stripe_account_id) VALUES ($1, 'acct_x')", [a]);
    assert.equal(await code_of(db.query("INSERT INTO payment_accounts (user_id, stripe_account_id) VALUES ($1, 'acct_x')", [b])), UNIQUE);
    assert.equal(await code_of(db.query("INSERT INTO payment_accounts (user_id, stripe_account_id) VALUES ($1, 'acct_y')", [a])), UNIQUE);
  });
});

describe('order_messages', () => {
  it('accepts 1 to 1500 characters and refuses empty and longer', async () => {
    const seller = await db.make_user('seller');
    const buyer = await db.make_user('buyer');
    const offerId = await offer(seller, buyer);
    const send = (body: string, kind = 'text') => db.query('INSERT INTO order_messages (offer_id, sender_id, kind, body) VALUES ($1, $2, $3, $4)', [offerId, buyer, kind, body]);
    await send('x');
    await send('x'.repeat(1500));
    assert.equal(await code_of(send('')), CHECK);
    assert.equal(await code_of(send('x'.repeat(1501))), CHECK);
    assert.equal(await code_of(send('hi', 'image')), CHECK);
  });
});
