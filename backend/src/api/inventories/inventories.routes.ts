import type { Express } from 'express';
import { requireAuth } from '../../core/auth.middleware.ts';
import { get_inventories, get_user_inventory, post_inventories, update_inventory, add_to_inventory, remove_from_inventory } from './inventories.controller.ts';

export function register_inventories_api(app: Express): void {
  // Every route needs a logged-in user, so requireAuth runs first and sets res.locals.userId

  // GET /api/inventory - Retrieve all inventories
  app.get('/api/inventory', requireAuth, get_inventories);

  // GET /api/inventory/me - Get the logged-in user's inventory
  app.get('/api/inventory/me', requireAuth, get_user_inventory);

  // PUT /api/inventory/me - Update a card in the logged-in user's inventory
  app.put('/api/inventory/me', requireAuth, update_inventory);

  // POST /api/inventory - Create the logged-in user's inventory
  app.post('/api/inventory', requireAuth, post_inventories);

  // PUT /api/inventory/add - Add one card to the logged-in user's inventory
  app.put('/api/inventory/add', requireAuth, add_to_inventory);

  // DELETE /api/inventory/remove - Remove one card from the logged-in user's inventory
  app.delete('/api/inventory/remove', requireAuth, remove_from_inventory);
}
