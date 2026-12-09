// integrations/ebay/notifications.ts and constants.ts: eBay's account deletion notices (a legal requirement for production keys)
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { challenge_response, read_deletion_notice } from '../../src/integrations/ebay/notifications.ts';
import { EBAY_HOSTS, listing_url, new_location_key } from '../../src/integrations/ebay/constants.ts';

describe('challenge_response', () => {
  it('is the SHA-256 of the code, then the token, then the endpoint, in that order', () => {
    const expected = createHash('sha256').update('code123' + 'tok' + 'https://x.test/hook').digest('hex');
    assert.equal(challenge_response('code123', 'tok', 'https://x.test/hook'), expected);
  });

  it('changes if the order of the inputs is swapped (eBay checks the exact order)', () => {
    assert.notEqual(challenge_response('a', 'b', 'c'), challenge_response('b', 'a', 'c'));
  });

  it('is lowercase hex of 64 characters', () => {
    assert.match(challenge_response('a', 'b', 'c'), /^[0-9a-f]{64}$/);
  });
});

describe('read_deletion_notice', () => {
  const notice = (data: unknown) => ({ metadata: { topic: 'MARKETPLACE_ACCOUNT_DELETION' }, notification: { data } });

  it('reads who the notice is about', () => {
    assert.deepEqual(read_deletion_notice(notice({ username: 'seller1', userId: 'abc123', eiasToken: 'x' })), { userId: 'abc123', username: 'seller1' });
  });

  it('accepts a notice that names only one of them', () => {
    assert.deepEqual(read_deletion_notice(notice({ userId: 'abc123' })), { userId: 'abc123', username: null });
    assert.deepEqual(read_deletion_notice(notice({ username: 'seller1' })), { userId: null, username: 'seller1' });
  });

  it('gives null for anything that is not a notice naming somebody', () => {
    for (const bad of [null, undefined, 'text', 5, [], {}, { notification: null }, { notification: {} }, notice({}), notice({ userId: '', username: '' }), notice({ userId: 5 }), notice(null)]) {
      assert.equal(read_deletion_notice(bad), null, JSON.stringify(bad));
    }
  });
});

describe('eBay constants', () => {
  it('keeps sandbox and production on separate hosts', () => {
    assert.match(EBAY_HOSTS.sandbox.api, /sandbox/);
    assert.ok(!EBAY_HOSTS.production.api.includes('sandbox'));
    assert.equal(EBAY_HOSTS.production.api, 'https://api.ebay.com');
  });

  it('builds the listing page address, escaping the id', () => {
    assert.equal(listing_url('production', '1234'), 'https://www.ebay.com/itm/1234');
    assert.equal(listing_url('sandbox', '12/34'), 'https://www.sandbox.ebay.com/itm/12%2F34');
  });

  it('makes a ship-from key unique per call time and short enough for eBay (36 characters)', () => {
    const key = new_location_key(123456);
    assert.match(key, /^deckflip-123456-[0-9a-z]+$/);
    assert.ok(key.length <= 36, `${key.length} characters`);
  });
});
