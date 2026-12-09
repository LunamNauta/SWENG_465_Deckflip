// Accounts and sign-in sessions.
// A session is two tokens (see frontend/src/auth/session.ts for how the browser keeps them):
//   access token:  a JWT that lasts 15 minutes, sent as 'Authorization: Bearer <token>' and checked by core/auth.middleware.ts
//   refresh token: random, lasts 30 days ("stay signed in") or 12 hours, traded at /api/users/refresh for a new pair.
//                  Only its sha256 hash is stored (refresh_tokens table), so a database leak can't be used to sign in

import { createHash, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import {
  db_clear_avatar,
  db_create_user,
  db_delete_refresh_token,
  db_find_refresh_token,
  db_get_avatar,
  db_get_user_by_id,
  db_get_user_with_hash,
  db_get_user_by_username,
  db_get_users,
  db_save_refresh_token,
  db_set_avatar,
  db_set_password,
  db_update_profile,
} from './users.repo.ts';
import type { User } from './users.repo.ts';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import { config } from '../../core/config.ts';
import { is_filled } from '../../core/validation.ts';
import { logger } from '../../core/logger.ts';

const log = logger('users');

// Read once at startup, so a missing JWT_SECRET stops the server instead of failing every request
const JWT_SECRET = config.jwtSecret;

const ACCESS_TOKEN_TTL = '15m';
const REMEMBER_REFRESH_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_REFRESH_MS = 12 * 60 * 60 * 1000;

// What the browser keeps about the signed-in user. displayName is null until they set one (show the username then).
// avatarUrl is null without a picture; its ?v= changes with the picture, so a new one is never hidden by the browser's cache
export function public_user(user: User) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    displayName: user.display_name ?? null,
    avatarUrl: user.avatar_version == null ? null : `/api/users/${user.id}/avatar?v=${Math.round(user.avatar_version)}`,
  };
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
    log.error('Failed to get users', err);
    res.status(500).json({ error: 'Failed to get users.' });
  }
};

// POST /api/users - Create a new user (Sign Up)
export async function post_users(req: Request, res: Response): Promise<void> {
  const { username, email, password } = req.body;

  if (!is_filled(username)) {
    res.status(400).json({ error: 'Missing or invalid username.' });
    return;
  }

  if (!is_filled(email)) {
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
    log.error('Failed to create user', err);
    res.status(500).json({ error: 'Failed to create user account.' });
  }
}

// POST /api/users/login - Authenticate user (Sign In)
export async function post_users_login(req: Request, res: Response): Promise<void> {
  const { username, password } = req.body;

  if (!is_filled(username)) {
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
    log.error('Failed to sign in', err);
    res.status(500).json({ error: 'Internal server error during sign in.' });
  }
}

// GET /api/users/verify - Verify JWT session on page load. requireAuth has already checked the token
export function get_users_verify(_req: Request, res: Response): void {
  res.status(200).json({ valid: true, user: res.locals.tokenPayload });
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
    log.error('Failed to refresh session', err);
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
      log.error('Failed to sign out', err);
      res.status(500).json({ error: 'Failed to end the session.' });
      return;
    }
  }

  res.status(200).json({ message: 'Signed out.' });
}

//------------------------------
// The signed-in user's own account
//------------------------------

const MAX_DISPLAY_NAME = 50;
const MAX_EMAIL = 100;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// A new password has to be at least this long. bcrypt only reads the first 72 bytes, so a longer one is refused
// instead of being quietly cut short
export const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72;

// The largest picture the server keeps. The Profile screen sends a 256 pixel square JPEG, about 20 KB
export const MAX_AVATAR_BYTES = 512 * 1024;

// GET /api/users/me - The signed-in user, as the browser keeps it. Lets another device's changes show up
export async function get_users_me(_req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  try {
    const user = await db_get_user_by_id(userId);
    if (!user) {
      res.status(404).json({ error: 'That account no longer exists.' });
      return;
    }
    res.status(200).json(public_user(user));
  }
  catch (err) {
    log.error('Failed to get the signed-in user', err);
    res.status(500).json({ error: 'Failed to get your account.' });
  }
}

// PUT /api/users/me - Change the display name and/or email. Send only what changes. An empty displayName clears it
export async function put_users_me(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  const { displayName, email } = req.body as { displayName?: unknown; email?: unknown };
  const change: { displayName?: string | null; email?: string } = {};

  if (displayName !== undefined) {
    if (displayName !== null && typeof displayName !== 'string') {
      res.status(400).json({ error: 'Display name must be text.' });
      return;
    }
    const name = (displayName ?? '').trim();
    if (name.length > MAX_DISPLAY_NAME) {
      res.status(400).json({ error: `Display name can be at most ${MAX_DISPLAY_NAME} characters.` });
      return;
    }
    change.displayName = name === '' ? null : name;
  }

  if (email !== undefined) {
    const address = typeof email === 'string' ? email.trim() : '';
    if (!EMAIL_SHAPE.test(address) || address.length > MAX_EMAIL) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    change.email = address;
  }

  if (change.displayName === undefined && change.email === undefined) {
    res.status(400).json({ error: 'Send a displayName or an email to change.' });
    return;
  }

  try {
    const user = await db_update_profile(userId, change);
    if (!user) {
      // Either the email is another account's username, or the account is gone
      const exists = await db_get_user_by_id(userId);
      res.status(exists ? 409 : 404).json({ error: exists ? 'That email is already used by another account.' : 'That account no longer exists.' });
      return;
    }
    res.status(200).json(public_user(user));
  }
  catch (err) {
    // 23505 is Postgres's unique violation: another account has this email
    if ((err as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'That email is already used by another account.' });
      return;
    }
    log.error('Failed to update the profile', err);
    res.status(500).json({ error: 'Failed to save your profile.' });
  }
}

// Wrong "current password" guesses, per user, so a stolen access token can't be used to guess the password.
// Kept in memory: it resets when the server restarts, which is fine for a brake on guessing
const MAX_PASSWORD_GUESSES = 5;
const PASSWORD_GUESS_WINDOW_MS = 15 * 60 * 1000;
const passwordGuesses = new Map<number, number[]>();

function recent_guesses(userId: number): number[] {
  const recent = (passwordGuesses.get(userId) ?? []).filter((time) => Date.now() - time < PASSWORD_GUESS_WINDOW_MS);
  passwordGuesses.set(userId, recent);
  return recent;
}

// For the tests: forget every guess
export function reset_password_guesses(): void {
  passwordGuesses.clear();
}

// PUT /api/users/me/password - Change the password. The current one is required.
// Every other device is signed out (all refresh tokens are deleted); this device gets a new session in the response,
// kept for 30 days if remember is true, else 12 hours. Other devices' access tokens still work until they expire, at most 15 minutes
export async function put_users_me_password(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  const { currentPassword, newPassword, remember } = req.body as { currentPassword?: unknown; newPassword?: unknown; remember?: unknown };

  if (typeof currentPassword !== 'string' || currentPassword === '') {
    res.status(400).json({ error: 'Enter your current password.' });
    return;
  }
  if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
    res.status(400).json({ error: `The new password must be at least ${MIN_PASSWORD_LENGTH} characters.` });
    return;
  }
  if (Buffer.byteLength(newPassword) > MAX_PASSWORD_BYTES) {
    res.status(400).json({ error: `The new password can be at most ${MAX_PASSWORD_BYTES} bytes long.` });
    return;
  }
  if (newPassword === currentPassword) {
    res.status(400).json({ error: 'The new password must be different from the current one.' });
    return;
  }

  if (recent_guesses(userId).length >= MAX_PASSWORD_GUESSES) {
    res.status(429).json({ error: 'Too many wrong passwords. Try again in 15 minutes.' });
    return;
  }

  try {
    const user = await db_get_user_with_hash(userId);
    if (!user?.password_hash) {
      res.status(404).json({ error: 'That account no longer exists.' });
      return;
    }

    // Not a 401: the frontend takes a 401 to mean the sign-in expired. This is a wrong answer, not an expired session
    if (!(await bcrypt.compare(currentPassword, user.password_hash))) {
      recent_guesses(userId).push(Date.now());
      res.status(403).json({ error: 'Your current password is incorrect.' });
      return;
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await db_set_password(userId, passwordHash);
    passwordGuesses.delete(userId);

    const session = await issue_session(user, refresh_expiry(remember === true));
    log.info('Changed a password', { userId });
    res.status(200).json({ message: 'Password changed. Your other devices were signed out.', ...session });
  }
  catch (err) {
    log.error('Failed to change the password', err);
    res.status(500).json({ error: 'Failed to change your password.' });
  }
}

// The image types a profile picture can be, and the first bytes of each. A file's own claim of its type isn't trusted:
// the bytes are checked, because the picture is served back to other people's browsers
function image_type(bytes: Buffer): string | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.length > 12 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

// PUT /api/users/me/avatar - Save the profile picture. The body is the image file itself (JPEG, PNG or WebP), at most 512 KB
export async function put_users_me_avatar(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  const body: unknown = req.body;

  if (!Buffer.isBuffer(body) || body.length === 0) {
    res.status(400).json({ error: 'Send the picture as the request body, with a Content-Type of image/jpeg, image/png or image/webp.' });
    return;
  }
  const type = image_type(body);
  if (!type) {
    res.status(400).json({ error: 'That is not a JPEG, PNG or WebP image.' });
    return;
  }

  try {
    const user = await db_set_avatar(userId, body, type);
    if (!user) {
      res.status(404).json({ error: 'That account no longer exists.' });
      return;
    }
    res.status(200).json(public_user(user));
  }
  catch (err) {
    log.error('Failed to save the profile picture', err);
    res.status(500).json({ error: 'Failed to save your profile picture.' });
  }
}

// DELETE /api/users/me/avatar - Remove the profile picture
export async function delete_users_me_avatar(_req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  try {
    const user = await db_clear_avatar(userId);
    if (!user) {
      res.status(404).json({ error: 'That account no longer exists.' });
      return;
    }
    res.status(200).json(public_user(user));
  }
  catch (err) {
    log.error('Failed to remove the profile picture', err);
    res.status(500).json({ error: 'Failed to remove your profile picture.' });
  }
}

// GET /api/users/:id/avatar - A user's profile picture, as an image. Public, like a storefront: it's an <img> source, and
// the browser can't send the sign-in token with one. The ?v= on the address changes with the picture, so it can be cached for good
export async function get_users_avatar(req: Request, res: Response): Promise<void> {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
    res.status(404).json({ error: 'No such picture.' });
    return;
  }

  try {
    const avatar = await db_get_avatar(id);
    if (!avatar) {
      res.status(404).json({ error: 'No such picture.' });
      return;
    }
    res.set('Content-Type', avatar.contentType);
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.set('X-Content-Type-Options', 'nosniff');
    res.status(200).send(avatar.image);
  }
  catch (err) {
    log.error('Failed to read a profile picture', err);
    res.status(500).json({ error: 'Failed to read the picture.' });
  }
}
