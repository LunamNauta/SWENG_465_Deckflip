import type { Express } from 'express';
import { requireAuth } from '../../core/auth.middleware.ts';
import { get_analytics_summary } from './analytics.controller.ts';

export function register_analytics_api(app: Express): void {
  // GET /api/analytics/summary - The logged-in user's listing count and completed sales
  app.get('/api/analytics/summary', requireAuth, get_analytics_summary);
}
