// Offer requests shared by the Storefront and Offers screens and the sidebar's count of offers waiting on you.
// Every change sends the 'deckflip-offers' event, so the sidebar's count updates straight away
import { apiRequest } from './apiHelper';
import type { Negotiation, OfferBox, OfferInput } from '../types/offers';

export const OFFERS_CHANGED = 'deckflip-offers';

function changed(negotiation: Negotiation): Negotiation {
  window.dispatchEvent(new Event(OFFERS_CHANGED));
  return negotiation;
}

// The user's negotiations in one box, newest activity first (GET /api/offers?box=)
export async function listOffers(box: OfferBox): Promise<Negotiation[]> {
  return (await apiRequest<{ offers: Negotiation[] }>(`/api/offers?box=${box}`)).offers;
}

// How many negotiations are waiting on the user to answer, as the seller or as a buyer whose offer was countered
export async function countWaitingOnYou(): Promise<number> {
  const [received, sent] = await Promise.all([listOffers('received'), listOffers('sent')]);
  return [...received, ...sent].filter((negotiation) => negotiation.yourTurn).length;
}

export async function makeOffer(input: OfferInput): Promise<Negotiation> {
  return changed(await apiRequest<Negotiation>('/api/offers', 'POST', undefined, input));
}

// Accept or decline an offer made to you, or withdraw one you made. id is the negotiation's id (its newest offer)
export async function answerOffer(id: number, action: 'accept' | 'decline' | 'withdraw'): Promise<Negotiation> {
  return changed(await apiRequest<Negotiation>(`/api/offers/${id}/${action}`, 'POST'));
}

export async function counterOffer(id: number, amount: number, note: string): Promise<Negotiation> {
  const body = { amount, ...(note.trim() ? { note: note.trim() } : {}) };
  return changed(await apiRequest<Negotiation>(`/api/offers/${id}/counter`, 'POST', undefined, body));
}
