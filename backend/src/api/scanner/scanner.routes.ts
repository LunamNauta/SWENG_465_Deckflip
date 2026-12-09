import type { Express } from 'express';
import express from 'express';
import { requireAuth } from '../../core/auth.middleware.ts';
import { post_identify_card, post_identify_cards } from './scanner.controller.ts';

export function register_scanner_api(app: Express): void {
  // POST /api/external/cardsight-identify-card?segment=pokemon - Identify the card in a photo from the Scanner screen.
  // The body is the raw JPEG (not JSON or form data), so express.raw reads it into a Buffer, up to 10 MB
  app.post(
    '/api/external/cardsight-identify-card',
    requireAuth,
    express.raw({ type: 'image/jpeg', limit: '10mb' }),
    post_identify_card
  );

  // POST /api/external/cardsight-identify-cards?segment=pokemon - Same, for a photo of one or several cards.
  // Replies with every card found (see CardsightScanResponse in integrations/cardsight/identify.ts)
  app.post(
    '/api/external/cardsight-identify-cards',
    requireAuth,
    express.raw({ type: 'image/jpeg', limit: '10mb' }),
    post_identify_cards
  );
}
