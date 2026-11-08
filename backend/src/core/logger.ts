// Our own small logger. Every line the backend logs goes through here, so the team can follow a request from its
// route, through the database and outside APIs, and back out, and see what shape the data is in at each step.
//
// Where logs go:
//   - the terminal running `npm run dev`, as readable colored lines (format_entry below)
//   - backend/logs/<date>.jsonl: one JSON object per line (a LogEntry), a new file each day. Git ignores the folder.
//     Read it with `npm run logs` (scripts/view-logs.ts), which prints the same readable lines and can filter them
//
// Levels. LOG_LEVEL in backend/.env picks the lowest one written. Default: debug in development, info in production
//   debug  details for following the data: every SQL query, request bodies, the shape of every response
//   info   one line per request, every call to an outside API, startup
//   warn   something went wrong but was handled: a 4xx answer, a failed query, a fallback
//   error  something failed: a 500, a crash, a lost database connection
//
// Logged automatically, so most code never needs to call the logger:
//   http                       every /api request              core/logging.middleware.ts
//   db                         every query() call              core/db.ts
//   tcgapi, cardsight, tcgcsv  every call to an outside API    core/logged-fetch.ts
//
// Logging something yourself:
//   import { logger } from '../../core/logger.ts';
//   const log = logger('drafts');                // the category: usually the resource or integration's name
//   log.info('Saved draft', { draftId: 4 });     // data is optional. Passwords and tokens in it are hidden
//   log.error('Failed to create draft', err);    // pass a caught error as it is; its message and stack are kept
//
// Lines logged while handling a request get that request's id automatically. The browser gets the id as the
// X-Request-Id response header, and `npm run logs -- --request <id>` shows everything that request did.

import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { styleText } from 'node:util';
import { config } from './config.ts';

// One log line. This is exactly what each line of the .jsonl file holds
export interface LogEntry {
  time: string;                    // When, in UTC, e.g. '2026-11-08T21:42:07.123Z'
  level: LogLevel;
  category: string;                // What wrote it: 'http', 'db', 'tcgapi', 'drafts', ...
  message: string;                 // What happened, readable on its own
  requestId?: string;              // The request being handled when it was written, if any
  data?: Record<string, unknown>;  // Anything else, already passed through preview() so it's safe to print
}

//-------
// Levels
//-------

// Quietest first. A LOG_LEVEL writes that level and every level after it
export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = typeof LOG_LEVELS[number];

export function is_log_level(value: string): value is LogLevel {
  return (LOG_LEVELS as readonly string[]).includes(value);
}

// True if `level` is `min` or louder, e.g. at_least('warn', 'info') is true
export function at_least(level: LogLevel, min: LogLevel): boolean {
  return LOG_LEVELS.indexOf(level) >= LOG_LEVELS.indexOf(min);
}

let minLevel: LogLevel = config.isProduction ? 'info' : 'debug';
if (config.logLevel) {
  if (is_log_level(config.logLevel)) minLevel = config.logLevel;
  else console.warn(`LOG_LEVEL=${config.logLevel} isn't one of ${LOG_LEVELS.join(', ')}. Logging at ${minLevel}`);
}

export function current_log_level(): LogLevel {
  return minLevel;
}

// For scripts that want a different level than the server, e.g. import-cards.ts only shows warnings and errors
export function set_log_level(level: LogLevel): void {
  minLevel = level;
}

// True if a line at this level would be written. Check it first when building the line's data takes work
export function is_level_enabled(level: LogLevel): boolean {
  return at_least(level, minLevel);
}

//--------------------------------
// Which request is this line for?
//--------------------------------

// AsyncLocalStorage is built into Node. It keeps a value for everything that runs because of one request, across
// awaits, timers and database calls, without passing it along as an argument. Here the value is the request's id.
// logging.middleware.ts starts one for each request
const requestContext = new AsyncLocalStorage<string>();

// Run fn, and everything it starts, as part of the request with this id
export function run_with_request_id<T>(requestId: string, fn: () => T): T {
  return requestContext.run(requestId, fn);
}

//---------------
// Writing a line
//---------------

export type Logger = Record<LogLevel, (message: string, data?: unknown) => void>;

// A logger for one category, e.g. const log = logger('drafts'); log.info('Saved draft', { draftId: 4 })
export function logger(category: string): Logger {
  return {
    debug: (message, data) => write('debug', category, message, data),
    info: (message, data) => write('info', category, message, data),
    warn: (message, data) => write('warn', category, message, data),
    error: (message, data) => write('error', category, message, data),
  };
}

function write(level: LogLevel, category: string, message: string, data: unknown): void {
  if (!is_level_enabled(level)) return;

  const now = new Date();
  const entry: LogEntry = { time: now.toISOString(), level, category, message };
  const requestId = requestContext.getStore();
  if (requestId) entry.requestId = requestId;
  const details = to_details(data);
  if (details) entry.data = details;

  console.log(format_entry(entry));
  write_to_file(entry, now);
}

// What the caller passed as data, as an object of safe, JSON-ready values.
// A caught error becomes { error: {...} }; anything else that isn't an object becomes { value: ... }
function to_details(data: unknown): Record<string, unknown> | undefined {
  if (data === undefined) return undefined;
  const wrapped = data instanceof Error ? { error: data } : is_plain_object(data) ? data : { value: data };
  const details = preview(wrapped) as Record<string, unknown>;
  return Object.keys(details).length > 0 ? details : undefined;
}

function is_plain_object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

//--------------
// The log files
//--------------

// backend/logs/, next to src/
export const LOG_DIR = fileURLToPath(new URL('../../logs/', import.meta.url));

// The file for a day, by the computer's own date: backend/logs/2026-11-08.jsonl
export function log_file_for(date: Date): string {
  return path.join(LOG_DIR, `${local_date(date)}.jsonl`);
}

let fileProblemReported = false;

// appendFileSync waits until the line is in the file. That's slower than a stream, but it's simple, keeps lines in
// order, and the last line before a crash is never lost. Plenty fast for a dev server
function write_to_file(entry: LogEntry, now: Date): void {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.appendFileSync(log_file_for(now), JSON.stringify(entry) + '\n');
  }
  catch (err) {
    // Say so once instead of on every line. The terminal keeps getting every line
    if (!fileProblemReported) {
      fileProblemReported = true;
      console.error(`Logger can't write to ${LOG_DIR}: ${(err as Error).message}`);
    }
  }
}

//------------------------------------------------
// What the data looks like: preview() and shape()
//------------------------------------------------

const MAX_DEPTH = 5;      // Objects nested deeper than this become '{…}'
const MAX_STRING = 500;   // Longer strings are cut, saying how much was cut
const MAX_ITEMS = 10;     // Array items shown
const MAX_KEYS = 30;      // Object keys shown

// Values under these keys are never logged: password, refreshToken, token_hash, authorization, x-api-key, ...
const SECRET_KEY = /pass(word|wd)|token|secret|authorization|api[-_]?key|cookie|hash|signature/i;

/*
 * A copy of a value that's safe to log: secrets hidden, long strings and arrays cut, nothing that breaks JSON.
 * Every logged data object goes through this, so callers can pass req.body, a database row or an error as they are.
 *
 *   preview({ username: 'mark', password: 'hunter22' })   ->  { username: 'mark', password: '[hidden]' }
 *   preview(Buffer.from(image))                           ->  '[48213 bytes]'
 */
export function preview(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length <= MAX_STRING ? value : `${value.slice(0, MAX_STRING)}… (${value.length - MAX_STRING} more chars)`;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value !== 'object') return `[${typeof value}]`; // a function or symbol
  if (value instanceof Error) return preview_error(value, depth);
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array) return `[${value.length} bytes]`; // Buffers are Uint8Arrays
  if (depth >= MAX_DEPTH) return Array.isArray(value) ? '[…]' : '{…}';

  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ITEMS).map((item) => preview(item, depth + 1));
    if (value.length > MAX_ITEMS) items.push(`… ${value.length - MAX_ITEMS} more`);
    return items;
  }

  const result: Record<string, unknown> = {};
  const entries = Object.entries(value);
  for (const [key, item] of entries.slice(0, MAX_KEYS)) {
    if (SECRET_KEY.test(key)) {
      result[key] = '[hidden]';
      continue;
    }
    const safe = preview(item, depth + 1);
    if (safe !== undefined) result[key] = safe;
  }
  if (entries.length > MAX_KEYS) result['…'] = `${entries.length - MAX_KEYS} more keys`;
  return result;
}

// Secrets in a URL's query string: ?api_key=abc -> ?api_key=[hidden]. Our APIs take keys in headers, but just in case
export function hide_url_secrets(url: string): string {
  return url.replace(/([?&](?:api[-_]?key|key|token|secret|password)=)[^&]*/gi, '$1[hidden]');
}

// An Error's fields aren't enumerable, so JSON.stringify(err) is just {}. Copy the useful ones by hand.
// code and detail come from Postgres (e.g. code '23505' is a unique violation), status from TcgapiError
function preview_error(err: Error, depth: number): Record<string, unknown> {
  const result: Record<string, unknown> = { name: err.name, message: err.message };
  const extra = err as Error & { code?: unknown; detail?: unknown; status?: unknown };
  if (extra.code !== undefined) result.code = preview(extra.code, depth + 1);
  if (extra.detail !== undefined) result.detail = preview(extra.detail, depth + 1);
  if (extra.status !== undefined) result.status = preview(extra.status, depth + 1);
  if (err.stack) result.stack = err.stack;
  if (err.cause !== undefined) result.cause = preview(err.cause, depth + 1);
  return result;
}

const SHAPE_MAX_DEPTH = 3;
const SHAPE_MAX_KEYS = 20;
const SHAPE_MAX_LENGTH = 400;

/*
 * A TypeScript-like outline of a value: its keys and their types, not its contents. Arrays show the shape of their
 * first item, then their length in brackets. Good for seeing what a query returned or what a response sent back.
 *
 *   shape([{ id: 4, cardName: 'Pikachu', prices: [1.5, 2] }, ...11 more])
 *     ->  '{ id: number, cardName: string, prices: number[2] }[12]'
 */
export function shape(value: unknown): string {
  const outline = shape_of(value, 0);
  return outline.length <= SHAPE_MAX_LENGTH ? outline : `${outline.slice(0, SHAPE_MAX_LENGTH)}…`;
}

function shape_of(value: unknown, depth: number): string {
  if (value === null) return 'null';
  if (typeof value !== 'object') return typeof value; // 'string', 'number', 'boolean', 'undefined', ...
  if (value instanceof Date) return 'Date';
  if (value instanceof Uint8Array) return `bytes[${value.length}]`;
  if (Array.isArray(value)) {
    return value.length === 0 ? '[]' : `${shape_of(value[0], depth)}[${value.length}]`;
  }

  const entries = Object.entries(value);
  if (entries.length === 0) return '{}';
  if (depth >= SHAPE_MAX_DEPTH) return '{…}';
  const fields = entries.slice(0, SHAPE_MAX_KEYS).map(([key, item]) => `${key}: ${shape_of(item, depth + 1)}`);
  if (entries.length > SHAPE_MAX_KEYS) fields.push(`… ${entries.length - SHAPE_MAX_KEYS} more`);
  return `{ ${fields.join(', ')} }`;
}

//-------
// Timing
//-------

// Milliseconds since `started` (a performance.now() reading). One decimal under 10 ms, where it matters
export function elapsed_ms(started: number): number {
  const ms = performance.now() - started;
  return ms < 10 ? Math.round(ms * 10) / 10 : Math.round(ms);
}

//---------------------------------------
// What a line looks like in the terminal
//---------------------------------------
//
//   21:42:07.131 INFO  http        9f2c1a7e ← POST /api/drafts/addDraft 201 in 34 ms
//                                           user: 4
//
// Local time, level, category, request id (blank outside a request), message. Each data key gets its own line
// underneath. Used for the terminal here and by `npm run logs`

const CATEGORY_WIDTH = 11; // 'inventories'
const REQUEST_ID_WIDTH = 8;
const DETAIL_INDENT = ' '.repeat(12 + 1 + 5 + 1 + CATEGORY_WIDTH + 1 + REQUEST_ID_WIDTH + 1);
const MAX_DETAIL_LENGTH = 400; // Longer data values are cut in the terminal. The file keeps them whole

const LEVEL_STYLE = { debug: 'gray', info: 'green', warn: 'yellow', error: 'red' } as const;

// styleText adds color only when the output is a terminal that supports it, so piping to a file stays plain text
export function format_entry(entry: LogEntry, options: { full?: boolean } = {}): string {
  const head = [
    styleText('gray', clock_time(new Date(entry.time))),
    styleText(LEVEL_STYLE[entry.level], entry.level.toUpperCase().padEnd(5)),
    styleText('cyan', entry.category.padEnd(CATEGORY_WIDTH)),
    styleText('gray', (entry.requestId ?? '').padEnd(REQUEST_ID_WIDTH)),
    entry.message,
  ].join(' ');

  const details = Object.entries(entry.data ?? {}).map(
    ([key, value]) => `${DETAIL_INDENT}${styleText('gray', `${key}:`)} ${format_detail(value, options.full ?? false)}`,
  );
  return [head, ...details].join('\n');
}

function format_detail(value: unknown, full: boolean): string {
  if (is_logged_error(value)) return format_error(value).join(`\n${DETAIL_INDENT}  `);

  // Strings as they are, so shapes and messages read without quotes. Everything else as compact JSON
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return full || text.length <= MAX_DETAIL_LENGTH ? text : `${text.slice(0, MAX_DETAIL_LENGTH)}…`;
}

type LoggedError = Record<string, unknown> & { stack: string };

// An error after preview_error() turned it into a plain object
function is_logged_error(value: unknown): value is LoggedError {
  return typeof value === 'object' && value !== null && 'stack' in value && typeof value.stack === 'string';
}

// An error's stack, one line per frame, then code/detail if Postgres sent them, then what caused it.
// fetch() errors only say 'fetch failed'; the real reason (ECONNREFUSED, a DNS failure) is in the cause
function format_error(err: LoggedError): string[] {
  const { stack, name: _name, message: _message, cause, ...rest } = err;
  const lines = stack.split('\n');
  if (Object.keys(rest).length > 0) lines.push(JSON.stringify(rest));
  if (is_logged_error(cause)) {
    const [first, ...others] = format_error(cause);
    lines.push(`caused by: ${first}`, ...others);
  }
  else if (cause !== undefined) lines.push(`caused by: ${JSON.stringify(cause)}`);
  return lines;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

// 2026-11-08, in the computer's time zone
function local_date(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

// 21:42:07.131, in the computer's time zone
function clock_time(date: Date): string {
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}.${ms}`;
}
