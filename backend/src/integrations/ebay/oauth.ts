// Signing a seller in with eBay (OAuth). The flow:
//   1. build_consent_url()  -> the seller's browser goes to eBay, signs in, and agrees to our permissions
//   2. eBay sends the browser back to /api/ebay/callback with a one-time code
//   3. exchange_code()      -> trade the code for an access token (2 hours) and a refresh token (about 18 months)
//   4. refresh_access_token() -> every 2 hours, trade the refresh token for a new access token
// https://developer.ebay.com/api-docs/static/oauth-authorization-code-grant.html

import { logged_fetch } from '../../core/logged-fetch.ts';
import { EBAY_HOSTS, EBAY_SCOPES } from './constants.ts';
import type { EbayEnvironment } from './constants.ts';
import { EbayApiError, describe_ebay_failure, ebay_request, parse_ebay_errors } from './client.ts';

export interface EbayAppKeys {
  clientId: string;
  clientSecret: string;
}

export interface AccessGrant {
  accessToken: string;
  accessExpiresAt: Date;
}

export interface TokenGrant extends AccessGrant {
  refreshToken: string;
  refreshExpiresAt: Date;
}

/*
 * The eBay page the seller is sent to. They sign in and agree to the permissions in EBAY_SCOPES.
 *
 * @param {object} params env, our app's clientId, the RuName (eBay's name for our redirect settings) and a random state
 * @returns {string} The URL to open in the seller's browser
 */
export function build_consent_url(params: { env: EbayEnvironment; clientId: string; ruName: string; state: string }): string {
  const url = new URL(`${EBAY_HOSTS[params.env].auth}/oauth2/authorize`);
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('response_type', 'code');
  // eBay calls the RuName "redirect_uri". It's not a URL: eBay looks up the real accept URL saved under that name
  url.searchParams.set('redirect_uri', params.ruName);
  url.searchParams.set('scope', EBAY_SCOPES.join(' '));
  // Comes back unchanged on the redirect, so it can be checked against the one we saved (api/ebay/ebay.service.ts)
  url.searchParams.set('state', params.state);
  return url.toString();
}

// POST to eBay's token endpoint. Our app proves who it is with its id and secret, as HTTP Basic auth
async function post_token_form(env: EbayEnvironment, keys: EbayAppKeys, form: Record<string, string>): Promise<Record<string, unknown>> {
  const basic = Buffer.from(`${keys.clientId}:${keys.clientSecret}`).toString('base64');
  let response: Response;
  try {
    response = await logged_fetch('ebay', `${EBAY_HOSTS[env].api}/identity/v1/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${basic}` },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(30_000),
    });
  }
  catch {
    throw new EbayApiError("Couldn't reach eBay.", 0);
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const { errors, oauthError, text } = parse_ebay_errors(body);
    throw new EbayApiError(describe_ebay_failure(response.status, errors, text), response.status, errors, oauthError);
  }
  if (typeof body !== 'object' || body === null) throw new EbayApiError('eBay sent back an unreadable token.', response.status);
  return body as Record<string, unknown>;
}

function seconds_from_now(seconds: unknown, fallback: number): Date {
  const value = typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? seconds : fallback;
  return new Date(Date.now() + value * 1000);
}

/*
 * Trades the one-time code from the redirect for the seller's tokens.
 *
 * @param {object} params env, our keys, the RuName and the code from /api/ebay/callback
 * @throws {EbayApiError} If eBay refuses (an old or reused code, wrong RuName, wrong keys)
 * @returns {Promise<TokenGrant>} Both tokens and when each runs out
 */
export async function exchange_code(params: { env: EbayEnvironment; keys: EbayAppKeys; ruName: string; code: string }): Promise<TokenGrant> {
  const body = await post_token_form(params.env, params.keys, {
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: params.ruName,
  });
  if (typeof body.access_token !== 'string' || typeof body.refresh_token !== 'string') {
    throw new EbayApiError('eBay sent back a token without the expected fields.', 200);
  }
  return {
    accessToken: body.access_token,
    accessExpiresAt: seconds_from_now(body.expires_in, 7200),
    refreshToken: body.refresh_token,
    // About 18 months. eBay documents 47304000 seconds
    refreshExpiresAt: seconds_from_now(body.refresh_token_expires_in, 47_304_000),
  };
}

/*
 * Trades a refresh token for a fresh 2 hour access token. The refresh token itself stays the same.
 *
 * @throws {EbayApiError} oauthError is 'invalid_grant' when the seller revoked us or the refresh token expired.
 *   Nothing we can do then but have them connect again
 * @returns {Promise<AccessGrant>}
 */
export async function refresh_access_token(params: { env: EbayEnvironment; keys: EbayAppKeys; refreshToken: string }): Promise<AccessGrant> {
  const body = await post_token_form(params.env, params.keys, {
    grant_type: 'refresh_token',
    refresh_token: params.refreshToken,
    scope: EBAY_SCOPES.join(' '),
  });
  if (typeof body.access_token !== 'string') throw new EbayApiError('eBay sent back a token without the expected fields.', 200);
  return { accessToken: body.access_token, accessExpiresAt: seconds_from_now(body.expires_in, 7200) };
}

/*
 * Who this seller is on eBay. Their username is shown on the Integrations screen, and their userId is how eBay's account
 * deletion notices name them.
 *
 * @returns {Promise<{ userId: string | null; username: string | null }>}
 */
export async function get_identity(env: EbayEnvironment, accessToken: string): Promise<{ userId: string | null; username: string | null }> {
  const body = await ebay_request<{ userId?: unknown; username?: unknown }>({
    env, method: 'GET', host: 'apiz', path: '/commerce/identity/v1/user/', token: accessToken,
  });
  return {
    userId: typeof body?.userId === 'string' ? body.userId : null,
    username: typeof body?.username === 'string' ? body.username : null,
  };
}
