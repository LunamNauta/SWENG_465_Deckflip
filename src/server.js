import express from 'express';
const app = express();
const PORT = 3000;
app.use(express.json());
let users = [
    { id: 1, username: 'johndoe', email: 'johndoe@example.com' },
    { id: 2, username: 'janedoe', email: 'janedoe@example.com' }
];
app.get('/api/users', (_req, res) => {
    res.status(200).json(users);
});
app.post('/api/users', (req, res) => {
    const { username, email } = req.body;
    if (!username || typeof username !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid username.' });
        return;
    }
    if (!email || typeof email !== 'string') {
        res.status(400).json({ error: 'Bad Request: Missing or invalid email.' });
        return;
    }
    const newUser = {
        id: users.length > 0 ? users[users.length - 1].id + 1 : 1,
        username,
        email
    };
    users.push(newUser);
    res.status(201).json(newUser);
});
app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
//# sourceMappingURL=server.js.map