// Accounts against a real database: sign up, sign in, the session that follows, and what the database enforces.
// The controllers, bcrypt, jsonwebtoken and the SQL are all real here.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { answered, fake_req, fake_res } from '../helpers/http.ts';
import { use_test_database } from '../helpers/db.ts';
import { test_config } from '../helpers/mocks.ts';

const db = await use_test_database();
const users = await import('../../src/api/users/users.controller.ts');
const { requireAuth } = await import('../../src/core/auth.middleware.ts');
after(() => db.close());
beforeEach(() => db.reset_data());

const SECRET = String(test_config().jwtSecret);
const PASSWORD = 'correct-horse-battery-9';
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

async function call(handler: (req: never, res: never) => unknown, body: unknown) {
  const res = fake_res();
  await handler(fake_req({ body }) as never, res as never);
  return res;
}
const sign_up = (over: Record<string, unknown> = {}) => call(users.post_users, { username: 'alice', email: 'alice@example.com', password: PASSWORD, ...over });
const sign_in = (username: string, password = PASSWORD, extra: Record<string, unknown> = {}) => call(users.post_users_login, { username, password, ...extra });
type Session = { token: string; refreshToken: string; user: { id: number; username: string; email: string } };

describe('sign up', () => {
  it('creates the account, stores a bcrypt hash and never the password, and signs the user in', async () => {
    const res = await sign_up();
    assert.equal(res.statusCode, 201);
    const session = res.body as Session;
    assert.deepEqual(session.user, { id: 1, username: 'alice', email: 'alice@example.com', displayName: null, avatarUrl: null });
    assert.ok(!JSON.stringify(res.body).includes('password'));

    const [row] = await db.query<{ password_hash: string }>('SELECT password_hash FROM users');
    assert.notEqual(row!.password_hash, PASSWORD);
    assert.ok(row!.password_hash.startsWith('$2'), 'a bcrypt hash');
    assert.equal(await bcrypt.compare(PASSWORD, row!.password_hash), true);

    const payload = jwt.verify(session.token, SECRET) as { id: number; username: string };
    assert.deepEqual([payload.id, payload.username], [1, 'alice']);
  });

  it('keeps only a hash of the refresh token in the database', async () => {
    const session = (await sign_up()).body as Session;
    const rows = await db.query<{ token_hash: string; expires_at: Date }>('SELECT token_hash, expires_at FROM refresh_tokens');
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.token_hash, sha256(session.refreshToken));
    assert.notEqual(rows[0]!.token_hash, session.refreshToken);
    assert.ok(rows[0]!.expires_at.getTime() > Date.now());
  });

  it('answers 409 for a taken username or email, and 400 for bad input, without creating anything', async () => {
    await sign_up();
    assert.equal((await sign_up({ email: 'other@example.com' })).statusCode, 409);
    assert.equal((await sign_up({ username: 'alice2' })).statusCode, 409);
    for (const bad of [{ username: '' }, { username: '   ' }, { email: '' }, { password: '' }, { password: undefined }]) {
      assert.equal((await sign_up(bad)).statusCode, 400, JSON.stringify(bad));
    }
    assert.equal((await db.query('SELECT 1 FROM users')).length, 1);
  });
});

describe('sign in', () => {
  beforeEach(async () => { await sign_up(); await db.query('DELETE FROM refresh_tokens'); });

  it('works with the username or the email, and gives a working access token', async () => {
    for (const who of ['alice', 'alice@example.com']) {
      const res = await sign_in(who);
      assert.equal(res.statusCode, 200, who);
      const session = res.body as Session;
      const guarded = fake_res();
      let reached = false;
      requireAuth(fake_req({ headers: { Authorization: `Bearer ${session.token}` } }) as never, guarded as never, () => { reached = true; });
      assert.equal(reached, true);
      assert.equal(guarded.locals.userId, 1);
    }
  });

  it('answers the same 401 for a wrong password and for a user that does not exist', async () => {
    const wrong = answered(await sign_in('alice', 'wrong-password-1'));
    const unknown = answered(await sign_in('nobody'));
    assert.deepEqual(wrong, { status: 401, body: { error: 'Invalid username or password.' } });
    assert.deepEqual(unknown, wrong, 'does not reveal which usernames exist');
    assert.equal((await db.query('SELECT 1 FROM refresh_tokens')).length, 0, 'no session was made');
  });

  it('is case sensitive about the username (a known limit: Alice and alice are different accounts)', async () => {
    assert.equal((await sign_in('Alice')).statusCode, 401);
    assert.equal((await sign_up({ username: 'Alice', email: 'alice.two@example.com' })).statusCode, 201);
  });

  it('"remember me" keeps the refresh token 30 days, otherwise 12 hours', async () => {
    await sign_in('alice', PASSWORD, { remember: true });
    await sign_in('alice');
    const rows = await db.query<{ hours: number }>("SELECT round(extract(epoch FROM expires_at - now()) / 3600)::int AS hours FROM refresh_tokens ORDER BY id");
    assert.deepEqual(rows.map((r) => r.hours), [720, 12]);
  });
});

// Problems found by these tests. They are marked todo: they show up in the report as not passing yet, and do not
// fail the run. When the code is fixed they start passing; then remove the todo
describe('known problems', () => {
  it('does not let an email or username that looks like someone else\'s sign-in name block them', { todo: 'login looks up "username = $1 OR email = $1" with no preference, so a pre-registered email of "bob" can win over the real username "bob"' }, async () => {
    await call(users.post_users, { username: 'mallory', email: 'bob', password: 'mallory-pass-1' });
    await call(users.post_users, { username: 'bob', email: 'bob@example.com', password: 'bob-pass-1234' });
    const login = await call(users.post_users_login, { username: 'bob', password: 'bob-pass-1234' });
    assert.equal(login.statusCode, 200, 'bob can sign in with his own username and password');
    assert.equal((login.body as Session).user.username, 'bob');
  });

  it('refuses an email address that is not an email address', { todo: 'sign up only checks that the email is not blank' }, async () => {
    assert.equal((await sign_up({ email: 'not-an-email' })).statusCode, 400);
  });
});

describe('refresh tokens', () => {
  async function session() {
    await sign_up();
    return (await sign_in('alice')).body as Session;
  }

  it('trade for a new session, and each can only be used once (rotation)', async () => {
    const first = await session();
    const refreshed = await call(users.post_users_refresh, { refreshToken: first.refreshToken });
    assert.equal(refreshed.statusCode, 200);
    const second = refreshed.body as Session;
    assert.notEqual(second.refreshToken, first.refreshToken);
    assert.equal(jwt.verify(second.token, SECRET) && true, true);

    const replay = await call(users.post_users_refresh, { refreshToken: first.refreshToken });
    assert.equal(replay.statusCode, 401, 'the old token is spent');
    assert.equal((await call(users.post_users_refresh, { refreshToken: second.refreshToken })).statusCode, 200);
  });

  it('do not extend a session: the new token expires when the old one would have', async () => {
    const first = await session();
    const [before] = await db.query<{ expires_at: Date }>('SELECT expires_at FROM refresh_tokens WHERE token_hash = $1', [sha256(first.refreshToken)]);
    const second = (await call(users.post_users_refresh, { refreshToken: first.refreshToken })).body as Session;
    const [after_] = await db.query<{ expires_at: Date }>('SELECT expires_at FROM refresh_tokens WHERE token_hash = $1', [sha256(second.refreshToken)]);
    assert.equal(after_!.expires_at.getTime(), before!.expires_at.getTime());
  });

  it('are refused when expired, unknown, empty, or when the user is gone', async () => {
    const first = await session();
    await db.query("UPDATE refresh_tokens SET expires_at = now() - interval '1 second'");
    assert.equal((await call(users.post_users_refresh, { refreshToken: first.refreshToken })).statusCode, 401);
    assert.equal((await db.query('SELECT 1 FROM refresh_tokens WHERE token_hash = $1', [sha256(first.refreshToken)])).length, 0, 'an expired token is deleted when it is tried');

    assert.equal((await call(users.post_users_refresh, { refreshToken: 'f'.repeat(64) })).statusCode, 401);
    assert.equal((await call(users.post_users_refresh, {})).statusCode, 400);
    assert.equal((await call(users.post_users_refresh, { refreshToken: 12345 })).statusCode, 400);
  });

  it('stop working when the user is deleted (the database removes them with the account)', async () => {
    const first = await session();
    await db.query('DELETE FROM users');
    assert.equal((await call(users.post_users_refresh, { refreshToken: first.refreshToken })).statusCode, 401);
  });

  it('logout ends only that device\'s session, and always answers 200', async () => {
    await sign_up();
    const phone = (await sign_in('alice')).body as Session;
    const laptop = (await sign_in('alice')).body as Session;
    assert.equal((await call(users.post_users_logout, { refreshToken: phone.refreshToken })).statusCode, 200);
    assert.equal((await call(users.post_users_refresh, { refreshToken: phone.refreshToken })).statusCode, 401);
    assert.equal((await call(users.post_users_refresh, { refreshToken: laptop.refreshToken })).statusCode, 200);
    assert.equal((await call(users.post_users_logout, {})).statusCode, 200);
    assert.equal((await call(users.post_users_logout, { refreshToken: 'unknown' })).statusCode, 200);
  });
});

describe('listing users', () => {
  it('returns every account with id, username, email and sign-up date, and never a password hash', async () => {
    await sign_up();
    await sign_up({ username: 'bob', email: 'bob@example.com' });
    const res = fake_res();
    await users.get_users(fake_req() as never, res as never);
    const list = res.body as Record<string, unknown>[];
    assert.deepEqual(list.map((u) => u.username), ['bob', 'alice'], 'newest first');
    for (const user of list) {
      assert.deepEqual(Object.keys(user).sort(), ['created_at', 'email', 'id', 'username']);
    }
  });
});
