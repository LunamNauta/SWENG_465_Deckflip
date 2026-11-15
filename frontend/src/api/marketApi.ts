// Market requests shared by screens. Pricing and Publisher both get a card's prices with getPriceRecommendation
import { apiRequest } from './apiHelper';
import type { Game } from '../types/drafts';
import type { PriceRecommendation } from '../types/market';
import type { PricingCard } from '../types/publisher';

// The game names the backend expects
const GAME_SLUGS: Record<Game, string> = {
  Pokemon: 'pokemon',
  Magic: 'magic',
};

/*
 * TCGplayer's and eBay's prices for a card, plus the recommended price, in one request (GET /api/market/recommend).
 * The backend saves each marketplace's result for a day, so asking again for the same card doesn't use more API requests.
 *
 * @param {PricingCard} card The exact card. tcgplayerId must be set
 * @throws {ApiError} If the request fails
 * @returns {Promise<PriceRecommendation>} Both marketplaces' data (null when one has nothing) and the recommended price
 */
export function getPriceRecommendation(card: PricingCard): Promise<PriceRecommendation> {
  // A scanned card's CardSight id skips eBay's card search
  const params = new URLSearchParams({
    tcgplayer_id: String(card.tcgplayerId),
    printing: card.printing,
    card_name: card.cardName.trim(),
    game_name: GAME_SLUGS[card.game],
    set_name: card.setName.trim(),
    card_number: card.cardNumber.trim(),
  });
  if (card.cardsightId) params.set('cardsight_id', card.cardsightId);

  return apiRequest<PriceRecommendation>(`/api/market/recommend?${params}`);
}
