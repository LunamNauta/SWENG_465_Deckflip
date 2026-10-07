import type { Express } from 'express';
import { get_inventories, get_user_inventory, post_inventories } from './inventories.controller.ts';

export function register_inventories_api(app: Express): void {
    // GET /api/inventory - Retrieve all inventories
    app.get('/api/inventory', get_inventories);

    app.get('/api/inventory/:userId', get_user_inventory);

    app.post('/api/inventory', post_inventories);
}