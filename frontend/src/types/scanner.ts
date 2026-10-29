// Shapes for POST /api/external/cardsight-identify-card (see backend/src/api/scanner/ and backend/src/integrations/cardsight/identify.ts)
import type { Game } from './drafts';

// Only the fields the frontend uses from CardSight's identify response
export interface IdentifyResponse {
  success?: boolean;
  detectedCount?: number; // How many cards CardSight found in the image
  detections?: {
    card: {
      id?: string;
      name?: string;
      number?: string;
      releaseName?: string; // For Pokemon and Magic this is the set, e.g. 'Base'
      attributes?: string[]; // Start with the game, e.g. 'pokemon-holo-rare' or 'mtg-rare'
    };
  }[];
}

// The card Scanner sends to Editor with navigate('/editor', { state: { scan } })
export interface ScannedCard {
  cardsightId: string;
  game: Game | null; // Null when CardSight's attributes don't say
  cardName: string;
  setName: string;
  cardNumber: string;
}
