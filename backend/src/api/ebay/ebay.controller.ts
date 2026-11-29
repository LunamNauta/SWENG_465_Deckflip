// eBay publishing: connect a seller's eBay account, then list their cards on it.
// Data flow: Integrations.tsx / Publisher.tsx -> /api/ebay/* -> here (reads the request, sends the response)
//            -> ebay.service.ts (the logic) -> ebay.repo.ts (SQL) and integrations/ebay/ (eBay's APIs)
// Shapes: frontend/src/types/ebay.ts

import type { Request, Response } from 'express';
import { config } from '../../core/config.ts';
import { logger } from '../../core/logger.ts';
import { is_db_id, is_filled, query_text } from '../../core/validation.ts';
import { challenge_response, read_deletion_notice } from '../../integrations/ebay/notifications.ts';
import { price_problem } from '../../integrations/ebay/listing.ts';
import {
  disconnect, end_listing, EbayServiceError, finish_connect, get_listings, get_policies, get_status, handle_account_deletion,
  opt_in_policies, preview_listing, publish_card, save_settings, start_connect,
} from './ebay.service.ts';
import type { SettingsInput } from './ebay.service.ts';

const log = logger('ebay');

// Answers with the right status for what went wrong. A EbayServiceError is something the seller can act on, and its message
// is written for the screen. Anything else is a bug or a database failure: log it, and keep the details off the screen
function send_failure(res: Response, err: unknown, doing: string): void {
  if (err instanceof EbayServiceError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  log.error(`Failed to ${doing}`, err);
  res.status(500).json({ error: `Failed to ${doing}.` });
}

// GET /api/ebay/status - Where the logged-in user is in setting up eBay. Never calls eBay
export async function get_ebay_status(_req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId; // Set by requireAuth
  try {
    res.status(200).json(await get_status(userId));
  }
  catch (err) {
    send_failure(res, err, 'get the eBay status');
  }
}

// GET /api/ebay/connect - The eBay sign-in URL. The browser can't just be redirected here, because the request needs the
// Authorization header, so the frontend asks for the URL and then goes to it
export async function get_ebay_connect(_req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  try {
    res.status(200).json({ url: await start_connect(userId) });
  }
  catch (err) {
    send_failure(res, err, 'start connecting to eBay');
  }
}

// GET /api/ebay/callback - Where eBay sends the seller's browser after they sign in (the accept URL saved with the RuName).
// No login: it's eBay's redirect, with no Authorization header. The state we made in get_ebay_connect says who it is.
// Always ends in a redirect back to the Integrations screen, since the person is looking at a browser tab, not an API client
export async function get_ebay_callback(req: Request, res: Response): Promise<void> {
  const back = (outcome: Record<string, string>): void => {
    res.redirect(`${config.frontendOrigin}/integrations?${new URLSearchParams(outcome)}`);
  };

  const code = query_text(req.query.code);
  const state = query_text(req.query.state);
  if (code === null || state === null) {
    back({ ebay: 'error', message: req.query.error ? 'eBay sign-in was cancelled.' : 'eBay sent back an incomplete sign-in.' });
    return;
  }

  try {
    await finish_connect(code, state);
    back({ ebay: 'connected' });
  }
  catch (err) {
    if (err instanceof EbayServiceError) {
      back({ ebay: 'error', message: err.message });
      return;
    }
    log.error('Failed to finish connecting to eBay', err);
    back({ ebay: 'error', message: 'Something went wrong connecting to eBay.' });
  }
}

// DELETE /api/ebay/connection - Forget the eBay connection. Listings already live on eBay stay live
export async function delete_ebay_connection(_req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  try {
    await disconnect(userId);
    res.status(200).json(await get_status(userId));
  }
  catch (err) {
    send_failure(res, err, 'disconnect eBay');
  }
}

// GET /api/ebay/policies - The seller's shipping, payment and return policies on eBay (calls eBay)
export async function get_ebay_policies(_req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  try {
    res.status(200).json(await get_policies(userId));
  }
  catch (err) {
    send_failure(res, err, 'get your eBay policies');
  }
}

// POST /api/ebay/policies/opt-in - Turn on business policies for the seller's eBay account (calls eBay)
export async function post_ebay_policies_opt_in(_req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  try {
    await opt_in_policies(userId);
    res.status(200).json(await get_policies(userId));
  }
  catch (err) {
    send_failure(res, err, 'turn on eBay business policies');
  }
}

// PUT /api/ebay/settings - Choose the policies and the ship-from address to list with. Send any of them. Calls eBay
export async function put_ebay_settings(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  const { fulfillmentPolicyId, paymentPolicyId, returnPolicyId, location } = req.body as Record<string, unknown>;

  const input: SettingsInput = {};
  for (const [name, value] of [['fulfillmentPolicyId', fulfillmentPolicyId], ['paymentPolicyId', paymentPolicyId], ['returnPolicyId', returnPolicyId]] as const) {
    if (value === undefined) continue;
    if (!is_filled(value) || value.length > 100) {
      res.status(400).json({ error: `Invalid ${name}.` });
      return;
    }
    input[name] = value.trim();
  }

  if (location !== undefined) {
    if (typeof location !== 'object' || location === null) {
      res.status(400).json({ error: 'Invalid location.' });
      return;
    }
    const { postalCode, country, city, stateOrProvince } = location as Record<string, unknown>;
    if (!is_filled(postalCode) || !/^[A-Za-z0-9 -]{3,12}$/.test(postalCode.trim())) {
      res.status(400).json({ error: 'Invalid postalCode.' });
      return;
    }
    if (country !== undefined && (typeof country !== 'string' || !/^[A-Za-z]{2}$/.test(country.trim()))) {
      res.status(400).json({ error: 'Invalid country. Use a two-letter code such as US.' });
      return;
    }
    // City and state are required too. eBay documents postal code and country as enough, but a listing also shows where the
    // item is ("Located in: Erie, PA"), and publishing a location with only a postal code was refused with error 25012
    if (!is_filled(city) || city.length > 64) {
      res.status(400).json({ error: 'Invalid city.' });
      return;
    }
    if (!is_filled(stateOrProvince) || stateOrProvince.length > 64) {
      res.status(400).json({ error: 'Invalid stateOrProvince.' });
      return;
    }
    input.location = {
      country: typeof country === 'string' ? country.trim().toUpperCase() : 'US',
      postalCode: postalCode.trim(),
      city: city.trim(),
      stateOrProvince: stateOrProvince.trim(),
    };
  }

  if (Object.keys(input).length === 0) {
    res.status(400).json({ error: 'Send at least one of fulfillmentPolicyId, paymentPolicyId, returnPolicyId or location.' });
    return;
  }

  try {
    await save_settings(userId, input);
    res.status(200).json(await get_status(userId));
  }
  catch (err) {
    send_failure(res, err, 'save your eBay settings');
  }
}

// GET /api/ebay/preview?tcgplayerId=&printing= - What would be listed for a card, without listing it. Doesn't call eBay
export async function get_ebay_preview(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  const tcgplayerId = Number(req.query.tcgplayerId);
  const printing = query_text(req.query.printing);

  if (!is_db_id(tcgplayerId) || printing === null) {
    res.status(400).json({ error: 'tcgplayerId and printing are required.' });
    return;
  }

  try {
    res.status(200).json(await preview_listing(userId, tcgplayerId, printing));
  }
  catch (err) {
    send_failure(res, err, 'preview the eBay listing');
  }
}

// POST /api/ebay/publish - List a card on eBay. Calls eBay, and the listing is live when this answers
export async function post_ebay_publish(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  const { tcgplayerId, printing, price, title, imageUrls } = req.body as Record<string, unknown>;

  if (!is_db_id(tcgplayerId)) {
    res.status(400).json({ error: 'Missing or invalid tcgplayerId.' });
    return;
  }
  if (!is_filled(printing)) {
    res.status(400).json({ error: 'Missing or invalid printing.' });
    return;
  }
  const badPrice = price_problem(price);
  if (badPrice !== null || typeof price !== 'number') {
    res.status(400).json({ error: badPrice ?? 'Missing or invalid price.' });
    return;
  }
  if (title !== undefined && typeof title !== 'string') {
    res.status(400).json({ error: 'Invalid title.' });
    return;
  }
  if (imageUrls !== undefined && (!Array.isArray(imageUrls) || !imageUrls.every((url) => typeof url === 'string'))) {
    res.status(400).json({ error: 'Invalid imageUrls. Send a list of web addresses.' });
    return;
  }

  try {
    const result = await publish_card(userId, {
      tcgplayerId, printing: printing.trim(), price, title, imageUrls: imageUrls as string[] | undefined,
    });
    res.status(201).json(result);
  }
  catch (err) {
    send_failure(res, err, 'publish the card on eBay');
  }
}

// GET /api/ebay/listings - The logged-in user's eBay listings, newest first
export async function get_ebay_listings(_req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  try {
    res.status(200).json(await get_listings(userId));
  }
  catch (err) {
    send_failure(res, err, 'get your eBay listings');
  }
}

// DELETE /api/ebay/listings/:id - Take a listing off eBay (calls eBay)
export async function delete_ebay_listing(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId;
  const id = Number(req.params.id);
  if (!is_db_id(id)) {
    res.status(400).json({ error: 'Invalid listing id.' });
    return;
  }

  try {
    res.status(200).json(await end_listing(userId, id));
  }
  catch (err) {
    send_failure(res, err, 'end the eBay listing');
  }
}

//---------------------------------
// eBay's account deletion notices
//---------------------------------
// Both routes are called by eBay's servers, not by a signed-in user, so neither needs a login.
// The GET proves we own the endpoint. The POST says an eBay account was closed, and we delete what we keep about it.
// A notice isn't signature-checked yet (see TODO.md). The worst a forged one can do is disconnect an eBay account that
// the attacker would have to know the opaque eBay user id of, and the seller can connect again.

// GET /api/ebay/account-deletion?challenge_code= - eBay's one-time check that this endpoint is ours
export function get_ebay_account_deletion(req: Request, res: Response): void {
  const code = query_text(req.query.challenge_code);
  if (code === null) {
    res.status(400).json({ error: 'Missing challenge_code.' });
    return;
  }
  if (config.ebayVerificationToken === '' || config.ebayNotificationEndpoint === '') {
    res.status(503).json({ error: 'EBAY_VERIFICATION_TOKEN and EBAY_NOTIFICATION_ENDPOINT are not set.' });
    return;
  }

  res.status(200).json({ challengeResponse: challenge_response(code, config.ebayVerificationToken, config.ebayNotificationEndpoint) });
}

// POST /api/ebay/account-deletion - eBay says an eBay account was closed
export async function post_ebay_account_deletion(req: Request, res: Response): Promise<void> {
  if (config.ebayVerificationToken === '' || config.ebayNotificationEndpoint === '') {
    res.status(503).json({ error: 'EBAY_VERIFICATION_TOKEN and EBAY_NOTIFICATION_ENDPOINT are not set.' });
    return;
  }

  const notice = read_deletion_notice(req.body);
  if (notice === null) {
    res.status(400).json({ error: 'Not an eBay account deletion notice.' });
    return;
  }

  try {
    await handle_account_deletion(notice);
    // 204 whether or not we had the account: eBay only needs to know we got it, and shouldn't retry
    res.status(204).end();
  }
  catch (err) {
    // A server error makes eBay send the notice again later, which is what we want
    log.error('Failed to handle an eBay account deletion notice', err);
    res.status(500).json({ error: 'Failed to handle the notice.' });
  }
}
