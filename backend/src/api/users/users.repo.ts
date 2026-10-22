// SQL for the users and refresh_tokens tables. password_hash is a bcrypt hash; it never leaves the backend
import { query } from '../../core/db.ts';

export interface User {
  id: number;
  username: string;
  email: string;
  password_hash?: string; // Included so we can verify the hash during login
  created_at?: string;
}

export async function db_get_users(): Promise<User[]> {
  return await query<User>('SELECT id, username, email, created_at FROM users ORDER BY id DESC');
}

export async function db_get_user_by_username(username: string): Promise<User | null> {
  const rows = await query<User>(
    'SELECT id, username, email, password_hash, created_at FROM users WHERE username = $1 OR email = $1',
    [username]
  );
  return rows[0] ?? null;
}

export async function db_get_user_by_id(id: number): Promise<User | null> {
  const rows = await query<User>(
    'SELECT id, username, email, created_at FROM users WHERE id = $1',
    [id]
  );
  return rows[0] ?? null;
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
    'INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3) RETURNING id, username, email, created_at',
    [username, email, passwordHash]
  );
  return rows[0]!;
}
