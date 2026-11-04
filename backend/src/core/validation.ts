// Small checks controllers use on req.query and req.body before trusting a value

// CardSight's card ids are UUIDs, e.g. '550e8400-e29b-41d4-a716-446655440000'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The largest value a Postgres INTEGER column holds. Anything bigger makes the query fail
const MAX_DB_INTEGER = 2147483647;

export function is_uuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

// True if value is a positive whole number that fits an INTEGER column, e.g. a draft id or tcgplayer id
export function is_db_id(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_DB_INTEGER;
}

// True if value is a string with something other than spaces in it
export function is_filled(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

// A query string value with the spaces trimmed off, or null if it's missing or empty
export function query_text(value: unknown): string | null {
  return is_filled(value) ? value.trim() : null;
}
