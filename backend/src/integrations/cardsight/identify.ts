// Identifies trading cards in a photo with CardSight AI's computer vision. Used by the Scanner screen
// through POST /api/external/cardsight-identify-card (src/api/scanner/).
// Before upload, isolate-card.ts crops and straightens the card so CardSight sees just the card.
// The response's card.id is CardSight's id for the card, which the Scanner passes along so eBay pricing can skip a search

import { cardsight_post_image } from './client.ts';
import { ISOLATE_CARD_DEFAULT, isolate_card_image } from './isolate-card.ts';

// Grading company that slabbed the card (e.g. PSA, BGS, SGC)
type CardSightAI_Company = {
  id?: string;
  name: string;
};

// Numeric grade and its label from the slab (e.g. "10" / "GEM MINT")
type CardSightAI_Grade = {
  value?: string;
  condition?: string;
  id?: string;
};

// Grade qualifier printed on the slab (e.g. OC for off-center, ST for stain)
type CardSightAI_Qualifier = {
  code?: string;
  id?: string;
};

// Separate grade for the autograph on dual-graded cards
type CardSightAI_AutoGrade = {
  value?: string;
  condition?: string;
  id?: string;
};

// Grading info read off a slabbed card; only present when the card is graded
type CardSightAI_Grading = {
  confidence: string;
  company: CardSightAI_Company;
  grade?: CardSightAI_Grade;
  qualifier?: CardSightAI_Qualifier;
  autoGrade?: CardSightAI_AutoGrade;
  certNumber?: string;
};

// Possible parallel variant of the card (e.g. Refractor /299) with CardSight's confidence
type CardSightAI_ParallelSuggestion = {
  id: string;
  name: string;
  description?: string;
  numberedTo?: number;
  isPartial?: boolean;
  cards?: string[];
  confidence?: string;
};

// Extra key/value detail CardSight attaches to a card that has no dedicated field
type CardSightAI_Field = {
  key: string;
  value: string;
};

// The catalog card CardSight matched. id is the CardSight id that ebay.ts prices with
type CardSightAI_Card = {
  id?: string;
  segmentId?: string;
  releaseId?: string;
  setId?: string;
  year?: string;
  manufacturer?: string;
  releaseName?: string;
  setName?: string;
  name?: string;
  number?: string;
  description?: string;
  numberedTo?: number;
  attributes?: string[];
  variationOf?: string;
  parallelSuggestions?: CardSightAI_ParallelSuggestion[];
  suggestions?: CardSightAI_Card[];
  fields?: CardSightAI_Field[];
};

// One card found in the image: the matched card, match confidence, and grading if slabbed
type CardSightAI_Detection = {
  confidence: string;
  card: CardSightAI_Card;
  grading?: CardSightAI_Grading;
};

// Full response from the identify endpoint; one detection per card found in the image
export type CardSightAI_IdentifyResponse = {
  success: boolean;
  requestId: string;
  detections?: CardSightAI_Detection[];
  detectedCount?: number;
  identifiedCount?: number;
  processingTime?: number;
  error?: string;
};

/* Example Result:
{
  "success": true,
  "requestId": "98cc3c7d-09a1-4433-aa9a-1939a419d411",
  "detections": [
    {
      "confidence": "High",
      "card": {
        "id": "550e8400-e29b-41d4-a716-446655440000",
        "segmentId": "660e8400-e29b-41d4-a716-446655440001",
        "releaseId": "770e8400-e29b-41d4-a716-446655440002",
        "setId": "880e8400-e29b-41d4-a716-446655440003",
        "name": "Shohei Ohtani",
        "number": "1",
        "year": "2023",
        "manufacturer": "Topps",
        "releaseName": "Topps Chrome",
        "setName": "Base Set",
        "parallelSuggestions": [
          {
            "id": "550e8400-e29b-41d4-a716-446655440001",
            "name": "Refractor",
            "numberedTo": 299,
            "confidence": "High"
          }
        ]
      },
      "grading": {
        "confidence": "High",
        "company": {
          "id": "11bfc982-39bc-4813-99fc-70483a4dd653",
          "name": "PSA"
        },
        "grade": {
          "value": "10",
          "condition": "GEM MINT"
        },
        "certNumber": "87654321"
      }
    }
  ],
  "detectedCount": 1,
  "identifiedCount": 1,
  "processingTime": 1215
}
*/

/*
 * Identifies trading cards from an image. Uses 1 CardSight request.
 * Supports both mixed/auto-detect and segment-specific routes.
 *
 * Before upload the image is cleaned up: the card is located, rotation and perspective are
 * corrected, and the photo is cropped to just the card (see isolate_card_image). If no confident
 * card outline is found, or the photo contains several cards, the original image is sent as-is.
 *
 * Supported values for segment (and the only types of cards that will work with this endpoint) are:
 *   baseball, football, basketball, hockey, mma, soccer, pokemon, mtg, onepiece
 *
 * @param {Buffer} imageBuffer The JPEG image of the card
 * @param {string} [segment] Optional segment for segment-specific identification (e.g. 'pokemon', 'mtg')
 * @param {boolean} [isolateCard] Crop/straighten the card before upload. Defaults to true unless CARDSIGHT_ISOLATE_CARD=false
 * @throws {Error} If the CardSight request fails
 * @returns {Promise<CardSightAI_IdentifyResponse>} Identification results and metadata
 */
export async function cardsight_identify_card(
  imageBuffer: Buffer,
  segment?: string,
  isolateCard: boolean = ISOLATE_CARD_DEFAULT,
): Promise<CardSightAI_IdentifyResponse> {
  // Isolation is best-effort: any failure falls back to the original image
  let imageToSend = imageBuffer;
  if (isolateCard) {
    try {
      const isolated = await isolate_card_image(imageBuffer);
      if (isolated) imageToSend = isolated;
      else {
        console.log('CardSight: no confident single-card outline found, sending original image.');
      }
    }
    catch (error) {
      console.warn('CardSight: card isolation failed, sending original image.', error);
    }
  }

  const path = segment ? `/identify/card/${encodeURIComponent(segment)}` : '/identify/card';
  const output = await cardsight_post_image<CardSightAI_IdentifyResponse>(path, imageToSend);
  console.log(JSON.stringify(output, null, 2));
  return output;
}
