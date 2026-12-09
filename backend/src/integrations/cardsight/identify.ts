// Identifies trading cards in a photo with CardSight AI's computer vision. Used by the Scanner screen
// through POST /api/external/cardsight-identify-card (one card) and /cardsight-identify-cards (one or several)
// (src/api/scanner/).
// Before upload, isolate-card.ts crops and straightens the card so CardSight sees just the card.
// The response's card.id is CardSight's id for the card, which the Scanner passes along so eBay pricing can skip a search

import { build_grid, thumbnail_of } from './card-grid.ts';
import { CardsightError, cardsight_post_image } from './client.ts';
import { ISOLATE_CARD_DEFAULT, isolate_all_cards, isolate_card_image } from './isolate-card.ts';
import { batch_sizes } from './scan-layout.ts';
import { config } from '../../core/config.ts';
import { logger } from '../../core/logger.ts';

const log = logger('cardsight');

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
export type CardSightAI_Detection = {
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
        log.info('No confident single-card outline found, sending the original image');
      }
    }
    catch (error) {
      log.warn('Card isolation failed, sending the original image', error);
    }
  }

  const path = segment ? `/identify/card/${encodeURIComponent(segment)}` : '/identify/card';
  return await cardsight_post_image<CardSightAI_IdentifyResponse>(path, imageToSend);
}

// ---- Several cards in one photo ----

// How the cards of a photo were sent. 'single' means one request carried one card, or the whole untouched photo
export type ScanMode = 'single' | 'grid' | 'individual';

// One card the scan found. thumbnail is the straightened crop as a data URL, when it is known to belong to this card
export type ScannedDetection = CardSightAI_Detection & {
  identified: boolean; // false: a card was cut out of the photo but CardSight did not recognise it
  thumbnail?: string;
};

export type CardsightScanResponse = {
  success: boolean;
  mode: ScanMode;
  photoCards: number;     // Cards isolated from the photo (0 when isolation found none)
  requestsUsed: number;   // CardSight requests this scan cost
  detections: ScannedDetection[];
  detectedCount: number;
  identifiedCount: number;
  failedCount: number;    // Individual requests that failed while others worked
  fellBack: boolean;      // A grid request was refused and the cards were sent one by one
};

// HTTP codes that mean "this plan or request shape is not accepted", so one-by-one is worth a try. 429 and 401 are not here:
// asking again 9 times would only repeat them
const GRID_REFUSED = new Set([402, 403, 413, 422]);

// Individual requests in flight at once. CardSight allows about 4 a second, and each takes about a second
const INDIVIDUAL_CONCURRENCY = 3;

function segment_path(segment?: string): string {
  return segment ? `/identify/card/${encodeURIComponent(segment)}` : '/identify/card';
}

function unidentified(thumbnail?: string): ScannedDetection {
  return { confidence: 'None', card: {}, identified: false, ...(thumbnail ? { thumbnail } : {}) };
}

// Runs fn over items with a few at a time, keeping the results in the items' order
async function map_limited<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index] as T, index);
    }
  });
  await Promise.all(workers);
  return results;
}

async function safe_thumbnail(tile: Buffer): Promise<string | undefined> {
  try {
    return await thumbnail_of(tile);
  }
  catch (error) {
    log.warn('Could not make a thumbnail', error);
    return undefined;
  }
}

/*
 * One request per card. Each crop holds exactly one card, so each answer is certain to belong to its crop.
 * A request that fails (but not all of them) leaves that card unidentified so the person can fill it in by hand.
 */
async function identify_individually(tiles: Buffer[], segment?: string): Promise<{ detections: ScannedDetection[]; failed: number }> {
  const outcomes = await map_limited(tiles, INDIVIDUAL_CONCURRENCY, async (tile) => {
    const thumbnail = await safe_thumbnail(tile);
    try {
      const response = await cardsight_post_image<CardSightAI_IdentifyResponse>(segment_path(segment), tile);
      const best = response.detections?.[0];
      const detection: ScannedDetection = best
        ? { ...best, identified: Boolean(best.card?.id || best.card?.name), ...(thumbnail ? { thumbnail } : {}) }
        : unidentified(thumbnail);
      return { detection, error: null as unknown };
    }
    catch (error) {
      log.warn('Identifying one card failed', error);
      return { detection: unidentified(thumbnail), error };
    }
  });

  const failed = outcomes.filter((o) => o.error !== null);
  // Everything failed: that is a real outage or a bad key, not a few unlucky cards
  if (failed.length === outcomes.length) throw failed[0]?.error;
  return { detections: outcomes.map((o) => o.detection), failed: failed.length };
}

/*
 * One request per batch of cards, as a single picture of the cards in a grid. CardSight returns every card it finds
 * in the picture. When it finds as many as were put in, the cards are taken to be in the order they were laid out
 * (reading order) and each gets its crop as a thumbnail. Any other count means the pairing cannot be trusted, so no
 * thumbnails are shown for that batch.
 */
async function identify_in_grids(tiles: Buffer[], segment?: string): Promise<{ detections: ScannedDetection[]; requests: number }> {
  const detections: ScannedDetection[] = [];
  let requests = 0;
  let from = 0;

  for (const size of batch_sizes(tiles.length, config.cardsightGridMax)) {
    const batch = tiles.slice(from, from + size);
    from += size;
    const image = size === 1 ? (batch[0] as Buffer) : (await build_grid(batch)).image;
    const response = await cardsight_post_image<CardSightAI_IdentifyResponse>(segment_path(segment), image);
    requests++;

    const found = response.detections ?? [];
    const paired = found.length === batch.length;
    if (!paired) log.warn(`Grid of ${batch.length} cards came back with ${found.length} detections, skipping thumbnails`);
    const thumbnails = paired ? await Promise.all(batch.map(safe_thumbnail)) : [];

    found.forEach((detection, i) => {
      const thumbnail = thumbnails[i];
      detections.push({
        ...detection,
        identified: Boolean(detection.card?.id || detection.card?.name),
        ...(thumbnail ? { thumbnail } : {}),
      });
    });
  }
  return { detections, requests };
}

/*
 * Identifies every card in a photo of one or several cards.
 *
 * 1. isolate_all_cards finds each card, straightens it and returns the crops in reading order.
 * 2. Two or more crops: they are laid out in a grid and sent as one picture per batch (CARDSIGHT_GRID_MAX cards each),
 *    or sent one by one when CARDSIGHT_MULTI_MODE=individual, or when CardSight refuses the grid (402, 403, 413, 422).
 * 3. One crop is sent alone. No crops (or isolation failed or is off): the original photo goes as it is, and CardSight
 *    finds whatever cards it can.
 *
 * @param {Buffer} imageBuffer The JPEG photo
 * @param {string} [segment] Optional segment (e.g. 'pokemon')
 * @param {boolean} [isolateCards] Defaults to CARDSIGHT_ISOLATE_CARD
 * @throws {CardsightError} When CardSight cannot be used at all (bad key, rate limit, outage)
 */
export async function cardsight_scan_cards(
  imageBuffer: Buffer,
  segment?: string,
  isolateCards: boolean = ISOLATE_CARD_DEFAULT,
): Promise<CardsightScanResponse> {
  let tiles: Buffer[] = [];
  if (isolateCards) {
    try {
      tiles = await isolate_all_cards(imageBuffer);
    }
    catch (error) {
      log.warn('Card isolation failed, sending the original image', error);
    }
  }

  const result = (
    mode: ScanMode,
    detections: ScannedDetection[],
    requestsUsed: number,
    extra: { failedCount?: number; fellBack?: boolean } = {},
  ): CardsightScanResponse => ({
    success: true,
    mode,
    photoCards: tiles.length,
    requestsUsed,
    detections,
    detectedCount: detections.length,
    identifiedCount: detections.filter((d) => d.identified).length,
    failedCount: extra.failedCount ?? 0,
    fellBack: extra.fellBack ?? false,
  });

  // Nothing or one card isolated: one request, same as before
  if (tiles.length < 2) {
    const image = tiles[0] ?? imageBuffer;
    const response = await cardsight_post_image<CardSightAI_IdentifyResponse>(segment_path(segment), image);
    const thumbnail = tiles.length === 1 ? await safe_thumbnail(image) : undefined;
    const found = response.detections ?? [];
    const detections = found.map((d, i): ScannedDetection => ({
      ...d,
      identified: Boolean(d.card?.id || d.card?.name),
      // A lone crop holds one card, so its thumbnail belongs to the first detection
      ...(thumbnail && i === 0 ? { thumbnail } : {}),
    }));
    return result('single', detections, 1);
  }

  if (config.cardsightMultiMode === 'individual') {
    const { detections, failed } = await identify_individually(tiles, segment);
    return result('individual', detections, tiles.length, { failedCount: failed });
  }

  try {
    const { detections, requests } = await identify_in_grids(tiles, segment);
    return result('grid', detections, requests);
  }
  catch (error) {
    if (error instanceof CardsightError && error.status !== null && GRID_REFUSED.has(error.status)) {
      log.warn(`CardSight refused the grid (HTTP ${error.status}), sending the cards one by one`);
      const { detections, failed } = await identify_individually(tiles, segment);
      return result('individual', detections, tiles.length, { failedCount: failed, fellBack: true });
    }
    throw error;
  }
}
