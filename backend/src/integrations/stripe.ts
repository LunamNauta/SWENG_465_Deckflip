// Stripe payments client. Used by api/stripe/ for checkout, invoices and the payment webhook
import { randomBytes } from 'node:crypto';
import Stripe from 'stripe';
import { config } from '../core/config.ts';

// Node SDK 23 defaults to API version 2026-09-30.endive.
const API_VERSION = '2026-09-30.endive';

let client: Stripe | undefined;
let client_key = '';

export function stripe_configured(): boolean {
  return Boolean(config.stripeSecretKey);
}

// Signature checks use the webhook secret. They do not need the account API key.
export function verify_stripe_webhook(body: Buffer | string, signature: string, secret: string): Stripe.Event {
  const key = config.stripeSecretKey || 'sk_test_webhook_verify';
  return new Stripe(key, { apiVersion: API_VERSION }).webhooks.constructEvent(body, signature, secret);
}

export function stripe_client(): Stripe {
  const key = config.stripeSecretKey;
  if (!key) {
    throw new Error('STRIPE_SECRET_KEY is not set');
  }
  if (!client || client_key !== key) {
    client = new Stripe(key, { apiVersion: API_VERSION });
    client_key = key;
  }
  return client;
}

// Stripe asks each checkout integration to send a stable name plus 8 random letters.
export function integration_identifier(prefix: string): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz';
  const bytes = randomBytes(8);
  const suffix = Array.from(bytes, byte => alphabet[byte % alphabet.length]).join('');
  return `${prefix}_${suffix}`;
}
