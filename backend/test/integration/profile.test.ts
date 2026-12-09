// The signed-in user's own account against a real database: display name, email, password and profile picture.
// The unit tests (test/unit/profile.test.ts) check the rules with an in-memory copy. This checks the real SQL agrees,
// and that the controllers and the Express routes work together (a picture is a raw request body, with its own size limit).
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcrypt';
import express from 'express';
import { fake_req, fake_res } from '../helpers/http.ts';
import { use_test_database } from '../helpers/db.ts';

const db = await use_test_database();
const users = await import('../../src/api/users/users.controller.ts');
const { register_users_api } = await import('../../src/api/users/users.routes.ts');
const { initDatabase } = await import('../../src/core/db.ts');
after(() => db.close());
beforeEach(() => db.reset_data());

const PASSWORD = 'correct-horse-battery-9';
type Session = { token: string; refreshToken: string; user: { id: number; username: string; email: string; displayName: string | null; avatarUrl: string | null } };

async function call(handler: (req: never, res: never) => unknown, body: unknown, userId?: number, params: Record<string, string> = {}) {
  const res = fake_res(userId === undefined ? {} : { userId });
  await handler(fake_req({ body, params }) as never, res as never);
  return res;
}
const sign_up = async (username: string) => (await call(users.post_users, { username, email: `${username}@example.com`, password: PASSWORD })).body as Session;
const refresh_tokens = (userId: number) => db.query<{ token_hash: string }>('SELECT token_hash FROM refresh_tokens WHERE user_id = $1', [userId]);

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0]), Buffer.alloc(200, 7)]);

describe('display name and email', () => {
  it('are saved, and the username (the sign-in name) does not change', async () => {
    const { user } = await sign_up('alice');
    const res = await call(users.put_users_me, { displayName: 'Alice Cards', email: 'alice2@example.com' }, user.id);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { id: user.id, username: 'alice', email: 'alice2@example.com', displayName: 'Alice Cards', avatarUrl: null });

    // Both are still there the next time the session is read, which is what a refresh does
    const [row] = await db.query<{ username: string; email: string; display_name: string }>('SELECT username, email, display_name FROM users');
    assert.deepEqual(row, { username: 'alice', email: 'alice2@example.com', display_name: 'Alice Cards' });
  });

  it('can change the display name alone, leaving the email as it was', async () => {
    const { user } = await sign_up('alice');
    await call(users.put_users_me, { displayName: 'Alice' }, user.id);
    const [row] = await db.query<{ email: string; display_name: string }>('SELECT email, display_name FROM users');
    assert.deepEqual(row, { email: 'alice@example.com', display_name: 'Alice' });
  });

  it('can change the email alone, leaving the display name as it was', async () => {
    const { user } = await sign_up('alice');
    await call(users.put_users_me, { displayName: 'Alice' }, user.id);
    await call(users.put_users_me, { email: 'new@example.com' }, user.id);
    const [row] = await db.query<{ email: string; display_name: string }>('SELECT email, display_name FROM users');
    assert.deepEqual(row, { email: 'new@example.com', display_name: 'Alice' });
  });

  it('clears the display name with an empty one', async () => {
    const { user } = await sign_up('alice');
    await call(users.put_users_me, { displayName: 'Alice' }, user.id);
    await call(users.put_users_me, { displayName: '' }, user.id);
    const [row] = await db.query<{ display_name: string | null }>('SELECT display_name FROM users');
    assert.equal(row!.display_name, null);
  });

  it('refuses an email another account has (409), and an email that is another account\'s username, and changes nothing', async () => {
    const { user } = await sign_up('alice');
    await sign_up('bob');
    await db.query("UPDATE users SET username = 'sneaky@example.com' WHERE username = 'bob'");

    assert.equal((await call(users.put_users_me, { email: 'bob@example.com' }, user.id)).statusCode, 409);
    assert.equal((await call(users.put_users_me, { email: 'sneaky@example.com' }, user.id)).statusCode, 409);
    const [row] = await db.query<{ email: string }>("SELECT email FROM users WHERE username = 'alice'");
    assert.equal(row!.email, 'alice@example.com');
  });

  it('lets sign-in work with the new email, and the old one no longer does', async () => {
    const { user } = await sign_up('alice');
    await call(users.put_users_me, { email: 'new@example.com' }, user.id);
    assert.equal((await call(users.post_users_login, { username: 'new@example.com', password: PASSWORD })).statusCode, 200);
    assert.equal((await call(users.post_users_login, { username: 'alice@example.com', password: PASSWORD })).statusCode, 401);
  });

  it('shows up in the session a refresh token trades for', async () => {
    const session = await sign_up('alice');
    await call(users.put_users_me, { displayName: 'Alice Cards' }, session.user.id);
    const refreshed = (await call(users.post_users_refresh, { refreshToken: session.refreshToken })).body as Session;
    assert.equal(refreshed.user.displayName, 'Alice Cards');
  });
});

describe('password', () => {
  it('changes only with the right current password, and then the new one signs in and the old one does not', async () => {
    const { user } = await sign_up('alice');

    const wrong = await call(users.put_users_me_password, { currentPassword: 'not-it-at-all', newPassword: 'a-brand-new-one' }, user.id);
    assert.equal(wrong.statusCode, 403);
    assert.equal((await call(users.post_users_login, { username: 'alice', password: PASSWORD })).statusCode, 200);

    const changed = await call(users.put_users_me_password, { currentPassword: PASSWORD, newPassword: 'a-brand-new-one' }, user.id);
    assert.equal(changed.statusCode, 200);
    assert.equal((await call(users.post_users_login, { username: 'alice', password: PASSWORD })).statusCode, 401);
    assert.equal((await call(users.post_users_login, { username: 'alice', password: 'a-brand-new-one' })).statusCode, 200);

    const [row] = await db.query<{ password_hash: string }>('SELECT password_hash FROM users');
    assert.ok(row!.password_hash.startsWith('$2'));
    assert.equal(await bcrypt.compare('a-brand-new-one', row!.password_hash), true);
  });

  it('signs out every other device but keeps this one signed in with a fresh session', async () => {
    const phone = await sign_up('alice');
    const laptop = (await call(users.post_users_login, { username: 'alice', password: PASSWORD })).body as Session;
    assert.equal((await refresh_tokens(phone.user.id)).length, 2);

    const res = await call(users.put_users_me_password, { currentPassword: PASSWORD, newPassword: 'a-brand-new-one' }, phone.user.id);
    const fresh = res.body as Session;
    assert.equal((await refresh_tokens(phone.user.id)).length, 1, 'only the new session is left');

    // The old refresh tokens are dead, the new one works
    assert.equal((await call(users.post_users_refresh, { refreshToken: phone.refreshToken })).statusCode, 401);
    assert.equal((await call(users.post_users_refresh, { refreshToken: laptop.refreshToken })).statusCode, 401);
    assert.equal((await call(users.post_users_refresh, { refreshToken: fresh.refreshToken })).statusCode, 200);
  });

  it("leaves other people's sessions alone", async () => {
    const alice = await sign_up('alice');
    const bob = await sign_up('bob');
    await call(users.put_users_me_password, { currentPassword: PASSWORD, newPassword: 'a-brand-new-one' }, alice.user.id);
    assert.equal((await refresh_tokens(bob.user.id)).length, 1);
    assert.equal((await call(users.post_users_refresh, { refreshToken: bob.refreshToken })).statusCode, 200);
  });
});

describe('profile picture', () => {
  it('is saved, served back byte for byte, and removed', async () => {
    const { user } = await sign_up('alice');
    const saved = (await call(users.put_users_me_avatar, JPEG, user.id)).body as Session['user'];
    assert.match(saved.avatarUrl!, new RegExp(`^/api/users/${user.id}/avatar\\?v=\\d{13}$`));

    const served = await call(users.get_users_avatar, {}, undefined, { id: String(user.id) });
    assert.equal(served.statusCode, 200);
    assert.deepEqual(served.body, JPEG);
    assert.equal(served.headers['content-type'], 'image/jpeg');

    // It rides along in the session too, and a new picture changes the address
    const refreshed = (await call(users.post_users_refresh, { refreshToken: (await sign_up('zed')).refreshToken })).body as Session;
    assert.equal(refreshed.user.avatarUrl, null);
    const second = (await call(users.put_users_me_avatar, Buffer.concat([JPEG, Buffer.from([1])]), user.id)).body as Session['user'];
    assert.notEqual(second.avatarUrl, saved.avatarUrl);

    const removed = (await call(users.delete_users_me_avatar, {}, user.id)).body as Session['user'];
    assert.equal(removed.avatarUrl, null);
    assert.equal((await call(users.get_users_avatar, {}, undefined, { id: String(user.id) })).statusCode, 404);
  });

  it("doesn't put the picture's bytes in the list of users or in the session", async () => {
    const { user } = await sign_up('alice');
    await call(users.put_users_me_avatar, JPEG, user.id);
    const listed = (await call(users.get_users, {}, user.id)).body;
    assert.ok(!JSON.stringify(listed).includes('"avatar"'));
    assert.ok(!JSON.stringify(listed).includes('password_hash'));
  });
});

describe('the routes, over real HTTP', () => {
  async function serve() {
    const app = express();
    app.use(express.json());
    register_users_api(app);
    // The same last-resort handler as server.ts, so an oversized body answers in JSON
    app.use((err: { status?: number; message: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(err.status ?? 500).json({ error: err.message });
    });
    const server = await new Promise<import('node:http').Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { base, close: () => new Promise<void>((resolve) => { server.close(() => resolve()); }) };
  }

  it('takes a picture as the raw body, refuses a wrong type or an oversized one, and needs a sign-in', async () => {
    const { token, user } = await sign_up('alice');
    const { base, close } = await serve();
    try {
      const put = (body: Buffer | string, type: string, auth = true) =>
        fetch(`${base}/api/users/me/avatar`, { method: 'PUT', headers: { 'Content-Type': type, ...(auth ? { Authorization: `Bearer ${token}` } : {}) }, body: new Uint8Array(Buffer.from(body)) });

      assert.equal((await put(JPEG, 'image/jpeg')).status, 200);
      const image = await fetch(`${base}/api/users/${user.id}/avatar`);
      assert.equal(image.status, 200);
      assert.equal(image.headers.get('content-type'), 'image/jpeg');
      assert.deepEqual(Buffer.from(await image.arrayBuffer()), JPEG);

      assert.equal((await put(JPEG, 'image/jpeg', false)).status, 401);
      assert.equal((await put(JPEG, 'text/html')).status, 400, 'not an image type, so the body is never read');
      assert.equal((await put('<script>alert(1)</script>', 'image/jpeg')).status, 400, 'labelled as a JPEG but is not one');
      assert.equal((await put(Buffer.concat([JPEG, Buffer.alloc(600 * 1024)]), 'image/jpeg')).status, 413);
    }
    finally {
      await close();
    }
  });

  it('changes the password over HTTP, with the current one in the body', async () => {
    const { token } = await sign_up('alice');
    const { base, close } = await serve();
    try {
      const put = (body: unknown) => fetch(`${base}/api/users/me/password`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
      });
      const wrong = await put({ currentPassword: 'nope-nope-nope', newPassword: 'a-brand-new-one' });
      assert.equal(wrong.status, 403);
      assert.deepEqual(await wrong.json(), { error: 'Your current password is incorrect.' });
      assert.equal((await put({ currentPassword: PASSWORD, newPassword: 'a-brand-new-one' })).status, 200);
    }
    finally {
      await close();
    }
  });
});

describe('databases made before these columns', () => {
  it('get them when the server starts', async () => {
    await db.query('ALTER TABLE users DROP COLUMN display_name, DROP COLUMN avatar, DROP COLUMN avatar_type, DROP COLUMN avatar_updated_at');
    await initDatabase();
    const columns = await db.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_name = 'users' AND column_name IN ('display_name', 'avatar', 'avatar_type', 'avatar_updated_at')");
    assert.equal(columns.length, 4);
  });
});
