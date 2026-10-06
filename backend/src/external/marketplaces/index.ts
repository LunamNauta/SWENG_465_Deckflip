import type { MarketplaceClient } from './types.ts';
import { tcgplayer } from './tcgplayer.ts';
import { ebay } from './ebay.ts';
import { cardmarket } from './cardmarket.ts';

export const marketplaces: MarketplaceClient[] = [tcgplayer, ebay, cardmarket];

export type { MarketplaceClient, MarketplaceName, MarketQuote } from './types.ts';
