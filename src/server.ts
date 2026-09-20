import express from 'express';
import type { Request, Response } from 'express';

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

// Start the server
app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});
