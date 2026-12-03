import type { Express } from 'express';
import { requireAuth } from '../../core/auth.middleware.ts';
import {
  delete_ebay_connection, delete_ebay_listing, get_ebay_account_deletion, get_ebay_callback, get_ebay_connect,
  get_ebay_listings, get_ebay_policies, get_ebay_preview, get_ebay_status, post_ebay_account_deletion, post_ebay_policies_opt_in,
  post_ebay_publish, put_ebay_settings,
} from './ebay.controller.ts';

export function register_ebay_api(app: Express): void {
  // Connecting an eBay account

  // GET /api/ebay/status - Where the user is in setting up eBay
  app.get('/api/ebay/status', requireAuth, get_ebay_status);

  // GET /api/ebay/connect - The eBay sign-in URL to send the user to
  app.get('/api/ebay/connect', requireAuth, get_ebay_connect);

  // GET /api/ebay/callback - eBay sends the user's browser here after they sign in. No login: it's eBay's redirect
  app.get('/api/ebay/callback', get_ebay_callback);

  // DELETE /api/ebay/connection - Disconnect eBay
  app.delete('/api/ebay/connection', requireAuth, delete_ebay_connection);

  // Settings every listing uses

  // GET /api/ebay/policies - The seller's shipping, payment and return policies
  app.get('/api/ebay/policies', requireAuth, get_ebay_policies);

  // POST /api/ebay/policies/opt-in - Turn on business policies on the seller's eBay account
  app.post('/api/ebay/policies/opt-in', requireAuth, post_ebay_policies_opt_in);

  // PUT /api/ebay/settings - Choose the policies and ship-from address
  app.put('/api/ebay/settings', requireAuth, put_ebay_settings);

  // Listing cards

  // GET /api/ebay/preview - What would be listed for a card, without listing it
  app.get('/api/ebay/preview', requireAuth, get_ebay_preview);

  // POST /api/ebay/publish - List a card on eBay
  app.post('/api/ebay/publish', requireAuth, post_ebay_publish);

  // GET /api/ebay/listings - The user's eBay listings
  app.get('/api/ebay/listings', requireAuth, get_ebay_listings);

  // DELETE /api/ebay/listings/:id - Take a listing off eBay
  app.delete('/api/ebay/listings/:id', requireAuth, delete_ebay_listing);

  // eBay's account deletion notices. Called by eBay's servers, so no login

  // GET /api/ebay/account-deletion - eBay's check that the endpoint is ours
  app.get('/api/ebay/account-deletion', get_ebay_account_deletion);

  // POST /api/ebay/account-deletion - eBay says an eBay account was closed
  app.post('/api/ebay/account-deletion', post_ebay_account_deletion);
}
