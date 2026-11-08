// Sends requests to CardSight AI (https://api.cardsight.ai). Used by identify.ts (scanning) and ebay.ts (eBay prices).
// Our plan allows 750 requests a month and about 4 a second, so callers should ask as rarely as they can

import { config } from '../../core/config.ts';
import { logged_fetch } from '../../core/logged-fetch.ts';

const CARDSIGHT_API = 'https://api.cardsight.ai/v1';

/*
 * Sends a request to CardSight AI and returns the JSON body. Every call counts toward the monthly limit.
 *
 * @param {string} path The path after /v1, e.g. '/catalog/cards'
 * @param {RequestInit} init fetch options (method, body). The API key header is added here
 * @throws {Error} If the fetch request fails
 * @throws {Error} If the HTTP code is not 200
 * @returns {Promise<T>} The parsed response
 */
async function cardsight_request<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    const response = await logged_fetch('cardsight', `${CARDSIGHT_API}${path}`, {
      ...init,
      headers: {
        'X-Api-Key': config.cardsightAiKey,
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`CardSight API Error (HTTP): ${response.status} on ${path}`);
    }

    return await response.json();
  }
  catch (error) {
    throw new Error(`CardSight API Error (Node): Status: ${error}`);
  }
}

// GET with query string parameters, e.g. cardsight_get('/catalog/cards', { name: 'Pikachu' })
export function cardsight_get<T>(path: string, params: Record<string, string>): Promise<T> {
  return cardsight_request<T>(`${path}?${new URLSearchParams(params)}`);
}

// POST a JPEG as multipart form data, the way CardSight's identify endpoints expect it
export function cardsight_post_image<T>(path: string, image: Buffer): Promise<T> {
  const form = new FormData();
  form.append('image', new Blob([new Uint8Array(image)], { type: 'image/jpeg' }), 'card.jpg');
  return cardsight_request<T>(path, { method: 'POST', body: form });
}
