// api/users/users.controller.ts, the signed-in user's own account: display name, email, password and profile picture.
// The password rules are the important part: the current password is required, a wrong guess is counted and limited,
// and a changed password signs every other device out.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcrypt';
import { fake_req, fake_res } from '../helpers/http.ts';
import { mock_src, quiet_app } from '../helpers/mocks.ts';

await quiet_app();

// An in-memory users table and refresh tokens, so no database is needed
interface Row { id: number; username: string; email: string; password_hash: string; display_name: string | null; avatar: Buffer | null; avatar_type: string | null; version: number | null }
const db = { users: [] as Row[], tokens: [] as { user_id: number; hash: string }[], clock: 1000 };

const shown = (row: Row) => ({ id: row.id, username: row.username, email: row.email, display_name: row.display_name, avatar_version: row.avatar ? row.version : null });

mock_src('api/users/users.repo.ts', {
  db_get_users: async () => [],
  db_get_user_by_username: async () => null,
  db_get_user_by_id: async (id: number) => { const row = db.users.find((u) => u.id === id); return row ? shown(row) : null; },
  db_get_user_with_hash: async (id: number) => { const row = db.users.find((u) => u.id === id); return row ? { ...shown(row), password_hash: row.password_hash } : null; },
  db_create_user: async () => { throw new Error('not used'); },
  db_update_profile: async (id: number, change: { displayName?: string | null; email?: string }) => {
    const row = db.users.find((u) => u.id === id);
    if (!row) return null;
    if (change.email !== undefined) {
      if (db.users.some((u) => u.id !== id && u.username === change.email)) return null; // taken as a username
      if (db.users.some((u) => u.id !== id && u.email === change.email)) throw Object.assign(new Error('duplicate'), { code: '23505' });
      row.email = change.email;
    }
    if (change.displayName !== undefined) row.display_name = change.displayName;
    return shown(row);
  },
  db_set_password: async (id: number, hash: string) => {
    db.users.find((u) => u.id === id)!.password_hash = hash;
    db.tokens = db.tokens.filter((t) => t.user_id !== id);
  },
  db_set_avatar: async (id: number, image: Buffer, type: string) => {
    const row = db.users.find((u) => u.id === id);
    if (!row) return null;
    Object.assign(row, { avatar: image, avatar_type: type, version: ++db.clock });
    return shown(row);
  },
  db_clear_avatar: async (id: number) => {
    const row = db.users.find((u) => u.id === id);
    if (!row) return null;
    Object.assign(row, { avatar: null, avatar_type: null, version: null });
    return shown(row);
  },
  db_get_avatar: async (id: number) => {
    const row = db.users.find((u) => u.id === id);
    return row?.avatar ? { image: row.avatar, contentType: row.avatar_type! } : null;
  },
  db_save_refresh_token: async (user_id: number, hash: string) => { db.tokens.push({ user_id, hash }); },
  db_find_refresh_token: async () => null,
  db_delete_refresh_token: async () => undefined,
});

const users = await import('../../src/api/users/users.controller.ts');

const row = async (id: number, username: string, password: string): Promise<Row> => ({
  id, username, email: `${username}@example.com`, password_hash: await bcrypt.hash(password, 4), display_name: null, avatar: null, avatar_type: null, version: null,
});

beforeEach(async () => {
  db.users = [await row(1, 'mark', 'old-password'), await row(2, 'other', 'whatever-pass')];
  db.tokens = [{ user_id: 1, hash: 'phone' }, { user_id: 1, hash: 'laptop' }, { user_id: 2, hash: 'theirs' }];
  users.reset_password_guesses();
});

async function call(handler: (req: never, res: never) => Promise<void>, body: unknown, userId = 1, params: Record<string, string> = {}) {
  const res = fake_res({ userId });
  await handler(fake_req({ body, params }) as never, res as never);
  return res;
}

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);

describe('PUT /api/users/me (display name and email)', () => {
  it('saves a display name, trimmed, and keeps the username', async () => {
    const res = await call(users.put_users_me, { displayName: '  Mark the Seller  ' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { id: 1, username: 'mark', email: 'mark@example.com', displayName: 'Mark the Seller', avatarUrl: null });
  });

  it('clears the display name when it is empty or null', async () => {
    await call(users.put_users_me, { displayName: 'Mark' });
    const blank = await call(users.put_users_me, { displayName: '   ' });
    assert.equal((blank.body as { displayName: unknown }).displayName, null);
    await call(users.put_users_me, { displayName: 'Mark' });
    const none = await call(users.put_users_me, { displayName: null });
    assert.equal((none.body as { displayName: unknown }).displayName, null);
    assert.equal(db.users[0]!.display_name, null);
  });

  it('refuses a display name over 50 characters, or one that is not text', async () => {
    assert.equal((await call(users.put_users_me, { displayName: 'x'.repeat(51) })).statusCode, 400);
    assert.equal((await call(users.put_users_me, { displayName: 7 })).statusCode, 400);
    assert.equal(db.users[0]!.display_name, null);
  });

  it('changes the email', async () => {
    const res = await call(users.put_users_me, { email: ' new@example.com ' });
    assert.equal(res.statusCode, 200);
    assert.equal(db.users[0]!.email, 'new@example.com');
  });

  it('refuses an email that does not look like one', async () => {
    for (const email of ['', 'nope', 'a@b', 'a b@c.d', 5, null, 'x'.repeat(100) + '@example.com']) {
      assert.equal((await call(users.put_users_me, { email })).statusCode, 400, String(email));
    }
    assert.equal(db.users[0]!.email, 'mark@example.com');
  });

  it("answers 409 for another account's email, and for an email that is another account's username", async () => {
    assert.equal((await call(users.put_users_me, { email: 'other@example.com' })).statusCode, 409);
    db.users[1]!.username = 'taken@example.com';
    assert.equal((await call(users.put_users_me, { email: 'taken@example.com' })).statusCode, 409);
    assert.equal(db.users[0]!.email, 'mark@example.com');
  });

  it('needs something to change', async () => {
    assert.equal((await call(users.put_users_me, {})).statusCode, 400);
  });

  it('changes only the signed-in user', async () => {
    await call(users.put_users_me, { displayName: 'Mark', email: 'm@example.com' });
    assert.equal(db.users[1]!.display_name, null);
    assert.equal(db.users[1]!.email, 'other@example.com');
  });
});

describe('PUT /api/users/me/password', () => {
  const change = (body: Record<string, unknown>, userId = 1) => call(users.put_users_me_password, body, userId);

  it('changes the password when the current one is right, and the new one works with bcrypt', async () => {
    const res = await change({ currentPassword: 'old-password', newPassword: 'brand-new-pass' });
    assert.equal(res.statusCode, 200);
    assert.ok(await bcrypt.compare('brand-new-pass', db.users[0]!.password_hash));
    assert.ok(!(await bcrypt.compare('old-password', db.users[0]!.password_hash)));
  });

  it('refuses a wrong current password with 403 (not 401, which the app reads as an expired sign-in) and changes nothing', async () => {
    const before = db.users[0]!.password_hash;
    const res = await change({ currentPassword: 'wrong', newPassword: 'brand-new-pass' });
    assert.equal(res.statusCode, 403);
    assert.deepEqual(res.body, { error: 'Your current password is incorrect.' });
    assert.equal(db.users[0]!.password_hash, before);
    assert.equal(db.tokens.length, 3);
  });

  it('needs the current password at all', async () => {
    for (const currentPassword of [undefined, '', 5, null]) {
      assert.equal((await change({ currentPassword, newPassword: 'brand-new-pass' })).statusCode, 400, String(currentPassword));
    }
  });

  it('refuses a new password that is short, the same as the old one, or longer than bcrypt reads', async () => {
    assert.equal((await change({ currentPassword: 'old-password', newPassword: 'short' })).statusCode, 400);
    assert.equal((await change({ currentPassword: 'old-password', newPassword: 'old-password' })).statusCode, 400);
    assert.equal((await change({ currentPassword: 'old-password', newPassword: 'x'.repeat(73) })).statusCode, 400);
    assert.equal((await change({ currentPassword: 'old-password', newPassword: 'é'.repeat(37) })).statusCode, 400); // 74 bytes
    assert.ok(await bcrypt.compare('old-password', db.users[0]!.password_hash));
  });

  it("signs the user out of every other device, and hands this one a new session", async () => {
    const res = await change({ currentPassword: 'old-password', newPassword: 'brand-new-pass', remember: true });
    const body = res.body as { token: string; refreshToken: string; user: { username: string } };
    assert.equal(body.user.username, 'mark');
    assert.ok(body.token && body.refreshToken);
    // The old tokens are gone, so the other user's one stays and this user has only the new one
    assert.deepEqual(db.tokens.filter((t) => t.user_id === 1).length, 1);
    assert.equal(db.tokens.filter((t) => t.user_id === 2).length, 1);
  });

  it('never puts the password hash in the answer', async () => {
    const res = await change({ currentPassword: 'old-password', newPassword: 'brand-new-pass' });
    assert.ok(!JSON.stringify(res.body).includes('$2'));
  });

  it('stops answering after 5 wrong guesses, even for the right password, until the window passes', async () => {
    for (let i = 0; i < 5; i++) assert.equal((await change({ currentPassword: `guess${i}`, newPassword: 'brand-new-pass' })).statusCode, 403);
    assert.equal((await change({ currentPassword: 'guess6', newPassword: 'brand-new-pass' })).statusCode, 429);
    assert.equal((await change({ currentPassword: 'old-password', newPassword: 'brand-new-pass' })).statusCode, 429);
    assert.ok(await bcrypt.compare('old-password', db.users[0]!.password_hash));
  });

  it("counts guesses per user, so one person's wrong guesses don't lock out another", async () => {
    for (let i = 0; i < 5; i++) await change({ currentPassword: `guess${i}`, newPassword: 'brand-new-pass' });
    assert.equal((await change({ currentPassword: 'whatever-pass', newPassword: 'brand-new-pass' }, 2)).statusCode, 200);
  });

  it('forgets earlier wrong guesses after a successful change', async () => {
    for (let i = 0; i < 4; i++) await change({ currentPassword: `guess${i}`, newPassword: 'brand-new-pass' });
    assert.equal((await change({ currentPassword: 'old-password', newPassword: 'brand-new-pass' })).statusCode, 200);
    assert.equal((await change({ currentPassword: 'wrong', newPassword: 'another-new-pass' })).statusCode, 403);
  });
});

describe('profile picture', () => {
  const save = (image: unknown) => call(users.put_users_me_avatar, image);

  it('saves a JPEG, PNG or WebP and gives back an address that changes with each picture', async () => {
    const first = (await save(JPEG)).body as { avatarUrl: string };
    assert.match(first.avatarUrl, /^\/api\/users\/1\/avatar\?v=\d+$/);
    for (const image of [PNG, WEBP]) assert.equal((await save(image)).statusCode, 200);
    const last = (await save(JPEG)).body as { avatarUrl: string };
    assert.notEqual(last.avatarUrl, first.avatarUrl);
  });

  it('refuses anything that is not really one of those images, whatever it was labelled', async () => {
    const html = Buffer.from('<script>alert(1)</script>');
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const gif = Buffer.from('GIF89a......');
    for (const bad of [html, svg, gif, Buffer.alloc(0), {}, 'text', undefined]) {
      assert.equal((await save(bad)).statusCode, 400, String(bad));
    }
    assert.equal(db.users[0]!.avatar, null);
  });

  it('removes the picture', async () => {
    await save(JPEG);
    const res = await call(users.delete_users_me_avatar, {});
    assert.equal((res.body as { avatarUrl: unknown }).avatarUrl, null);
    assert.equal(db.users[0]!.avatar, null);
  });

  it('serves the picture with its type, cached for good, and never lets the browser guess a type', async () => {
    await save(PNG);
    const res = await call(users.get_users_avatar, {}, 99, { id: '1' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, PNG);
    assert.equal(res.headers['content-type'], 'image/png');
    assert.match(String(res.headers['cache-control']), /immutable/);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
  });

  it('answers 404 for a user with no picture, an unknown user, or a nonsense id', async () => {
    for (const id of ['2', '99', 'abc', '-1', '0', '1.5', '99999999999']) {
      assert.equal((await call(users.get_users_avatar, {}, 99, { id })).statusCode, 404, id);
    }
  });
});

describe('GET /api/users/me', () => {
  it('returns the signed-in user, with display name and picture address', async () => {
    await call(users.put_users_me, { displayName: 'Mark' });
    await call(users.put_users_me_avatar, JPEG);
    const body = (await call(users.get_users_me, {})).body as Record<string, unknown>;
    assert.equal(body.displayName, 'Mark');
    assert.match(String(body.avatarUrl), /^\/api\/users\/1\/avatar\?v=/);
    assert.ok(!('password_hash' in body));
  });

  it('answers 404 for a user who is gone', async () => {
    assert.equal((await call(users.get_users_me, {}, 99)).statusCode, 404);
  });
});
