// core/crypto.ts: eBay tokens are encrypted before they reach the database, so these properties matter
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decrypt_text, encrypt_text } from '../../src/core/crypto.ts';

const KEY = 'a-long-random-secret';

describe('encrypt_text / decrypt_text', () => {
  it('round-trips text, including unicode and empty text', () => {
    for (const text of ['refresh-token-abc', '', 'Pokémon ✨ 日本語', 'x'.repeat(5000)]) {
      assert.equal(decrypt_text(encrypt_text(text, KEY), KEY), text);
    }
  });

  it('does not store the text in the clear', () => {
    assert.ok(!encrypt_text('super-secret-token', KEY).includes('super-secret-token'));
  });

  it('encrypts the same text differently every time (a fresh random IV)', () => {
    assert.notEqual(encrypt_text('same', KEY), encrypt_text('same', KEY));
  });

  it('writes the documented format: v1.<iv>.<tag>.<ciphertext>', () => {
    const parts = encrypt_text('hello', KEY).split('.');
    assert.equal(parts.length, 4);
    assert.equal(parts[0], 'v1');
    assert.equal(Buffer.from(parts[1]!, 'base64url').length, 12); // GCM's standard IV size
    assert.equal(Buffer.from(parts[2]!, 'base64url').length, 16); // the auth tag
  });

  it('refuses to decrypt with a different key (for example EBAY_TOKEN_KEY was changed)', () => {
    assert.throws(() => decrypt_text(encrypt_text('token', KEY), 'another-key'));
  });

  it('refuses a value that was tampered with', () => {
    const [version, iv, tag, encrypted] = encrypt_text('token-value', KEY).split('.') as [string, string, string, string];
    const flipped = Buffer.from(encrypted, 'base64url');
    flipped[0] = flipped[0]! ^ 0xff;
    assert.throws(() => decrypt_text([version, iv, tag, flipped.toString('base64url')].join('.'), KEY));
  });

  it('refuses a truncated value or one with no version', () => {
    const good = encrypt_text('token', KEY);
    assert.throws(() => decrypt_text(good.split('.').slice(0, 3).join('.'), KEY), /Not an encrypted value/);
    assert.throws(() => decrypt_text('plain text', KEY), /Not an encrypted value/);
    assert.throws(() => decrypt_text(good.replace(/^v1/, 'v9'), KEY), /Not an encrypted value/);
  });

  it('will not encrypt or decrypt without a key', () => {
    assert.throws(() => encrypt_text('token', ''), /No encryption key/);
    assert.throws(() => decrypt_text(encrypt_text('token', KEY), ''), /No encryption key/);
  });
});
