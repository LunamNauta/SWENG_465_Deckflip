import type { Express } from 'express';
import { get_users, get_users_verify, post_users, post_users_login } from './users.controller.ts';

export function register_users_api(app: Express): void {
  // GET /api/users - Retrieve all users
  app.get('/api/users', get_users);

  // POST /api/users - Create a new user (Sign Up)
  app.post('/api/users', post_users);

  // POST /api/users/login - Authenticate user (Sign In)
  app.post('/api/users/login', post_users_login);

  // GET /api/users/verify - Verify JWT session on page load
  app.get('/api/users/verify', get_users_verify);
}
