export type Game = 'Pokemon' | 'Magic';
export type Status = 'Draft' | 'Listed' | 'Awaiting Shipment' | 'Sold'

// What each row will show
export interface InvCard {
  cardId: string;
  name: string;
  setName: string;
  cardNumber: string | null;
  printing: string;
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
    setName: string[];
    cardNumber: string[] | null;
    printing: string[];
    cardImage: string[];
    game: Game[];
    grade: string[];
    value: number[];
    status: string[]; // Whether it's a draft or a listing. 
    sites: string[][];
}
