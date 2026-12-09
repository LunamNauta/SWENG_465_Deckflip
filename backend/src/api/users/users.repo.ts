// SQL for the users and refresh_tokens tables. password_hash is a bcrypt hash; it never leaves the backend
import { query } from '../../core/db.ts';

export interface User {
  id: number;
  username: string;
  email: string;
  password_hash?: string; // Included so we can verify the hash during login
  created_at?: string;
  display_name?: string | null; // Null = show the username
  avatar_version?: number | null; // When the picture last changed (ms since 1970), or null if there is none. The picture itself is db_get_avatar
}

// The columns every query below returns for a user, never the password hash or the picture's bytes.
// avatar_version is a float8 so pg gives a number, not a string
const USER_COLUMNS = `id, username, email, created_at, display_name,
  CASE WHEN avatar IS NULL THEN NULL ELSE (EXTRACT(EPOCH FROM avatar_updated_at) * 1000)::float8 END AS avatar_version`;

export async function db_get_users(): Promise<User[]> {
  return await query<User>('SELECT id, username, email, created_at FROM users ORDER BY id DESC');
}

export async function db_get_user_by_username(username: string): Promise<User | null> {
  const rows = await query<User>(
    `SELECT ${USER_COLUMNS}, password_hash FROM users WHERE username = $1 OR email = $1`,
    [username]
  );
  return rows[0] ?? null;
}

export async function db_get_user_by_id(id: number): Promise<User | null> {
  const rows = await query<User>(
    `SELECT ${USER_COLUMNS} FROM users WHERE id = $1`,
    [id]
  );
  return rows[0] ?? null;
}

// The same, with the password hash, for checking a password
export async function db_get_user_with_hash(id: number): Promise<User | null> {
  const rows = await query<User>(`SELECT ${USER_COLUMNS}, password_hash FROM users WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

/*
 * Change a user's display name and/or email. A field that is undefined is left alone; a null display name clears it.
 * Throws Postgres's unique violation (code 23505) if the email is another account's. An email is also refused if it is another
 * account's username, because sign-in accepts either one in the same box and the two would be ambiguous.
 *
 * @returns {Promise<User | null>} The updated user, or null if the email is taken as a username, or there is no such user
 */
export async function db_update_profile(id: number, change: { displayName?: string | null; email?: string }): Promise<User | null> {
  const setDisplayName = change.displayName !== undefined;
  const rows = await query<User>(
    `UPDATE users
        SET display_name = CASE WHEN $2::boolean THEN $3::text ELSE display_name END,
            email = COALESCE($4::text, email)
      WHERE id = $1
        AND ($4::text IS NULL OR NOT EXISTS (SELECT 1 FROM users other WHERE other.id <> $1 AND other.username = $4::text))
      RETURNING ${USER_COLUMNS}`,
    [id, setDisplayName, setDisplayName ? change.displayName ?? null : null, change.email ?? null],
  );
  return rows[0] ?? null;
}

// Save a new password hash, and sign the account out everywhere: every refresh token goes. Done together, so a changed
// password never leaves an old session able to renew itself
export async function db_set_password(id: number, passwordHash: string): Promise<void> {
  await query('UPDATE users SET password_hash = $2 WHERE id = $1', [id, passwordHash]);
  await query('DELETE FROM refresh_tokens WHERE user_id = $1', [id]);
}

// Save the profile picture's file, replacing any earlier one. Returns the user, or null if there is no such user
export async function db_set_avatar(id: number, image: Buffer, contentType: string): Promise<User | null> {
  const rows = await query<User>(
    `UPDATE users SET avatar = $2, avatar_type = $3, avatar_updated_at = clock_timestamp() WHERE id = $1 RETURNING ${USER_COLUMNS}`,
    [id, image, contentType],
  );
  return rows[0] ?? null;
}

export async function db_clear_avatar(id: number): Promise<User | null> {
  const rows = await query<User>(
    `UPDATE users SET avatar = NULL, avatar_type = NULL, avatar_updated_at = NULL WHERE id = $1 RETURNING ${USER_COLUMNS}`,
    [id],
  );
  return rows[0] ?? null;
}

// The picture's file and type, or null if the user has none
export async function db_get_avatar(id: number): Promise<{ image: Buffer; contentType: string } | null> {
  const rows = await query<{ avatar: Buffer; avatar_type: string }>(
    'SELECT avatar, avatar_type FROM users WHERE id = $1 AND avatar IS NOT NULL',
    [id],
  );
  const row = rows[0];
  return row ? { image: row.avatar, contentType: row.avatar_type } : null;
}

export async function db_save_refresh_token(userId: number, tokenHash: string, expiresAt: Date): Promise<void> {
  await query(
    'INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
    [userId, tokenHash, expiresAt]
  );
}

export async function db_find_refresh_token(tokenHash: string): Promise<{ user_id: number; expires_at: string } | null> {
  const rows = await query<{ user_id: number; expires_at: string }>(
    'SELECT user_id, expires_at FROM refresh_tokens WHERE token_hash = $1',
    [tokenHash]
  );
  return rows[0] ?? null;
}

export async function db_delete_refresh_token(tokenHash: string): Promise<void> {
  await query('DELETE FROM refresh_tokens WHERE token_hash = $1', [tokenHash]);
}

export async function db_create_user(username: string, email: string, passwordHash: string): Promise<User> {
  const rows = await query<User>(
    `INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3) RETURNING ${USER_COLUMNS}`,
    [username, email, passwordHash]
  );
  return rows[0]!;
}
