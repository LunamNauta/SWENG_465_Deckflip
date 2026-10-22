import type { Express } from 'express';
import { requireAuth } from '../../core/auth.middleware.ts';
import { get_inventories, get_user_inventory, post_inventories, remove_from_inventory, update_inventory } from './inventories.controller.ts';

export function register_inventories_api(app: Express): void {
  // Only /me needs a logged-in user (see the TODO in inventories.controller.ts)

  // GET /api/inventory - Retrieve all inventories
  app.get('/api/inventory', get_inventories);

  // GET /api/inventory/me - Get the logged-in user's inventory (requireAuth sets res.locals.userId)
  app.get('/api/inventory/me', requireAuth, get_user_inventory);

  // POST /api/inventory - Create a new inventory
  app.post('/api/inventory', post_inventories);

  // PUT /api/inventory/add - Add one card to a user's inventory
  app.put('/api/inventory/add', update_inventory);

  // PUT /api/inventory/remove - Remove one card from a user's inventory
  app.put('/api/inventory/remove', remove_from_inventory);
}
