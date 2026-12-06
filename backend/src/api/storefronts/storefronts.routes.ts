import type { Express } from 'express';
import { get_sellers, get_storefront } from './storefronts.controller.ts';

export function register_storefronts_api(app: Express): void {
  // Both are public, with no requireAuth, so a storefront link works for someone who isn't signed in.
  // They only ever send usernames, sign-up dates and published cards, never emails or drafts

  // GET /api/storefronts - Every seller with at least one published card
  app.get('/api/storefronts', get_sellers);

  // GET /api/storefronts/:username - One seller's published cards
  app.get('/api/storefronts/:username', get_storefront);
}
