// src/core/request-origin.ts: the address the API docs point "Try it out" at
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { request_origin } from '../../src/core/request-origin.ts';

function req(headers: Record<string, string>, protocol = 'http') {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { protocol, get: (name: string) => lower[name.toLowerCase()] };
}

describe('request_origin', () => {
  it('uses the Host header and the protocol of a direct request', () => {
    assert.equal(request_origin(req({ Host: 'localhost:5050' })), 'http://localhost:5050');
  });

  it('prefers what a reverse proxy forwarded, so a deployed site gets its public https address', () => {
    assert.equal(request_origin(req({ Host: 'backend:5050', 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'deckflip.shop' })), 'https://deckflip.shop');
  });

  it('takes the first value when several proxies added to a header', () => {
    assert.equal(request_origin(req({ Host: 'x', 'X-Forwarded-Proto': 'https, http', 'X-Forwarded-Host': 'deckflip.shop, internal:5050' })), 'https://deckflip.shop');
  });

  it('accepts an IPv6 host with a port', () => {
    assert.equal(request_origin(req({ Host: '[::1]:5050' })), 'http://[::1]:5050');
  });

  it('refuses a missing or odd Host, so the docs stay relative', () => {
    assert.equal(request_origin(req({})), null);
    assert.equal(request_origin(req({ Host: 'evil.com/<script>' })), null);
    assert.equal(request_origin(req({ Host: 'a b' })), null);
    assert.equal(request_origin(req({ Host: 'deckflip.shop', 'X-Forwarded-Proto': 'javascript' })), null);
  });
});
