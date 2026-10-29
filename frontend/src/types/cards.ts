// Shapes the backend's /api/cards endpoints send (see backend/src/api/cards/cards.repo.ts). GET /api/cards/names sends string[]

// GET /api/cards/sets: a set that has the picked card
export interface CardSet {
  setName: string;
  setCode: string | null;
  versions: number; // How many versions of the card the set has
}

// GET /api/cards/versions: one exact card. Picking it gives the draft its tcgplayerId
export interface CardVersion {
  tcgplayerId: number;
  cardNumber: string | null; // Null for cards printed without a number (Alpha-era Magic, some promos)
  variant: string | null; // e.g. 'Borderless'. Null for the regular version
  rarity: string | null;
  printings: string[]; // e.g. ['Normal', 'Reverse Holofoil']. Empty when TCGplayer hasn't priced the card
  imageUrl: string | null;
  fullName: string; // TCGplayer's product name
}
