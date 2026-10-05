import { query } from '../db.ts';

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

export async function db_create_user(username: string, email: string, passwordHash: string): Promise<User> {
  const rows = await query<User>(
    'INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3) RETURNING id, username, email, created_at',
    [username, email, passwordHash]
  );
  return rows[0]!;
}
