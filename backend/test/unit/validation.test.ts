// core/validation.ts and core/games.ts: the checks every controller leans on before trusting a request
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { is_db_id, is_filled, is_uuid, query_text } from '../../src/core/validation.ts';
import { GAMES, INVALID_GAME, is_game } from '../../src/core/games.ts';

describe('is_db_id', () => {
  it('accepts whole numbers from 1 up to the largest Postgres INTEGER', () => {
    for (const ok of [1, 2, 41, 2147483647]) assert.equal(is_db_id(ok), true, String(ok));
  });

  it('rejects zero, negatives, fractions, too-large numbers and non-numbers', () => {
    // 2147483648 would make Postgres fail the query, so it has to be a 400 here instead of a 500
    for (const bad of [0, -1, 1.5, 2147483648, NaN, Infinity, '5', null, undefined, {}, [], true]) {
      assert.equal(is_db_id(bad), false, String(bad));
    }
  });
});

describe('is_filled', () => {
  it('is true for text with something other than spaces in it', () => {
    assert.equal(is_filled('a'), true);
    assert.equal(is_filled('  a  '), true);
  });

  it('is false for empty or blank text, and for anything that is not text', () => {
    for (const bad of ['', '   ', '\n\t', 5, null, undefined, {}, []]) assert.equal(is_filled(bad), false);
  });
});

describe('query_text', () => {
  it('trims a value, and gives null when it is missing or blank', () => {
    assert.equal(query_text('  charizard '), 'charizard');
    assert.equal(query_text(''), null);
    assert.equal(query_text('   '), null);
    assert.equal(query_text(undefined), null);
    assert.equal(query_text(['a', 'b']), null); // ?q=a&q=b arrives as an array
  });
});

describe('is_uuid', () => {
  it('accepts a UUID in either case', () => {
    assert.equal(is_uuid('550e8400-e29b-41d4-a716-446655440000'), true);
    assert.equal(is_uuid('550E8400-E29B-41D4-A716-446655440000'), true);
  });

  it('rejects anything else', () => {
    for (const bad of ['', 'not-a-uuid', '550e8400e29b41d4a716446655440000', '550e8400-e29b-41d4-a716-44665544000g', 42, null]) {
      assert.equal(is_uuid(bad), false, String(bad));
    }
  });
});

describe('games', () => {
  it('knows Pokemon and Magic, and nothing else', () => {
    assert.deepEqual([...GAMES], ['Pokemon', 'Magic']);
    assert.equal(is_game('Pokemon'), true);
    assert.equal(is_game('Magic'), true);
    for (const bad of ['pokemon', 'Yugioh', '', null, undefined, 1]) assert.equal(is_game(bad), false, String(bad));
  });

  it('has an error message that names the allowed games', () => {
    assert.match(INVALID_GAME, /Pokemon, Magic/);
  });
});
