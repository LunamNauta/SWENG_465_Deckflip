// eBay will not enable a production key until this endpoint answers their challenge.
// Docs: https://developer.ebay.com/develop/guides-v2/marketplace-user-account-deletion/marketplace-user-account-deletion
// The URL and verification token entered in the developer portal must match EBAY_DELETION_ENDPOINT and EBAY_VERIFICATION_TOKEN.

import { createHash } from 'node:crypto';
import type { Express, Request, Response } from 'express';

function challenge_response(challengeCode: string, verificationToken: string, endpoint: string): string {
  return createHash('sha256').update(challengeCode).update(verificationToken).update(endpoint).digest('hex');
}

// GET /api/ebay/account-deletion?challenge_code=...
// eBay calls this once when the endpoint is saved. The hash is challenge code + token + the exact endpoint URL.
function get_ebay_deletion_challenge(req: Request, res: Response): void {
  const challengeCode = req.query.challenge_code;
  const verificationToken = process.env.EBAY_VERIFICATION_TOKEN ?? '';
  const endpoint = process.env.EBAY_DELETION_ENDPOINT ?? '';

  if (typeof challengeCode !== 'string' || challengeCode === '') {
    res.status(400).json({ error: 'Missing challenge_code.' });
    return;
  }

  if (verificationToken.length < 32 || verificationToken.length > 80 || endpoint === '') {
    console.error('eBay account deletion is not configured: set EBAY_VERIFICATION_TOKEN and EBAY_DELETION_ENDPOINT');
    res.status(500).json({ error: 'eBay account deletion is not configured.' });
    return;
  }

  res.status(200).json({ challengeResponse: challenge_response(challengeCode, verificationToken, endpoint) });
}

// POST /api/ebay/account-deletion
// eBay sends this when a member asks eBay to delete their data. Deckflip does not store eBay accounts, so acknowledge it.
function post_ebay_account_deletion(_req: Request, res: Response): void {
  res.status(200).end();
}

export function register_ebay_account_deletion(app: Express): void {
  app.get('/api/ebay/account-deletion', get_ebay_deletion_challenge);
  app.post('/api/ebay/account-deletion', post_ebay_account_deletion);
}
