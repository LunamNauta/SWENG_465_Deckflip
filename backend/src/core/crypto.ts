// Encrypts secrets before they're saved in the database, e.g. a seller's eBay tokens (api/ebay/ebay.repo.ts).
// AES-256-GCM: encrypted and tamper-proof, so a changed or truncated value fails to decrypt instead of giving garbage.
// A stolen database dump isn't enough to use the tokens: the key (EBAY_TOKEN_KEY, or JWT_SECRET) lives only in backend/.env

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12; // GCM's standard size. A new random one for every value, never reused with the same key
const VERSION = 'v1'; // So the format can change later without breaking saved values

// The secret in .env can be any length. HKDF turns it into exactly the 32 bytes AES-256 needs.
// The label keeps this key different from one derived from the same secret for another purpose
function derive_key(secret: string): Buffer {
  if (secret === '') throw new Error('No encryption key. Set EBAY_TOKEN_KEY (or JWT_SECRET) in backend/.env');
  return Buffer.from(hkdfSync('sha256', secret, 'deckflip', 'deckflip-secret-box', 32));
}

/*
 * Encrypts text into one string that's safe to store: 'v1.<iv>.<tag>.<ciphertext>', each part base64url.
 *
 * @param {string} plain The text to protect, e.g. a refresh token
 * @param {string} secret The key from backend/.env
 * @returns {string} The encrypted value. The same text encrypts differently every time
 */
export function encrypt_text(plain: string, secret: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, derive_key(secret), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64url'), tag.toString('base64url'), encrypted.toString('base64url')].join('.');
}

/*
 * Reverses encrypt_text.
 *
 * @param {string} stored What encrypt_text returned
 * @param {string} secret The same key it was encrypted with
 * @throws {Error} If the value was changed, or the key is different (for example EBAY_TOKEN_KEY was changed)
 * @returns {string} The original text
 */
export function decrypt_text(stored: string, secret: string): string {
  const [version, iv, tag, encrypted] = stored.split('.');
  if (version !== VERSION || !iv || !tag || encrypted === undefined) throw new Error('Not an encrypted value');

  const decipher = createDecipheriv(ALGORITHM, derive_key(secret), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64url')), decipher.final()]).toString('utf8');
}
