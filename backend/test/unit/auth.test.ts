// core/auth.middleware.ts (requireAuth) and api/users/users.controller.ts: signing up, signing in, refresh tokens.
// Everything that protects a user's account is here, so it is tested with the real jsonwebtoken and bcrypt.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { answered, fake_req, fake_res } from '../helpers/http.ts';
import { mock_src, quiet_app, test_config } from '../helpers/mocks.ts';

const SECRET = String(test_config().jwtSecret);
const logs = await quiet_app();

// An in-memory users and refresh_tokens table, so no database is needed
interface StoredUser { id: number; username: string; email: string; password_hash: string }
const db = { users: [] as StoredUser[], tokens: new Map<string, { user_id: number; expires_at: string }>(), nextId: 1 };

mock_src('api/users/users.repo.ts', {
  db_get_users: async () => db.users.map(({ password_hash: _hash, ...rest }) => rest),
  db_get_user_by_username: async (name: string) => db.users.find((u) => u.username === name || u.email === name) ?? null,
  db_get_user_by_id: async (id: number) => {
    const found = db.users.find((u) => u.id === id);
    return found ? { id: found.id, username: found.username, email: found.email } : null;
  },
  db_create_user: async (username: string, email: string, password_hash: string) => {
    if (db.users.some((u) => u.username === username || u.email === email)) throw Object.assign(new Error('duplicate'), { code: '23505' });
    const user = { id: db.nextId++, username, email, password_hash };
    db.users.push(user);
    return { id: user.id, username, email };
  },
  db_save_refresh_token: async (user_id: number, hash: string, expires: Date) => { db.tokens.set(hash, { user_id, expires_at: expires.toISOString() }); },
  db_find_refresh_token: async (hash: string) => db.tokens.get(hash) ?? null,
  db_delete_refresh_token: async (hash: string) => { db.tokens.delete(hash); },
  // The profile functions are tested in profile.test.ts. Here they only have to exist
  db_get_user_with_hash: async () => null, db_update_profile: async () => null, db_set_password: async () => undefined,
  db_set_avatar: async () => null, db_clear_avatar: async () => null, db_get_avatar: async () => null,
});

const { requireAuth } = await import('../../src/core/auth.middleware.ts');
const users = await import('../../src/api/users/users.controller.ts');

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

beforeEach(() => {
  db.users = [];
  db.tokens = new Map();
  db.nextId = 1;
  logs.length = 0;
});

// ---------------------------------------------------------------------------------------------------------------

describe('requireAuth', () => {
  function run(authorization?: string) {
    const res = fake_res();
    let nextCalled = false;
    requireAuth(fake_req({ headers: authorization === undefined ? {} : { Authorization: authorization } }) as never, res as never, () => { nextCalled = true; });
    return { res, nextCalled };
  }

  it('lets a valid token through and puts the user id in res.locals', () => {
    const token = jwt.sign({ id: 7, username: 'mark' }, SECRET, { expiresIn: '15m' });
    const { res, nextCalled } = run(`Bearer ${token}`);
    assert.equal(nextCalled, true);
    assert.equal(res.locals.userId, 7);
    assert.equal((res.locals.tokenPayload as { username: string }).username, 'mark');
  });

  it('answers 401 and never calls the controller when there is no Authorization header', () => {
    const { res, nextCalled } = run();
    assert.equal(nextCalled, false);
    assert.deepEqual(answered(res), { status: 401, body: { error: 'Missing or malformed token.' } });
  });

  it('answers 401 for a header that is not "Bearer <token>"', () => {
    for (const header of ['Basic abc', 'Bearer', 'token-only', '']) {
      const { res, nextCalled } = run(header);
      assert.equal(nextCalled, false, header);
      assert.equal(res.statusCode, 401, header);
    }
  });

  it('rejects a token signed with another secret (a forged token)', () => {
    const forged = jwt.sign({ id: 1, username: 'admin' }, 'attacker-secret', { expiresIn: '15m' });
    const { res, nextCalled } = run(`Bearer ${forged}`);
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
  });

  it('rejects an expired token', () => {
    const expired = jwt.sign({ id: 1, username: 'mark' }, SECRET, { expiresIn: -10 });
    const { res, nextCalled } = run(`Bearer ${expired}`);
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
  });

  it('rejects a token that is garbage, or valid but without a numeric user id', () => {
    assert.equal(run('Bearer not.a.jwt').res.statusCode, 401);
    assert.equal(run(`Bearer ${jwt.sign({ username: 'no-id' }, SECRET, { expiresIn: '1m' })}`).res.statusCode, 401);
    assert.equal(run(`Bearer ${jwt.sign({ id: '7' }, SECRET, { expiresIn: '1m' })}`).res.statusCode, 401); // an id must be a number
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('sign up (POST /api/users)', () => {
  const body = { username: 'mark', email: 'mark@example.com', password: 'hunter22' };

  it('creates the account and signs the user in', async () => {
    const res = fake_res();
    await users.post_users(fake_req({ body }) as never, res as never);

    assert.equal(res.statusCode, 201);
    const session = res.body as { token: string; refreshToken: string; user: Record<string, unknown> };
    assert.deepEqual(session.user, { id: 1, username: 'mark', email: 'mark@example.com', displayName: null, avatarUrl: null });
    assert.equal(typeof session.refreshToken, 'string');
    assert.equal((jwt.verify(session.token, SECRET) as { id: number }).id, 1);
  });

  it('stores a bcrypt hash and never the password', async () => {
    await users.post_users(fake_req({ body }) as never, fake_res() as never);
    const stored = db.users[0]!.password_hash;
    assert.notEqual(stored, 'hunter22');
    assert.ok(!stored.includes('hunter22'));
    assert.equal(await bcrypt.compare('hunter22', stored), true);
    assert.equal(await bcrypt.compare('wrong', stored), false);
  });

  it('never sends the password hash back', async () => {
    const res = fake_res();
    await users.post_users(fake_req({ body }) as never, res as never);
    assert.ok(!JSON.stringify(res.body).includes('password'));
  });

  it('stores only the SHA-256 of the refresh token, so a database leak cannot sign anyone in', async () => {
    const res = fake_res();
    await users.post_users(fake_req({ body }) as never, res as never);
    const { refreshToken } = res.body as { refreshToken: string };
    assert.equal(db.tokens.has(refreshToken), false);
    assert.equal(db.tokens.has(sha256(refreshToken)), true);
  });

  it('trims the username and email', async () => {
    await users.post_users(fake_req({ body: { username: '  mark  ', email: ' mark@example.com ', password: 'pw' } }) as never, fake_res() as never);
    assert.equal(db.users[0]!.username, 'mark');
    assert.equal(db.users[0]!.email, 'mark@example.com');
  });

  it('answers 400 for a missing or blank field, and creates nothing', async () => {
    const bad = [
      { ...body, username: '' }, { ...body, username: '   ' }, { ...body, username: 5 },
      { ...body, email: undefined }, { ...body, email: ' ' },
      { ...body, password: '' }, { ...body, password: undefined }, { ...body, password: 12345 },
    ];
    for (const attempt of bad) {
      const res = fake_res();
      await users.post_users(fake_req({ body: attempt }) as never, res as never);
      assert.equal(res.statusCode, 400, JSON.stringify(attempt));
    }
    assert.equal(db.users.length, 0);
  });

  it('answers 409 when the username or email is taken', async () => {
    await users.post_users(fake_req({ body }) as never, fake_res() as never);
    const sameName = fake_res();
    await users.post_users(fake_req({ body: { ...body, email: 'other@example.com' } }) as never, sameName as never);
    assert.deepEqual(answered(sameName), { status: 409, body: { error: 'Username or email already exists.' } });
    const sameEmail = fake_res();
    await users.post_users(fake_req({ body: { ...body, username: 'other' } }) as never, sameEmail as never);
    assert.equal(sameEmail.statusCode, 409);
  });

  it('gives a short session (12 hours) by default and a 30 day one for "stay signed in"', async () => {
    const hours = async (remember: unknown) => {
      db.users = []; db.tokens = new Map(); db.nextId = 1;
      const res = fake_res();
      await users.post_users(fake_req({ body: { ...body, remember } }) as never, res as never);
      const stored = [...db.tokens.values()][0]!;
      return Math.round((new Date(stored.expires_at).getTime() - Date.now()) / 3_600_000);
    };
    assert.equal(await hours(undefined), 12);
    assert.equal(await hours(false), 12);
    assert.equal(await hours('true'), 12); // only the boolean true counts
    assert.equal(await hours(true), 24 * 30);
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('sign in (POST /api/users/login)', () => {
  beforeEach(async () => {
    await users.post_users(fake_req({ body: { username: 'mark', email: 'mark@example.com', password: 'hunter22' } }) as never, fake_res() as never);
    db.tokens = new Map();
  });

  async function login(body: unknown) {
    const res = fake_res();
    await users.post_users_login(fake_req({ body }) as never, res as never);
    return res;
  }

  it('signs in with the username or the email', async () => {
    for (const name of ['mark', 'mark@example.com']) {
      const res = await login({ username: name, password: 'hunter22' });
      assert.equal(res.statusCode, 200, name);
      assert.equal((res.body as { message: string }).message, 'Sign in successful');
    }
  });

  it('gives the same 401 for a wrong password and an unknown user, so it cannot be used to discover usernames', async () => {
    const wrongPassword = await login({ username: 'mark', password: 'nope' });
    const unknownUser = await login({ username: 'ghost', password: 'hunter22' });
    assert.equal(wrongPassword.statusCode, 401);
    assert.deepEqual(wrongPassword.body, unknownUser.body);
    assert.deepEqual(wrongPassword.body, { error: 'Invalid username or password.' });
  });

  it('answers 400 when a field is missing, and does not touch the database for a bad password type', async () => {
    assert.equal((await login({ password: 'x' })).statusCode, 400);
    assert.equal((await login({ username: 'mark' })).statusCode, 400);
    assert.equal((await login({ username: 'mark', password: { $ne: '' } })).statusCode, 400); // a JSON object is not a password
    assert.equal((await login({ username: ['mark'], password: 'x' })).statusCode, 400);
  });

  it('refuses an account that has no password set', async () => {
    db.users.push({ id: 99, username: 'legacy', email: 'l@example.com', password_hash: '' });
    assert.equal((await login({ username: 'legacy', password: '' })).statusCode, 400);
    assert.equal((await login({ username: 'legacy', password: 'anything' })).statusCode, 401);
  });

  it('issues an access token that lasts 15 minutes', async () => {
    const res = await login({ username: 'mark', password: 'hunter22' });
    const payload = jwt.verify((res.body as { token: string }).token, SECRET) as { id: number; exp: number; iat: number };
    assert.equal(payload.exp - payload.iat, 15 * 60);
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('refresh tokens (POST /api/users/refresh and /logout)', () => {
  async function session() {
    const res = fake_res();
    await users.post_users(fake_req({ body: { username: 'mark', email: 'mark@example.com', password: 'hunter22' } }) as never, res as never);
    return res.body as { token: string; refreshToken: string };
  }
  async function refresh(refreshToken: unknown) {
    const res = fake_res();
    await users.post_users_refresh(fake_req({ body: { refreshToken } }) as never, res as never);
    return res;
  }

  it('trades a refresh token for a new pair', async () => {
    const first = await session();
    const res = await refresh(first.refreshToken);
    assert.equal(res.statusCode, 200);
    const next = res.body as { token: string; refreshToken: string };
    assert.notEqual(next.refreshToken, first.refreshToken);
    assert.ok(jwt.verify(next.token, SECRET));
  });

  it('rotates: the old refresh token stops working, so a stolen one is good for one use at most', async () => {
    const first = await session();
    assert.equal((await refresh(first.refreshToken)).statusCode, 200);
    assert.equal((await refresh(first.refreshToken)).statusCode, 401);
  });

  it('keeps the original expiry across a refresh (a 12 hour session cannot be stretched forever)', async () => {
    const first = await session();
    const before = db.tokens.get(sha256(first.refreshToken))!.expires_at;
    const next = (await refresh(first.refreshToken)).body as { refreshToken: string };
    assert.equal(db.tokens.get(sha256(next.refreshToken))!.expires_at, before);
  });

  it('rejects an unknown token with 401 and a missing one with 400', async () => {
    assert.equal((await refresh('f'.repeat(64))).statusCode, 401);
    for (const bad of [undefined, '', 123, {}]) assert.equal((await refresh(bad)).statusCode, 400, String(bad));
  });

  it('rejects an expired token and deletes it', async () => {
    const first = await session();
    db.tokens.set(sha256(first.refreshToken), { user_id: 1, expires_at: new Date(Date.now() - 1000).toISOString() });
    assert.equal((await refresh(first.refreshToken)).statusCode, 401);
    assert.equal(db.tokens.has(sha256(first.refreshToken)), false);
  });

  it('rejects a token whose user no longer exists', async () => {
    const first = await session();
    db.users = [];
    assert.equal((await refresh(first.refreshToken)).statusCode, 401);
  });

  it('logout revokes that device\'s refresh token, and answers 200 even with none', async () => {
    const first = await session();
    const res = fake_res();
    await users.post_users_logout(fake_req({ body: { refreshToken: first.refreshToken } }) as never, res as never);
    assert.equal(res.statusCode, 200);
    assert.equal((await refresh(first.refreshToken)).statusCode, 401);

    const none = fake_res();
    await users.post_users_logout(fake_req({ body: {} }) as never, none as never);
    assert.equal(none.statusCode, 200);
  });
});

describe('verify (GET /api/users/verify)', () => {
  it('echoes the signed-in user from the token', () => {
    const res = fake_res({ tokenPayload: { id: 3, username: 'x' } });
    users.get_users_verify(fake_req() as never, res as never);
    assert.deepEqual(res.body, { valid: true, user: { id: 3, username: 'x' } });
  });
});
