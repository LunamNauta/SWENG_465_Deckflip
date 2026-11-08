// Reads the backend's log files (backend/logs/<date>.jsonl, written by core/logger.ts) and prints them as the same
// readable lines the dev terminal shows. Run it from the repo root:
//
//   npm run logs                           today's log
//   npm run logs -- --follow               keep printing new lines as they're written (Ctrl+C to stop)
//   npm run logs -- --request 9f2c1a7e     everything one request did (the id is in the X-Request-Id response header)
//   npm run logs -- --level warn           only warnings and errors
//   npm run logs -- --category db          one category: http, db, tcgapi, cardsight, drafts, ...
//   npm run logs -- --search Pikachu       lines whose message or data contains this text (any case)
//   npm run logs -- --date 2026-11-07      another day
//   npm run logs -- --tail 50              only the last 50 lines that match
//   npm run logs -- --full                 don't cut long values short
//
// Options can be combined, e.g. npm run logs -- --category db --level warn --follow

import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { parseArgs } from 'node:util';
import { at_least, format_entry, is_log_level, LOG_DIR, log_file_for, LOG_LEVELS } from '../core/logger.ts';
import type { LogEntry, LogLevel } from '../core/logger.ts';

const USAGE = 'Options: --follow, --request <id>, --level <debug|info|warn|error>, --category <name>, --search <text>, '
  + '--date <YYYY-MM-DD>, --tail <count>, --full. See src/scripts/view-logs.ts';

function read_options() {
  try {
    return parseArgs({
      options: {
        follow: { type: 'boolean', short: 'f' },
        request: { type: 'string', short: 'r' },
        level: { type: 'string', short: 'l' },
        category: { type: 'string', short: 'c' },
        search: { type: 'string', short: 's' },
        date: { type: 'string', short: 'd' },
        tail: { type: 'string', short: 'n' },
        full: { type: 'boolean' },
      },
    }).values;
  }
  catch (err) {
    return stop(`${(err as Error).message}\n${USAGE}`); // An option we don't know, or one missing its value
  }
}

const options = read_options();
const minLevel: LogLevel = options.level === undefined ? 'debug' : checked_level(options.level);
const search = options.search?.toLowerCase();
const tail = options.tail === undefined ? undefined : checked_count(options.tail);
const full = options.full ?? false;

if (options.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(options.date)) {
  stop(`--date should look like 2026-11-08, not '${options.date}'`);
}

// The file to read. Following today's log moves on to the next day's file at midnight
function current_file(): string {
  return options.date === undefined ? log_file_for(new Date()) : path.join(LOG_DIR, `${options.date}.jsonl`);
}

//---------------------------------
// Print what's already in the file
//---------------------------------

let file = current_file();

if (!fs.existsSync(file) && !options.follow) {
  const days = fs.existsSync(LOG_DIR) ? fs.readdirSync(LOG_DIR).filter((name) => name.endsWith('.jsonl')).sort() : [];
  stop(days.length === 0
    ? `No logs yet in ${LOG_DIR}. Start the backend with npm run dev`
    : `No log file ${path.basename(file)}. Days with logs: ${days.map((name) => name.replace('.jsonl', '')).join(', ')}`);
}

const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n') : [];
const matching = existing.map(parse).filter((entry): entry is LogEntry => entry !== null && matches(entry));
// Following without --tail starts with the last 20 lines, like tail -f
const shown = tail ?? (options.follow ? 20 : undefined);
for (const entry of shown === undefined ? matching : matching.slice(-shown)) print(entry);

//---------------------------------------------
// --follow: print new lines as they're written
//---------------------------------------------

if (options.follow) {
  let offset = fs.existsSync(file) ? fs.statSync(file).size : 0;
  let partial = ''; // The end of a line still being written
  let decoder = new StringDecoder('utf8');

  // Check for new lines twice a second. Simpler and more reliable across systems than fs.watch
  setInterval(() => {
    const now = current_file();
    if (now !== file) {
      file = now;
      offset = 0;
      partial = '';
      decoder = new StringDecoder('utf8');
    }
    if (!fs.existsSync(file)) return;

    const size = fs.statSync(file).size;
    if (size < offset) offset = 0; // The file was deleted and started again
    if (size === offset) return;

    const bytes = Buffer.alloc(size - offset);
    const fd = fs.openSync(file, 'r');
    fs.readSync(fd, bytes, 0, bytes.length, offset);
    fs.closeSync(fd);
    offset = size;

    const lines = (partial + decoder.write(bytes)).split('\n');
    partial = lines.pop() ?? '';
    for (const line of lines) {
      const entry = parse(line);
      if (entry && matches(entry)) print(entry);
    }
  }, 500);
}

//--------
// Helpers
//--------

function parse(line: string): LogEntry | null {
  if (!line.trim()) return null;
  try {
    return JSON.parse(line) as LogEntry;
  }
  catch {
    return null; // A line cut off by a crash, or something else written into the file
  }
}

function matches(entry: LogEntry): boolean {
  if (!at_least(entry.level, minLevel)) return false;
  if (options.category !== undefined && entry.category !== options.category) return false;
  if (options.request !== undefined && entry.requestId !== options.request) return false;
  if (search !== undefined && !JSON.stringify(entry).toLowerCase().includes(search)) return false;
  return true;
}

function print(entry: LogEntry): void {
  console.log(format_entry(entry, { full }));
}

function checked_level(value: string): LogLevel {
  if (!is_log_level(value)) stop(`--level should be one of ${LOG_LEVELS.join(', ')}, not '${value}'`);
  return value;
}

function checked_count(value: string): number {
  const count = Number(value);
  if (!Number.isInteger(count) || count < 1) stop(`--tail should be a whole number above 0, not '${value}'`);
  return count;
}

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}
