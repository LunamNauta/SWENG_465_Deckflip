// The card the user is about to publish. Editor sets it when they proceed to pricing and Publisher reads it, so the
// Publisher opens with that card picked. sessionStorage, because the Pricing screen sits in between
const KEY = 'deckflip-publish-card';

export function setPublishCard(cardId: number | string): void {
  try {
    sessionStorage.setItem(KEY, String(cardId));
  } catch {
    // Storage unavailable: the Publisher just opens on the first draft
  }
}

// Doesn't remove the key, because React runs effects twice in development and the second run still needs it
export function readPublishCard(): number | null {
  try {
    const value = sessionStorage.getItem(KEY);
    return value === null ? null : Number(value);
  } catch {
    return null;
  }
}

export function clearPublishCard(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear
  }
}
