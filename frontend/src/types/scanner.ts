// Shapes for POST /api/external/cardsight-identify-cards (see backend/src/api/scanner/ and backend/src/integrations/cardsight/identify.ts)
import type { Game, GradingAuthority } from './drafts';

// One card the scan found. Only the fields the frontend uses from CardSight's answer
export interface ScanDetection {
  identified?: boolean; // false: the card was cut out of the photo but CardSight did not recognise it
  thumbnail?: string;   // The straightened crop as a data: address. Absent when it isn't known which crop is this card
  card: {
    id?: string;
    name?: string;
    number?: string;
    releaseName?: string; // For Pokemon and Magic this is the set, e.g. 'Base'
    attributes?: string[]; // Start with the game, e.g. 'pokemon-holo-rare' or 'mtg-rare'
  };
  grading?: {
    company?: { name?: string }; // e.g. 'PSA'
    grade?: { value?: string };  // e.g. '10'
    certNumber?: string;
  };
}

// The answer to a scan: every card in the photo, in reading order
export interface ScanResponse {
  success?: boolean;
  mode?: 'single' | 'grid' | 'individual';
  photoCards?: number;
  requestsUsed?: number;
  detections?: ScanDetection[];
  detectedCount?: number;
  identifiedCount?: number;
  failedCount?: number;
  fellBack?: boolean;
}

// One scanned card. The Scanner sends a list of them to the Editor with navigate('/editor', { state: { scans } })
export interface ScannedCard {
  cardsightId: string | null; // Null when the card was cut out of the photo but not recognised
  game: Game | null; // Null when CardSight's attributes don't say
  cardName: string;
  setName: string;
  cardNumber: string;
  thumbnail?: string; // The straightened photo of this card
  grading: { authority: GradingAuthority; grade: string; certNumber: string } | null; // Read off a slab. Null for a raw card
}
