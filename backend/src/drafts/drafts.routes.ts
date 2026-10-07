import type { Express } from 'express';
import { requireAuth } from '../middleware/auth.ts';
import { delete_draft, get_drafts, post_drafts } from './drafts.controller.ts';

export function register_drafts_api(app: Express): void {
  // Both routes need a logged-in user, so requireAuth runs first and sets res.locals.userId

  // GET /api/drafts - Get the logged-in user's drafts
  app.get('/api/drafts/getUserDrafts', requireAuth, get_drafts);

  // POST /api/drafts - Save a card from the Editor as a draft
  app.post('/api/drafts/addDraft', requireAuth, post_drafts);

  // DELETE /api/drafts/deleteDraft/:id - Delete one of the logged-in user's drafts
  app.delete('/api/drafts/deleteDraft/:id', requireAuth, delete_draft);
}
