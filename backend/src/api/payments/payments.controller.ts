// Paying for an accepted offer, and the seller's Stripe account that receives the money.
// Data flow: Integrations and Offers screens -> /api/payments -> here (reads the request) -> payments.service.ts (the rules)
//   -> payments.repo.ts and integrations/stripe-connect.ts. Stripe tells us a payment finished through the webhook in api/stripe/
// Every route needs a logged-in user, so requireAuth has set res.locals.userId

import type { Request, Response } from 'express';
import { logger } from '../../core/logger.ts';
import { is_db_id } from '../../core/validation.ts';
import {
  get_account_status, open_dashboard, PaymentError, start_checkout, start_onboarding, sync_payment,
} from './payments.service.ts';

const log = logger('payments');

// Runs the service call and answers with its result. PaymentError carries its own status; anything else is a 500
async function answer(res: Response, what: string, run: () => Promise<unknown>): Promise<void> {
  try {
    res.json(await run());
  }
  catch (err) {
    if (err instanceof PaymentError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    log.error(`Failed to ${what}`, err);
    res.status(500).json({ error: `Failed to ${what}.` });
  }
}

// GET /api/payments/account - Whether the user can receive payments, asking Stripe again if they haven't finished setting up
export async function get_account(_req: Request, res: Response): Promise<void> {
  await answer(res, 'load the payment account', () => get_account_status(res.locals.userId));
}

// POST /api/payments/account/onboarding - Where to send the user to set up (or finish setting up) their Stripe account
export async function post_onboarding(_req: Request, res: Response): Promise<void> {
  await answer(res, 'start payment setup', async () => ({ url: await start_onboarding(res.locals.userId) }));
}

// POST /api/payments/account/dashboard - Where to send a connected user to see their payouts on Stripe
export async function post_dashboard(_req: Request, res: Response): Promise<void> {
  await answer(res, 'open the payment dashboard', async () => ({ url: await open_dashboard(res.locals.userId) }));
}

// POST /api/payments/checkout - Where to send the buyer to pay for an accepted offer. The price is the offer's, not the request's
export async function post_checkout(req: Request, res: Response): Promise<void> {
  const { offerId } = (req.body ?? {}) as Record<string, unknown>;
  if (!is_db_id(offerId)) {
    res.status(400).json({ error: 'Missing or invalid offerId.' });
    return;
  }
  await answer(res, 'start the payment', async () => ({ url: await start_checkout(res.locals.userId, offerId) }));
}

// POST /api/payments/sync - Ask Stripe whether a waiting payment finished. For when the buyer comes back from Stripe's page
export async function post_sync(req: Request, res: Response): Promise<void> {
  const { offerId } = (req.body ?? {}) as Record<string, unknown>;
  if (!is_db_id(offerId)) {
    res.status(400).json({ error: 'Missing or invalid offerId.' });
    return;
  }
  await answer(res, 'check the payment', async () => {
    await sync_payment(res.locals.userId, offerId);
    return { synced: true };
  });
}
