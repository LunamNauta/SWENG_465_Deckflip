import express from 'express';
import type { Request, Response } from 'express';
import { fileURLToPath } from 'node:url';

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

// Array in place of database, containing debug users
let users: User[] = [
  { id: 1, username: 'johndoe', email: 'johndoe@example.com' },
  { id: 2, username: 'janedoe', email: 'janedoe@example.com' }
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

// Definition for 'Order' resource shown on the Orders Feed
interface Order {
  id: string;
  cardName: string;
  buyerName: string;
  buyerNote: string;
  marketplace: string;
  status: 'Paid' | 'Awaiting Shipment' | 'Awaiting Verification' | 'Cancelled';
  netPayout: number;
}

// Array in place of database, containing the Orders Feed from the Figma frame
let orders: Order[] = [
  {
    id: '39204-TCG',
    cardName: 'Monkey D. Luffy Manga',
    buyerName: 'Sarah Connor',
    buyerNote: 'Verified Collector',
    marketplace: 'TCGplayer Direct',
    status: 'Paid',
    netPayout: 3180
  },
  {
    id: '10924-EB',
    cardName: 'Black Lotus (BGS 8.5)',
    buyerName: 'Marcus Vance',
    buyerNote: 'Verified Collector',
    marketplace: 'eBay Store',
    status: 'Awaiting Shipment',
    netPayout: 22400
  },
  {
    id: '29402-CM',
    cardName: 'Charizard ex 199/165',
    buyerName: 'Nils Probst',
    buyerNote: 'Verified Collector',
    marketplace: 'CardMarket EU',
    status: 'Awaiting Verification',
    netPayout: 184
  },
  {
    id: '49201-DP',
    cardName: 'Arceus XY Promo',
    buyerName: 'Jessica Alba',
    buyerNote: 'Verified Collector',
    marketplace: 'Depop Social',
    status: 'Cancelled',
    netPayout: 0
  }
];

// GET /api/orders
// Retrieve all Order resources
app.get('/api/orders', (_req: Request, res: Response) => {
  res.status(200).json(orders);
});

// Seller workspace UI
const publicDir = fileURLToPath(new URL('../public', import.meta.url));
app.use(express.static(publicDir));

// Start the server
app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});
