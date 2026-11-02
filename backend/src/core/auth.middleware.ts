// Login check for protected routes. The access token comes from sign in / sign up (users.controller.ts)
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from './config.ts';

// Read once at startup, so a missing JWT_SECRET stops the server instead of failing every request
const JWT_SECRET = config.jwtSecret;

// Put this before any route that needs a logged-in user, e.g. app.get('/api/drafts', requireAuth, get_drafts)
// It checks the 'Authorization: Bearer <token>' header from sign in / sign up.
// If the token is valid, the user's id is saved in res.locals.userId for the controller to use,
// and the whole decoded token in res.locals.tokenPayload.
// If not, it responds 401 and the controller never runs.
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or malformed token.' });
    return;
  }

  const token = authHeader.split(' ')[1] || '';

  try {
    // The token was created in users.controller.ts with { id, username }
    const decoded = jwt.verify(token, JWT_SECRET);
    if (typeof decoded !== 'object' || typeof decoded.id !== 'number') {
      res.status(401).json({ error: 'Invalid token.' });
      return;
    }

    res.locals.userId = decoded.id;
    res.locals.tokenPayload = decoded;
    next();
  }
  catch (err) {
    // Token is expired, forged, or invalid
    res.status(401).json({ error: 'Invalid or expired token.' });
  }
}
