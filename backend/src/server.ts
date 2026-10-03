import express from 'express';
import type { Request, Response } from 'express';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { register_tcgapi_dev_search } from './externalApis/tcgapi-dev.ts'
import { query } from './db.ts';

// Setup server
const app = express();
const PORT = Number(process.env.PORT) || 5000;

// Middleware to handle requests
app.use(express.json());

// GET /api/health
// Report whether the server can reach the database
app.get('/api/health', async (_req: Request, res: Response) => {
  try {
    const [row] = await query<{ version: string }>('SELECT version()');
    res.status(200).json({ status: 'ok', database: row?.version });
  } catch (err) {
    res.status(503).json({ status: 'error', database: (err as Error).message });
  }
});

// Definition for 'User' resource
interface User {
  id: number;
  username: string;
  email: string;
};

// Definition for 'Draft' resource
interface Draft {
  id: number;
  title: string;
  cardName: string;
  description: string;
  price: number;
  TCGgame: string;
  lastModified: string;
};

// Definition for 'Listing' resource
interface Listing {
  id: number;
  cardId: number;
  userId: number;
  price: number;
};

// Definition for 'Inventory' resource
interface Inventory {
  id: number;
  userId: number;
  cards: number[];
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

// Array in place of database, containing debug listings
let listings: Listing[] = [
  {id: 1, cardId: 100, userId:1, price: 100},
  {id: 2, cardId: 200, userId:2, price: 400}
];

// Array in place of database, containing debug inventories
let inventories: Inventory[] = [
  { id: 0, userId: 1, cards: [100, 300]},
  { id: 1, userId: 2, cards: [200, 400]}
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
  if (username === undefined || typeof username !== 'string') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid username.' });
    return;
  }

  // Validate that the request has an email, and that the email is a valid string
  if (email === undefined || typeof email !== 'string') { // Does not yet validate if the email is a valid email address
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
  if (title === undefined || typeof title !== 'string') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid title.' });
    return;
  }

  // Validate that the request has a cardName, and that the cardName is a string
  if (cardName === undefined || typeof cardName !== 'string') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid cardName.' });
    return;
  }

  // Validate that the request has a description, and that the description is a string
  if (description === undefined || typeof description !== 'string') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid description.' });
    return;
  }

  // Validate that the request has a price, and that the price is a number
  if (price === undefined || typeof price !== 'number' || Number.isNaN(price)) {
    res.status(400).json({ error: 'Bad Request: Missing or invalid price.' });
    return;
  }

  // Validate that the request has a TCGgame, and that the TCGgame is a string
  if (TCGgame === undefined || typeof TCGgame !== 'string') {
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
// Retrieve all Listing resources
app.get('/api/listings', (_req: Request, res: Response): void => {
  res.status(200).json(listings);
});

// POST /api/listings
// Create a new Listing resource
app.post('/api/listings', (req: Request, res: Response): void => {
  const { cardId, userId, price } = req.body;

  // Validate that the request has a cardId, and that the cardId is a number
  if (cardId === undefined || typeof cardId !== 'number') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid cardId.' });
    return;
  }

  // Validate that the request has a userId, and that the userId is number
  if (userId === undefined || typeof userId !== 'number') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid userId.' });
    return;
  }

  // Validate that the request has a price, and that the price is a number
  if (price === undefined || typeof price !== 'number' || Number.isNaN(price)) {
    res.status(400).json({ error: 'Bad Request: Missing or invalid price.' });
    return;
  }

  // Create the new Listing
  const newListing: Listing = {
    id: listings.length > 0 ? listings[listings.length - 1]!.id + 1 : 1,
    cardId,
    userId,
    price
  };
  listings.push(newListing);

  // Respond with 201 Created and the new Listing resource
  res.status(201).json(newListing);
});

// GET /api/inventory
// Retrieve all Inventory resources
app.get('/api/inventory', (_req: Request, res: Response): void => {
  res.status(200).json(inventories);
});

// POST /api/inventory
// Create a new Inventory resource
app.post('/api/inventory', (req: Request, res: Response): void => {
  const { userId, cards } = req.body;

  // Validate that the request has a userId, and that the userId is a number
  if (userId === undefined || typeof userId !== 'number') {
    res.status(400).json({ error: 'Bad Request: Missing or invalid userId.' });
    return;
  }

  // Validate that the request has cards, and that cards is an array
  if (cards === undefined || !Array.isArray(cards)) {
    res.status(400).json({ error: 'Bad Request: Missing or invalid cards.' });
    return;
  }

  // Create the new Inventory resource
  const newInventory: Inventory = {
    id: inventories.length > 0 ? inventories[inventories.length - 1]!.id + 1 : 1,
    userId,
    cards
  };
  inventories.push(newInventory);

  // Respond with 201 Created and the new Inventory resource
  res.status(201).json(newInventory);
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

register_tcgapi_dev_search(app);

// Seller workspace UI. Development serves the React app through Vite.
// Production serves the Vite build from frontend/dist.
const server = createServer(app);

if (process.env.NODE_ENV === 'production') {
  const clientDir = fileURLToPath(new URL('../../frontend/dist', import.meta.url));
  app.use(express.static(clientDir));
  app.use((req: Request, res: Response, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) {
      next();
      return;
    }
    res.sendFile(path.join(clientDir, 'index.html'));
  });
}

server.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});
