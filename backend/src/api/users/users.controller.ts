// Accounts and sign-in sessions.
// A session is two tokens (see frontend/src/auth/session.ts for how the browser keeps them):
//   access token:  a JWT that lasts 15 minutes, sent as 'Authorization: Bearer <token>' and checked by core/auth.middleware.ts
//   refresh token: random, lasts 30 days ("stay signed in") or 12 hours, traded at /api/users/refresh for a new pair.
//                  Only its sha256 hash is stored (refresh_tokens table), so a database leak can't be used to sign in

import { createHash, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import {
  db_create_user,
  db_delete_refresh_token,
  db_find_refresh_token,
  db_get_user_by_id,
  db_get_user_by_username,
  db_get_users,
  db_save_refresh_token,
} from './users.repo.ts';
import type { User } from './users.repo.ts';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import { config } from '../../core/config.ts';

// Read once at startup, so a missing JWT_SECRET stops the server instead of failing every request
const JWT_SECRET = config.jwtSecret;

const ACCESS_TOKEN_TTL = '15m';
const REMEMBER_REFRESH_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_REFRESH_MS = 12 * 60 * 60 * 1000;

function public_user(user: User) {
  return { id: user.id, username: user.username, email: user.email };
}

function hash_refresh_token(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

async function issue_session(user: User, expiresAt: Date) {
  const token = jwt.sign(
    { id: user.id, username: user.username },
    JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_TTL }
  );

  const refreshToken = randomBytes(32).toString('hex');
  await db_save_refresh_token(user.id, hash_refresh_token(refreshToken), expiresAt);

  return { token, refreshToken, user: public_user(user) };
}

function refresh_expiry(remember: boolean) {
  return new Date(Date.now() + (remember ? REMEMBER_REFRESH_MS : SESSION_REFRESH_MS));
}

// GET /api/users - Retrieve all users
export async function get_users(_req: Request, res: Response): Promise<void> {
  try {
    const users = await db_get_users();
    res.status(200).json(users);
  }
  catch (err) {
    console.error('Failed to get users:', err);
    res.status(500).json({ error: 'Failed to get users.' });
  }
};

// POST /api/users - Create a new user (Sign Up)
export async function post_users(req: Request, res: Response): Promise<void> {
  const { username, email, password } = req.body;

  if (!username || typeof username !== 'string') {
    res.status(400).json({ error: 'Missing or invalid username.' });
    return;
  }

  if (!email || typeof email !== 'string') {
    res.status(400).json({ error: 'Missing or invalid email.' });
    return;
  }

  if (!password || typeof password !== 'string') {
    res.status(400).json({ error: 'Missing or invalid password.' });
    return;
  }

  try {
    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    const newUser = await db_create_user(username.trim(), email.trim(), passwordHash);
    const session = await issue_session(newUser, refresh_expiry(req.body.remember === true));

    res.status(201).json(session);
  } 
  catch (err) {
    // 23505 is Postgres's unique violation: the username or email is taken
    if ((err as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'Username or email already exists.' });
      return;
    }
    res.status(500).json({ error: 'Failed to create user account.' });
  }
}

// POST /api/users/login - Authenticate user (Sign In)
export async function post_users_login(req: Request, res: Response): Promise<void> {
  const { username, password } = req.body;

  if (!username || typeof username !== 'string') {
    res.status(400).json({ error: 'Missing or invalid username.' });
    return;
  }

  if (!password || typeof password !== 'string') {
    res.status(400).json({ error: 'Missing or invalid password.' });
    return;
  }

  try {
    const user = await db_get_user_by_username(username.trim());

    if (!user || !user.password_hash) {
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    // Compare submitted password against the stored bcrypt hash
    const passwordMatch = await bcrypt.compare(password, user.password_hash);

    if (!passwordMatch) {
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    const session = await issue_session(user, refresh_expiry(req.body.remember === true));
    res.status(200).json({ message: 'Sign in successful', ...session });
  }
  catch (err) {
    res.status(500).json({ error: 'Internal server error during sign in.' });
  }
}

// GET /api/users/verify - Verify JWT session on page load
export function get_users_verify(req: Request, res: Response): void {
  const authHeader = req.headers.authorization;
    
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or malformed token.' });
    return;
  }

  const token = authHeader.split(' ')[1] || "";

  try {
    // If this succeeds, the token is valid and not expired
    const decoded = jwt.verify(token, JWT_SECRET);
    res.status(200).json({ valid: true, user: decoded });
  } 
  catch (err) {
    // Token is expired, forged, or invalid
    res.status(401).json({ error: 'Invalid or expired token.' });
  }
}

// POST /api/users/refresh - Trade a refresh token for a new access token
export async function post_users_refresh(req: Request, res: Response): Promise<void> {
  const { refreshToken } = req.body;

  if (!refreshToken || typeof refreshToken !== 'string') {
    res.status(400).json({ error: 'Missing refresh token.' });
    return;
  }

  const tokenHash = hash_refresh_token(refreshToken);

  try {
    const stored = await db_find_refresh_token(tokenHash);
    if (!stored || new Date(stored.expires_at).getTime() <= Date.now()) {
      await db_delete_refresh_token(tokenHash);
      res.status(401).json({ error: 'Invalid or expired refresh token.' });
      return;
    }

    const user = await db_get_user_by_id(stored.user_id);
    if (!user) {
      await db_delete_refresh_token(tokenHash);
      res.status(401).json({ error: 'Invalid or expired refresh token.' });
      return;
    }

    const expiresAt = new Date(stored.expires_at);
    await db_delete_refresh_token(tokenHash);
    const session = await issue_session(user, expiresAt);
    res.status(200).json(session);
  }
  catch (err) {
    res.status(500).json({ error: 'Internal server error during token refresh.' });
  }
}

// POST /api/users/logout - Revoke the refresh token for this device
export async function post_users_logout(req: Request, res: Response): Promise<void> {
  const { refreshToken } = req.body;

  if (refreshToken && typeof refreshToken === 'string') {
    try {
      await db_delete_refresh_token(hash_refresh_token(refreshToken));
    }
    catch (err) {
      res.status(500).json({ error: 'Failed to end the session.' });
      return;
    }
  }

  res.status(200).json({ message: 'Signed out.' });
}
