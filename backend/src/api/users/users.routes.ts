import express from 'express';
import type { Express } from 'express';
import { requireAuth } from '../../core/auth.middleware.ts';
import {
  delete_users_me_avatar, get_users, get_users_avatar, get_users_me, get_users_verify, MAX_AVATAR_BYTES, post_users, post_users_login,
  post_users_logout, post_users_refresh, put_users_me, put_users_me_avatar, put_users_me_password,
} from './users.controller.ts';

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

  // GET /api/users/me - The signed-in user's account details
  app.get('/api/users/me', requireAuth, get_users_me);

  // PUT /api/users/me - Change display name and/or email
  app.put('/api/users/me', requireAuth, put_users_me);

  // PUT /api/users/me/password - Change the password (needs the current one)
  app.put('/api/users/me/password', requireAuth, put_users_me_password);

  // PUT /api/users/me/avatar - Save the profile picture. The body is the image file. requireAuth runs first, so an
  // anonymous request never has its body read
  app.put(
    '/api/users/me/avatar',
    requireAuth,
    express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_AVATAR_BYTES }),
    put_users_me_avatar,
  );

  // DELETE /api/users/me/avatar - Remove the profile picture
  app.delete('/api/users/me/avatar', requireAuth, delete_users_me_avatar);

  // GET /api/users/:id/avatar - A profile picture, for <img> tags. Public
  app.get('/api/users/:id/avatar', get_users_avatar);
}
