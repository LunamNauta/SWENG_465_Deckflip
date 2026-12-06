import type { Express } from 'express';
import { requireAuth } from '../../core/auth.middleware.ts';
import { get_account, post_checkout, post_dashboard, post_onboarding, post_sync } from './payments.controller.ts';

export function register_payments_api(app: Express): void {
  // Every route needs a logged-in user. Money moves on Stripe's pages, not ours: these routes only hand back the address to open

  // GET /api/payments/account - Can the user receive payments yet?
  app.get('/api/payments/account', requireAuth, get_account);

  // POST /api/payments/account/onboarding - Start or finish setting up the user's Stripe account
  app.post('/api/payments/account/onboarding', requireAuth, post_onboarding);

  // POST /api/payments/account/dashboard - Open the user's Stripe dashboard (payouts, bank account)
  app.post('/api/payments/account/dashboard', requireAuth, post_dashboard);

  // POST /api/payments/checkout - Pay for an accepted offer on Stripe's page
  app.post('/api/payments/checkout', requireAuth, post_checkout);

  // POST /api/payments/sync - Re-check a waiting payment with Stripe after the buyer comes back
  app.post('/api/payments/sync', requireAuth, post_sync);
}
