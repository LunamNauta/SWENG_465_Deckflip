export type Game = 'Pokemon' | 'Magic';
export type Status = 'Draft' | 'Published' | 'Sold'

// What each row will show
export interface InvCard {
  cardId: number;
  cardName: string;
  setName: string;
  cardNumber: string | null;
  printing: string;
  cardImage: string;
  game: Game;
  grade: string;
  value: number;
  cardStatus: Status;
  sites: string[];
}

// One row in the inventories table, with user_id renamed to userId for the frontend
export interface Inventory {
    id: number;
    userId: number;
    cardId: number[];
    cardName: string[];
    setName: string[];
    cardNumber: string[] | null;
    printing: string[];
    cardImage: string[];
    game: Game[];
    grade: string[];
    value: number[];
    status: string[]; // 'draft', 'published' or 'sold'
    sites: string[][];
}
