export type Game = 'Pokemon' | 'Magic';
export type Status = 'Draft' | 'Listed' | 'Awaiting Shipment' | 'Sold'

// What each row will show
export interface InvCard {
  id: string;
  name: string;
  image: string;
  game: Game;
  grade: string;
  value: number;
  status: Status;
  sites: string[];
}

// One row in the inventories table, with user_id renamed to userId for the frontend
export interface Inventory { 
    id: number;
    userId: number;
    cardId: number[];
    cardName: string[];
    cardImage: string[];
    game: Game[];
    grade: string[];
    value: number[];
    status: string[]; // Whether it's a draft or a listing. 
    sites: string[][];
}
