import express from 'express';
import type { Request, Response } from 'express';
import { error } from 'node:console';

// Setup server
const app = express();
const PORT = 3000;

// Middleware to handle requests
app.use(express.json());

// Definition for 'User' resource
interface User {
  id: number;
  username: string;
  email: string;
};

// Definition for 'Draft' resource (draft of a card listing)
interface Draft {
  id: number;
  title: string;
  cardName: string;
  description: string;
  price: number;
  TCGgame: string;
  lastModified: string;
};

// Definition for listing resource (super basic for now)
interface Listing {
  id: number;
  cardId: number;
  userId: number;
  price: number;
};

// Definition for inventory resource (collection of a user's listings)
interface Inventory {
  id: number;
  userId: number;
  cards: Listing[];
};


// Array in place of database, containing debug users
let users: User[] = [
  { id: 1, username: 'johndoe', email: 'johndoe@example.com' },
  { id: 2, username: 'janedoe', email: 'janedoe@example.com' }
];

// Array in place of database, containing debug drafts
let drafts: Draft[] = [
  {
    id: 1,
    title: 'Near Mint Charizard',
    cardName: 'Charizard',
    description: 'Base set Charizard, lightly played edges.',
    price: 250.0,
    TCGgame: 'Pokemon',
    lastModified: '2026-09-20T12:00:00.000Z'
  },
  {
    id: 2,
    title: 'Pikachu Promo Draft',
    cardName: 'Pikachu',
    description: 'Promo Pikachu listing draft — needs photos.',
    price: 40.0,
    TCGgame: 'Pokemon',
    lastModified: '2026-09-20T15:30:00.000Z'
  }
];

// Test listings
let listings: Listing[] = [
  {id: 1, cardId: 100, userId:1, price: 100},
  {id: 2, cardId: 200, userId:2, price: 400}
];

// Test inventories
let inventories: Inventory[] = [
  { id: 0, userId: 1, cards: [listings[0]!]},
  { id: 1, userId: 2, cards: [listings[1]!]}
];

// GET /api/users
// Retrieve all User resources
app.get('/api/users', (_req: Request, res: Response) => {
  res.status(200).json(users);
});

// POST /api/users
// Create a new User resource
app.post('/api/users', (req: Request, res: Response): void => {
  const { username, email } = req.body;

  // Validate that the request has a username, and that the username is a string
  if (!username || typeof username !== 'string') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid username.' });
    return;
  }

  // Validate that the request has an email, and that the email is a valid string
  if (!email || typeof email !== 'string') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid email.' });
    return;
  }

  // Create the new User
  const newUser: User = {
    id: users.length > 0 ? users[users.length - 1]!.id + 1 : 1,
    username,
    email
  };
  users.push(newUser);

  // Respond with 201 Created and the new User resource
  res.status(201).json(newUser);
});

// GET /api/drafts
// Retrieve all Draft resources
app.get('/api/drafts', (_req: Request, res: Response) => {
  res.status(200).json(drafts);
});

// POST /api/drafts
// Create a new Draft resource
app.post('/api/drafts', (req: Request, res: Response): void => {
  const { title, cardName, description, price, TCGgame } = req.body;

  // Validate that the request has a title, and that the title is a string
  if (!title || typeof title !== 'string') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid title.' });
    return;
  }

  // Validate that the request has a cardName, and that the cardName is a string
  if (!cardName || typeof cardName !== 'string') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid cardName.' });
    return;
  }

  // Validate that the request has a description, and that the description is a string
  if (!description || typeof description !== 'string') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid description.' });
    return;
  }

  // Validate that the request has a price, and that the price is a number
  if (price === undefined || typeof price !== 'number' || Number.isNaN(price)) {
    res.status(400).json({ error: 'Bad Request: Missing or invalid price.' });
    return;
  }

  // Validate that the request has a TCGgame, and that the TCGgame is a string
  if (!TCGgame || typeof TCGgame !== 'string') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid TCGgame.' });
    return;
  }

  // Create the new Draft
  const newDraft: Draft = {
    id: drafts.length > 0 ? drafts[drafts.length - 1]!.id + 1 : 1,
    title,
    cardName,
    description,
    price,
    TCGgame,
    lastModified: new Date().toISOString()
  };
  drafts.push(newDraft);

  // Respond with 201 Created and the new Draft resource
  res.status(201).json(newDraft);
});
// GET /api/listings
// Get all listings
app.get('/api/listings', (req: Request, res: Response): void =>{
  res.status(200).json(listings);
});

// POST /api/listings
// Create a listing
app.post('/api/listings', (req: Request, res: Response): void => {
  const {cardId, userId, price} = req.body;

  // Basic validation
  if(!cardId || !userId || !price){
    res.status(400).json({error: 'Bad Request: Missing listing infomration'});
  }

  // Create listing
  const newListing: Listing = {
    id: listings.length > 0 ? listings.length + 1 : 1,
    cardId: cardId,
    userId: userId,
    price: price
  };

  listings.push(newListing);

  res.status(201).json(newListing);
});

// GET /api/inventory
// Get all of an user's inventory
app.get('/api/inventory', (req: Request, res: Response): void => {
  res.status(200).json(inventories);
});

// POST /api/inventory
// Create a new inventory
app.post('/api/inventory', (req: Request, res: Response): void => {
  const {userId, cards} = req.body;

  // Validation
  if(!userId || !cards) {
    res.status(400).json({error: 'Bad request: Missing inventory information'});
  }

  // Create new user inventory
  const newInventory: Inventory = {
    id: inventories.length > 0 ? inventories.length: 0,
    userId: userId,
    cards: cards
  };

  inventories.push(newInventory);
  
  res.status(201).json(newInventory);
});

// Start the server
app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});
