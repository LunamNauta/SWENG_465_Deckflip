// integrations/ebay/client.ts and oauth.ts: reading eBay's error replies, and building the sign-in address
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { quiet_app } from '../helpers/mocks.ts';

await quiet_app();
const client = await import('../../src/integrations/ebay/client.ts');
const oauth = await import('../../src/integrations/ebay/oauth.ts');
const { EBAY_SCOPES } = await import('../../src/integrations/ebay/constants.ts');

describe('parse_ebay_errors', () => {
  it('reads the Sell API error list, with parameters', () => {
    const parsed = client.parse_ebay_errors({
      errors: [{ errorId: 25803, message: 'Offer exists', longMessage: 'An offer already exists for this SKU.', parameters: [{ name: 'offerId', value: 123 }] }],
    });
    assert.deepEqual(parsed.errors, [{
      errorId: 25803, message: 'Offer exists', longMessage: 'An offer already exists for this SKU.', parameters: [{ name: 'offerId', value: '123' }],
    }]);
    assert.equal(parsed.oauthError, null);
  });

  it('reads the token endpoint reply', () => {
    const parsed = client.parse_ebay_errors({ error: 'invalid_grant', error_description: 'the refresh token is revoked' });
    assert.equal(parsed.oauthError, 'invalid_grant');
    assert.equal(parsed.text, 'the refresh token is revoked');
    assert.deepEqual(parsed.errors, []);
  });

  it('fills in defaults for a sparse error', () => {
    const parsed = client.parse_ebay_errors({ errors: [{}] });
    assert.deepEqual(parsed.errors, [{ errorId: 0, message: 'Unknown eBay error', longMessage: null, parameters: [] }]);
  });

  it('survives garbage: an HTML page, null, a number, junk entries', () => {
    assert.deepEqual(client.parse_ebay_errors('<html>Bad gateway</html>'), { errors: [], oauthError: null, text: '<html>Bad gateway</html>' });
    assert.deepEqual(client.parse_ebay_errors(null), { errors: [], oauthError: null, text: null });
    assert.deepEqual(client.parse_ebay_errors(42), { errors: [], oauthError: null, text: null });
    assert.deepEqual(client.parse_ebay_errors({ errors: [null, 'x', 5] }).errors, []);
    assert.equal(client.parse_ebay_errors('   ').text, null);
  });

  it('cuts a very long text body', () => {
    assert.equal(client.parse_ebay_errors('x'.repeat(1000)).text?.length, 300);
  });
});

describe('describe_ebay_failure (the sentence shown to the seller)', () => {
  it('prefers eBay\'s long message, since it names the field that was wrong', () => {
    const errors = [{ errorId: 1, message: 'short', longMessage: 'The long message.', parameters: [] }];
    assert.equal(client.describe_ebay_failure(400, errors, null), 'eBay said: The long message.');
  });

  it('shows at most three errors', () => {
    const errors = [1, 2, 3, 4].map((n) => ({ errorId: n, message: `m${n}`, longMessage: null, parameters: [] }));
    assert.equal(client.describe_ebay_failure(400, errors, null), 'eBay said: m1 m2 m3');
  });

  it('falls back to text, then to the status', () => {
    assert.equal(client.describe_ebay_failure(400, [], 'plain text'), 'eBay said: plain text');
    assert.equal(client.describe_ebay_failure(503, [], null), 'eBay answered with an error (HTTP 503).');
    assert.equal(client.describe_ebay_failure(0, [], null), "eBay didn't answer.");
  });
});

describe('EbayApiError', () => {
  const err = new client.EbayApiError('boom', 400, [
    { errorId: 25803, message: 'x', longMessage: null, parameters: [{ name: 'offerId', value: '99' }, { name: 'other', value: 'o' }] },
  ], 'invalid_grant');

  it('is an Error carrying the status and the oauth code', () => {
    assert.ok(err instanceof Error);
    assert.equal(err.name, 'EbayApiError');
    assert.equal(err.status, 400);
    assert.equal(err.oauthError, 'invalid_grant');
  });

  it('can say whether eBay listed an error id, and read a named parameter', () => {
    assert.equal(err.has_error_id(25803), true);
    assert.equal(err.has_error_id(1), false);
    assert.equal(err.parameter('offerId'), '99');
    assert.equal(err.parameter('missing'), null);
  });
});

describe('build_consent_url (where the seller signs in to eBay)', () => {
  const url = new URL(oauth.build_consent_url({ env: 'sandbox', clientId: 'my-app', ruName: 'My_RuName', state: 'random-state' }));

  it('goes to the sandbox sign-in for the sandbox, and the real one for production', () => {
    assert.equal(url.origin, 'https://auth.sandbox.ebay.com');
    assert.equal(url.pathname, '/oauth2/authorize');
    const production = new URL(oauth.build_consent_url({ env: 'production', clientId: 'a', ruName: 'b', state: 'c' }));
    assert.equal(production.origin, 'https://auth.ebay.com');
  });

  it('carries the app id, the RuName as redirect_uri, and the state we will check on return', () => {
    assert.equal(url.searchParams.get('client_id'), 'my-app');
    assert.equal(url.searchParams.get('response_type'), 'code');
    assert.equal(url.searchParams.get('redirect_uri'), 'My_RuName');
    assert.equal(url.searchParams.get('state'), 'random-state');
  });

  it('asks for exactly the permissions we use', () => {
    assert.equal(url.searchParams.get('scope'), EBAY_SCOPES.join(' '));
    assert.equal(EBAY_SCOPES.length, 3);
  });
});
