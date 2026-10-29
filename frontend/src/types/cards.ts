// Shapes the backend's /api/cards endpoints send (see backend/src/api/cards/cards.repo.ts). GET /api/cards/names sends string[]

// GET /api/cards/sets: a set, narrowed by the picked card name if there is one
export interface CardSet {
  setName: string;
  setCode: string | null;
  versions: number; // How many versions of the card the set has
}

// GET /api/cards/versions: one exact card. Picking it gives the draft its tcgplayerId,
// and fills in the name and set if the user picked the number first
export interface CardVersion {
  tcgplayerId: number;
  cardName: string;
  setName: string;
  cardNumber: string | null; // Null for cards printed without a number (Alpha-era Magic, some promos)
  variant: string | null; // e.g. 'Borderless'. Null for the regular version
  rarity: string | null;
  printings: string[]; // e.g. ['Normal', 'Reverse Holofoil']. Empty when TCGplayer hasn't priced the card
  imageUrl: string | null;
  fullName: string; // TCGplayer's product name
}
