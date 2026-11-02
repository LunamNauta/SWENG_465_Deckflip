import type { Express } from 'express';
import { requireAuth } from '../../core/auth.middleware.ts';
import { get_users, get_users_verify, post_users, post_users_login, post_users_logout, post_users_refresh } from './users.controller.ts';

export function register_users_api(app: Express): void {
  // GET /api/users - Retrieve all users
  app.get('/api/users', requireAuth, get_users);

  // POST /api/users - Create a new user (Sign Up)
  app.post('/api/users', post_users);

  // POST /api/users/login - Authenticate user (Sign In)
  app.post('/api/users/login', post_users_login);

  // GET /api/users/verify - Verify JWT session on page load
  app.get('/api/users/verify', requireAuth, get_users_verify);

  // POST /api/users/refresh - Exchange a refresh token for a new access token
  app.post('/api/users/refresh', post_users_refresh);

  // POST /api/users/logout - Revoke this device's refresh token
  app.post('/api/users/logout', post_users_logout);
}
