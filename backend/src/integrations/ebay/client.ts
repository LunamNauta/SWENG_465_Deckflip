// The one function every eBay call goes through. It adds the seller's token, logs the call (core/logged-fetch.ts) and turns
// eBay's error bodies into an EbayApiError with a message that can go straight on screen.
// The other files here (oauth.ts, account-api.ts, inventory-api.ts) only say which URL to call and with what

import { logged_fetch } from '../../core/logged-fetch.ts';
import { CONTENT_LANGUAGE, EBAY_HOSTS } from './constants.ts';
import type { EbayEnvironment } from './constants.ts';

// One entry of the 'errors' (or 'warnings') list eBay's Sell APIs answer with
export interface EbayErrorItem {
  errorId: number;
  message: string;
  longMessage: string | null;
  parameters: { name: string; value: string }[];
}

export class EbayApiError extends Error {
  status: number;             // eBay's HTTP status. 0 means eBay didn't answer at all
  errors: EbayErrorItem[];    // What eBay said was wrong. Empty for a failure with no body
  oauthError: string | null;  // From the token endpoint, e.g. 'invalid_grant' when a refresh token was revoked or expired

  constructor(message: string, status: number, errors: EbayErrorItem[] = [], oauthError: string | null = null) {
    super(message);
    this.name = 'EbayApiError';
    this.status = status;
    this.errors = errors;
    this.oauthError = oauthError;
  }

  // True if eBay listed this error id, e.g. 25803 when something being created already exists
  has_error_id(errorId: number): boolean {
    return this.errors.some((item) => item.errorId === errorId);
  }

  // The value of a named parameter in one of the errors, e.g. the offerId inside "an offer already exists"
  parameter(name: string): string | null {
    for (const item of this.errors) {
      const found = item.parameters.find((param) => param.name === name);
      if (found) return found.value;
    }
    return null;
  }
}

// eBay's Sell APIs: { errors: [{ errorId, message, longMessage, parameters }] }. The token endpoint instead says
// { error: 'invalid_grant', error_description: '...' }. Anything else (an HTML error page) becomes no details
export function parse_ebay_errors(body: unknown): { errors: EbayErrorItem[]; oauthError: string | null; text: string | null } {
  if (typeof body !== 'object' || body === null) return { errors: [], oauthError: null, text: typeof body === 'string' && body.trim() !== '' ? body.trim().slice(0, 300) : null };
  const record = body as Record<string, unknown>;

  const errors: EbayErrorItem[] = [];
  if (Array.isArray(record.errors)) {
    for (const raw of record.errors as unknown[]) {
      if (typeof raw !== 'object' || raw === null) continue;
      const item = raw as Record<string, unknown>;
      const parameters = Array.isArray(item.parameters)
        ? (item.parameters as unknown[]).flatMap((param) => {
          const entry = param as { name?: unknown; value?: unknown };
          return typeof entry.name === 'string' && entry.value !== undefined ? [{ name: entry.name, value: String(entry.value) }] : [];
        })
        : [];
      errors.push({
        errorId: typeof item.errorId === 'number' ? item.errorId : 0,
        message: typeof item.message === 'string' ? item.message : 'Unknown eBay error',
        longMessage: typeof item.longMessage === 'string' ? item.longMessage : null,
        parameters,
      });
    }
  }

  const oauthError = typeof record.error === 'string' ? record.error : null;
  const description = typeof record.error_description === 'string' ? record.error_description : null;
  return { errors, oauthError, text: description ?? (oauthError !== null ? oauthError : null) };
}

// The sentence for a failure: eBay's own long message when it has one, since that names the field that was wrong
export function describe_ebay_failure(status: number, errors: EbayErrorItem[], text: string | null): string {
  if (errors.length > 0) {
    // Several errors usually share a cause, so show up to three and don't flood the screen
    const lines = errors.slice(0, 3).map((item) => item.longMessage ?? item.message);
    return `eBay said: ${lines.join(' ')}`;
  }
  if (text) return `eBay said: ${text}`;
  return status === 0 ? "eBay didn't answer." : `eBay answered with an error (HTTP ${status}).`;
}

export interface EbayRequest {
  env: EbayEnvironment;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;                       // Starts with /, e.g. /sell/inventory/v1/offer
  host?: 'api' | 'apiz';              // Default api
  token: string;                      // The seller's access token
  query?: Record<string, string>;
  body?: unknown;                     // Sent as JSON
  contentLanguage?: boolean;          // Inventory calls that write need Content-Language
}

// eBay calls shouldn't hang a request forever
const TIMEOUT_MS = 30_000;

/*
 * Calls an eBay REST API as a seller and returns the JSON it answers with, or null when eBay answers with no body (204).
 *
 * @param {EbayRequest} request Which call, and the seller's access token
 * @throws {EbayApiError} If eBay answers with an error status, or doesn't answer
 * @returns {Promise<T | null>} The parsed body. The caller says what shape to expect
 */
export async function ebay_request<T>(request: EbayRequest): Promise<T | null> {
  const url = new URL(`${EBAY_HOSTS[request.env][request.host ?? 'api']}${request.path}`);
  for (const [key, value] of Object.entries(request.query ?? {})) url.searchParams.set(key, value);

  const headers: Record<string, string> = {
    Authorization: `Bearer ${request.token}`,
    Accept: 'application/json',
    // Always sent. Node's fetch adds 'Accept-Language: *' when there's none, and eBay answers that with
    // error 25709 "Invalid value for header Accept-Language"
    'Accept-Language': CONTENT_LANGUAGE,
  };
  if (request.body !== undefined) headers['Content-Type'] = 'application/json';
  if (request.contentLanguage) headers['Content-Language'] = CONTENT_LANGUAGE;

  const init: RequestInit = { method: request.method, headers, signal: AbortSignal.timeout(TIMEOUT_MS) };
  if (request.body !== undefined) init.body = JSON.stringify(request.body);

  let response: Response;
  try {
    response = await logged_fetch('ebay', url.toString(), init);
  }
  catch (err) {
    // No answer: no internet, a timeout, eBay down. logged_fetch already logged it
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw new EbayApiError(timedOut ? 'eBay took too long to answer.' : "Couldn't reach eBay.", 0);
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text !== '') {
    try {
      parsed = JSON.parse(text);
    }
    catch {
      parsed = text;
    }
  }

  if (!response.ok) {
    const { errors, oauthError, text: detail } = parse_ebay_errors(parsed);
    throw new EbayApiError(describe_ebay_failure(response.status, errors, detail), response.status, errors, oauthError);
  }

  return parsed === null || typeof parsed === 'string' ? null : (parsed as T);
}
