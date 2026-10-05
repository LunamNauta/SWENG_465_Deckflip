import type { Request, Response } from 'express';
import { db_create_user, db_get_user_by_username, db_get_users } from "./users.repo.ts";
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is not defined.');
}

export interface User {
  id: number;
  username: string;
  email: string;
  password_hash?: string; // Included so we can verify the hash during login
  created_at?: string;
}

// GET /api/users - Retrieve all users
export async function get_users(_req: Request, res: Response): Promise<void> {
  try {
    const users = await db_get_users();
    res.status(200).json(users);
  }
  catch (err) {
    res.status(500).json({ error: (err as Error).message });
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

    const token = jwt.sign(
      { id: newUser.id, username: newUser.username },
      JWT_SECRET as string,
      { expiresIn: '24h' }
    );

    res.status(201).json({ user: newUser, token });
  } 
  catch (err: any) {
    if (err.code === '23505') {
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

    const token = jwt.sign(
      { id: user.id, username: user.username },
      JWT_SECRET as string,
      { expiresIn: '24h' }
    );

    // Success response (excluding password hash)
    res.status(200).json({
      message: 'Sign in successful',
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
      },
    });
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
    const decoded = jwt.verify(token, JWT_SECRET as string);
    res.status(200).json({ valid: true, user: decoded });
  } 
  catch (err) {
    // Token is expired, forged, or invalid
    res.status(401).json({ error: 'Invalid or expired token.' });
  }
}
