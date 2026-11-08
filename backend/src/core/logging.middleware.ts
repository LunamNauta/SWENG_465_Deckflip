// Logs every /api request: a line when it arrives (debug) and a line when the response is sent (info, or warn/error
// for 4xx/5xx). Everything in between, like SQL queries, outside API calls and errors, is logged with the same request id,
// so the lines read as the story of one request. The id is also sent back as the X-Request-Id header, so it can be
// found in the browser's Network tab and looked up with `npm run logs -- --request <id>`.
//
//   21:42:07.101 DEBUG http        9f2c1a7e → POST /api/drafts/addDraft
//   21:42:07.104 DEBUG db          9f2c1a7e SELECT * FROM existing_cards WHERE tcgplayer_id = $1 → 1 row in 2 ms
//   21:42:07.131 INFO  http        9f2c1a7e ← POST /api/drafts/addDraft 201 in 34 ms
//                                           user: 4
//                                           body: {"game":"Pokemon","tcgplayerId":675867,"printing":"Normal"}
//                                           response: { id: number, game: string, cardName: string, … }
//
// The data under the last line:
//   user      the logged-in user's id, once requireAuth (auth.middleware.ts) has checked the token
//   body      what was sent (debug only), with passwords and tokens hidden
//   response  what was sent back: its shape on success (debug only), the body itself on a 4xx or 5xx

import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { elapsed_ms, hide_url_secrets, is_level_enabled, logger, run_with_request_id, shape } from './logger.ts';
import type { LogLevel } from './logger.ts';

const log = logger('http');

// Put this before every other middleware and route in server.ts, so it times and sees every request
export function log_requests(req: Request, res: Response, next: NextFunction): void {
  // In production the backend also serves the frontend's files. Those aren't worth a line each
  if (!req.originalUrl.startsWith('/api')) {
    next();
    return;
  }

  const requestId = randomUUID().slice(0, 8);
  const started = performance.now();
  const request = `${req.method} ${hide_url_secrets(req.originalUrl)}`; // e.g. 'GET /api/cards/names?q=charzard'
  res.setHeader('X-Request-Id', requestId);

  // Keep a reference to whatever the controller sends with res.json(), to log it when the response is done
  let responseBody: unknown;
  const send_json = res.json.bind(res);
  res.json = (body?: unknown) => {
    responseBody = body;
    return send_json(body);
  };

  run_with_request_id(requestId, () => {
    log.debug(`→ ${request}`);

    // 'close' fires once the response is sent, or when the browser stops waiting before that
    res.on('close', () => {
      // Events can fire outside the request's context, so give this line the id again
      run_with_request_id(requestId, () => {
        const ms = elapsed_ms(started);
        const status = res.statusCode;
        const data: Record<string, unknown> = {};
        if (res.locals.userId !== undefined) data.user = res.locals.userId;
        if (is_level_enabled('debug') && has_content(req.body)) data.body = req.body;

        if (!res.writableFinished) {
          log.warn(`← ${request} closed by the client after ${ms} ms, before a response was sent`, data);
          return;
        }

        if (status >= 400) data.response = responseBody;
        else if (is_level_enabled('debug') && responseBody !== undefined) data.response = shape(responseBody);

        const level: LogLevel = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
        log[level](`← ${request} ${status} in ${ms} ms`, data);
      });
    });

    next();
  });
}

// server.ts makes a missing body {}, which isn't worth a line
function has_content(body: unknown): boolean {
  return typeof body === 'object' && body !== null && Object.keys(body).length > 0;
}
