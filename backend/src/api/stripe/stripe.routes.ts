import type { Express } from 'express';
import { requireAuth } from '../../core/auth.middleware.ts';
import { post_checkout, post_invoice } from './stripe.controller.ts';

export function register_stripe_api(app: Express): void {
  app.post('/api/stripe/checkout', requireAuth, post_checkout);
  app.post('/api/stripe/invoices', requireAuth, post_invoice);
}
