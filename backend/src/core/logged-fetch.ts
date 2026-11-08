// fetch() for calls to other companies' APIs. Each call gets one log line: which API, the URL, the status and how long
// it took. Every integration calls this instead of fetch(), so the logs show every request that counts toward a limit
// (TCGAPI allows 100 a day, CardSight 750 a month).
//
//   21:42:07.110 INFO  tcgapi      9f2c1a7e GET https://api.tcgapi.dev/v1/search?q=Pikachu&game=pokemon → 200 in 310 ms
//                                           response: { data: { id: number, name: string, … }[1], meta: {…}, … }
//
// The response under it: its shape on success (debug only), or the body itself when the API said no (any level)

import { elapsed_ms, hide_url_secrets, is_level_enabled, logger, shape } from './logger.ts';

/*
 * Same as fetch(url, init), plus a log line.
 *
 * @param {string} service Which API this is, used as the log category: 'tcgapi', 'cardsight', 'tcgcsv'
 * @param {string} url The full URL
 * @param {RequestInit} init fetch options (method, headers, body). Headers are never logged, so API keys stay out
 * @throws {Error} If there was no answer at all, the same as fetch()
 * @returns {Promise<Response>} The response, unread
 */
export async function logged_fetch(service: string, url: string, init: RequestInit = {}): Promise<Response> {
  const log = logger(service);
  const call = `${init.method ?? 'GET'} ${hide_url_secrets(url)}`;
  const started = performance.now();

  let response: Response;
  try {
    response = await fetch(url, init);
  }
  catch (err) {
    // No answer at all: no internet, the name didn't resolve, the connection was refused
    log.error(`${call} failed after ${elapsed_ms(started)} ms`, err);
    throw err;
  }
  const ms = elapsed_ms(started);

  // 404 is how these APIs say "no such card" or "no file for that set", which our code expects. Anything else not ok
  // (a bad API key, an exhausted limit, the API being down) is worth noticing
  const fine = response.ok || response.status === 404;

  const data: Record<string, unknown> = {};
  if (!fine) data.response = await read_body(response);
  else if (is_level_enabled('debug')) {
    const body = await read_body(response);
    if (typeof body === 'object' && body !== null) data.response = shape(body);
  }

  log[fine ? 'info' : 'warn'](`${call} → ${response.status} in ${ms} ms`, data);
  return response;
}

// The body as JSON, or as text if it isn't JSON. Read from a copy, so the caller can still read the response
async function read_body(response: Response): Promise<unknown> {
  try {
    const text = await response.clone().text();
    try {
      return JSON.parse(text);
    }
    catch {
      return text;
    }
  }
  catch {
    return undefined;
  }
}
