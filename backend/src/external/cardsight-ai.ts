import type { Express, Request, Response } from 'express';
import * as dotenv from 'dotenv';
import express from 'express';
import { requireAuth } from '../middleware/auth.ts';
import { ISOLATE_CARD_DEFAULT, isolate_card_image } from './isolate-card.ts';
dotenv.config();

const CARDSIGHT_AI_KEY = process.env.CARDSIGHT_AI_KEY!;

type CardSightAI_Company = {
  id?: string;
  name: string;
};

type CardSightAI_Grade = {
  value?: string;
  condition?: string;
  id?: string;
};

type CardSightAI_Qualifier = {
  code?: string;
  id?: string;
};

type CardSightAI_AutoGrade = {
  value?: string;
  condition?: string;
  id?: string;
};

type CardSightAI_Grading = {
  confidence: string;
  company: CardSightAI_Company;
  grade?: CardSightAI_Grade;
  qualifier?: CardSightAI_Qualifier;
  autoGrade?: CardSightAI_AutoGrade;
  certNumber?: string;
};

type CardSightAI_ParallelSuggestion = {
  id: string;
  name: string;
  description?: string;
  numberedTo?: number;
  isPartial?: boolean;
  cards?: string[];
  confidence?: string;
};

type CardSightAI_Field = {
  key: string;
  value: string;
};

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

type CardSightAI_Detection = {
  confidence: string;
  card: CardSightAI_Card;
  grading?: CardSightAI_Grading;
};

type CardSightAI_IdentifyResponse = {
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
 * Identifies trading cards from image buffers using CardSight AI's computer vision.
 * Supports both mixed/auto-detect and segment-specific routes.
 *
 * Before upload the image is cleaned up: the card is located, rotation and perspective are
 * corrected, and the photo is cropped to just the card (see isolate_card_image). If no confident
 * card outline is found, or the photo contains several cards, the original image is sent as-is.
 *
 * Supported values for segment (and the only types of cards that will work with this endpoint) are:
 *   baseball
 *   football
 *   basketball
 *   hockey
 *   mma
 *   soccer
 *   pokemon
 *   mtg
 *   onepiece
 *
 * @param {Buffer} imageBuffer The binary buffer of the card image
 * @param {string} [segment] Optional segment name for segment-specific identification (e.g., 'football', 'baseball')
 * @param {boolean} [isolateCard] Crop/straighten the card before upload. Defaults to true unless CARDSIGHT_ISOLATE_CARD=false
 * @throws {Error} If the fetch request fails
 * @throws {Error} If the HTTP code is not 200
 * @returns {Promise<CardSightAI_IdentifyResponse>} Identification results and metadata
 */
async function cardsight_ai_identify_card(
  imageBuffer: Buffer,
  segment?: string,
  isolateCard: boolean = ISOLATE_CARD_DEFAULT,
): Promise<CardSightAI_IdentifyResponse> {
  const endpoint = segment 
    ? `https://api.cardsight.ai/v1/identify/card/${encodeURIComponent(segment)}`
    : `https://api.cardsight.ai/v1/identify/card`;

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

  const formData = new FormData();
  const uint8Array = new Uint8Array(imageToSend);
  const blob = new Blob([uint8Array], { type: 'image/jpeg' });
  formData.append('image', blob, 'card.jpg');

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'X-Api-Key': CARDSIGHT_AI_KEY,
      },
      body: formData,
    });

    if (!response.ok) {
      throw new Error(`CardSight API Error (HTTP): ${response.status}`);
    }

    const output = await response.json();
    console.log(JSON.stringify(output, null, 2));
    return output;
  }
  catch (error) {
    throw new Error(`CardSight API Error (Node): Status: ${error}`);
  }
}

function register_cardsight_ai_identify_card(app: Express): void {
  app.post(
    '/api/external/cardsight-identify-card',
    requireAuth,
    express.raw({
      type: 'image/jpeg',
      limit: '10mb',
    }),
    async (req: Request, res: Response): Promise<void> => {
    const segment = req.query.segment as string | undefined;
    const imageBuffer = req.body as Buffer;

    if (!imageBuffer || !Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
      res.status(400).json({ error: 'Missing or invalid image binary data in request body.' });
      return;
    }

    try {
      const json = await cardsight_ai_identify_card(imageBuffer, segment);
      res.status(200).json(json);
      return;
    }
    catch (error) {
      res.status(500).json({ error: 'Failed to identify card image' });
      return;
    }
  });
}

export {
  cardsight_ai_identify_card,
  register_cardsight_ai_identify_card
};
