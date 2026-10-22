// The card games Deckflip supports. Every resource checks against this one list.
// Matches the Game type in frontend/src/types/drafts.ts and the CHECK on drafts.game in db/init/01_schema.sql

export const GAMES = ['Pokemon', 'Magic'] as const;

export type Game = typeof GAMES[number]; // 'Pokemon' | 'Magic'

export function is_game(value: unknown): value is Game {
  return typeof value === 'string' && (GAMES as readonly string[]).includes(value);
}

// The 400 error sent when a request has a missing or unknown game
export const INVALID_GAME = `Missing or invalid game. Must be one of: ${GAMES.join(', ')}.`;
