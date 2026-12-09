// core/logger.ts: what gets hidden from logs. Passwords, tokens and signatures must never reach a log file
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { mock_src, test_config } from '../helpers/mocks.ts';

mock_src('core/config.ts', { config: test_config() });

let logger_module: typeof import('../../src/core/logger.ts');
before(async () => {
  logger_module = await import('../../src/core/logger.ts');
});

describe('preview (a copy of a value that is safe to log)', () => {
  it('hides values under secret-looking keys, at any depth', () => {
    const safe = logger_module.preview({
      username: 'mark',
      password: 'hunter22',
      refreshToken: 'abc',
      token_hash: 'def',
      authorization: 'Bearer xyz',
      'x-api-key': 'k',
      cookie: 'c',
      signature: 's',
      nested: { clientSecret: 'shh', fine: 1 },
    }) as Record<string, unknown>;

    assert.equal(safe.username, 'mark');
    for (const key of ['password', 'refreshToken', 'token_hash', 'authorization', 'x-api-key', 'cookie', 'signature']) {
      assert.equal(safe[key], '[hidden]', key);
    }
    assert.deepEqual(safe.nested, { clientSecret: '[hidden]', fine: 1 });
    assert.ok(!JSON.stringify(safe).includes('hunter22'));
  });

  it('shows buffers as a size, not their bytes', () => {
    assert.equal(logger_module.preview(Buffer.from('image data')), '[10 bytes]');
  });

  it('cuts long strings and says how much was cut', () => {
    const text = logger_module.preview('x'.repeat(600)) as string;
    assert.ok(text.startsWith('x'.repeat(500)));
    assert.match(text, /100 more chars/);
  });

  it('cuts long arrays and deeply nested objects', () => {
    const list = logger_module.preview(Array.from({ length: 25 }, (_, i) => i)) as unknown[];
    assert.equal(list.length, 11);
    assert.equal(list[10], '… 15 more');

    const deep = { a: { b: { c: { d: { e: { f: 1 } } } } } };
    assert.match(JSON.stringify(logger_module.preview(deep)), /\{…\}/);
  });

  it('keeps the useful parts of an Error, which JSON.stringify would turn into {}', () => {
    const err = Object.assign(new Error('duplicate key'), { code: '23505', detail: 'Key (email)=(a) already exists.' });
    const safe = logger_module.preview(err) as Record<string, unknown>;
    assert.equal(safe.name, 'Error');
    assert.equal(safe.message, 'duplicate key');
    assert.equal(safe.code, '23505');
    assert.equal(safe.detail, 'Key (email)=(a) already exists.');
    assert.equal(typeof safe.stack, 'string');
  });

  it('turns dates into ISO strings and passes null, numbers and booleans through', () => {
    assert.equal(logger_module.preview(new Date('2026-01-02T03:04:05Z')), '2026-01-02T03:04:05.000Z');
    assert.equal(logger_module.preview(null), null);
    assert.equal(logger_module.preview(5), 5);
    assert.equal(logger_module.preview(false), false);
  });
});

describe('hide_url_secrets', () => {
  it('hides credentials in a query string and leaves the rest alone', () => {
    assert.equal(
      logger_module.hide_url_secrets('/api/ebay/callback?code=v^1.1abc&state=xyz&other=1'),
      '/api/ebay/callback?code=[hidden]&state=[hidden]&other=1',
    );
    assert.equal(logger_module.hide_url_secrets('https://x.test/a?api_key=abc&q=1'), 'https://x.test/a?api_key=[hidden]&q=1');
    assert.equal(logger_module.hide_url_secrets('/p?token=t&secret=s&password=p'), '/p?token=[hidden]&secret=[hidden]&password=[hidden]');
  });

  it('leaves a URL with no secrets unchanged', () => {
    assert.equal(logger_module.hide_url_secrets('/api/cards/names?game=Pokemon&q=char'), '/api/cards/names?game=Pokemon&q=char');
  });
});

describe('shape (an outline of a value, not its contents)', () => {
  it('describes objects, arrays and primitives without printing the data', () => {
    assert.equal(logger_module.shape([{ id: 4, cardName: 'Pikachu', prices: [1.5, 2] }]), '{ id: number, cardName: string, prices: number[2] }[1]');
    assert.equal(logger_module.shape(null), 'null');
    assert.equal(logger_module.shape([]), '[]');
    assert.equal(logger_module.shape({}), '{}');
    assert.equal(logger_module.shape(new Date()), 'Date');
  });

  it('never includes the values it describes', () => {
    assert.ok(!logger_module.shape({ password: 'hunter22' }).includes('hunter22'));
  });
});

describe('levels', () => {
  it('orders debug < info < warn < error', () => {
    assert.equal(logger_module.at_least('error', 'warn'), true);
    assert.equal(logger_module.at_least('warn', 'warn'), true);
    assert.equal(logger_module.at_least('info', 'warn'), false);
    assert.equal(logger_module.at_least('debug', 'debug'), true);
  });

  it('recognizes the four level names only', () => {
    for (const ok of ['debug', 'info', 'warn', 'error']) assert.equal(logger_module.is_log_level(ok), true);
    for (const bad of ['trace', 'INFO', '', 'warning']) assert.equal(logger_module.is_log_level(bad), false);
  });
});

describe('format_entry', () => {
  it('writes the level, category, request id and message, then one line per data key', () => {
    const text = logger_module.format_entry({
      time: '2026-01-02T03:04:05.000Z', level: 'warn', category: 'payments', message: 'Payment failed', requestId: 'abcd1234',
      data: { sessionId: 'cs_test_1', reason: 'declined' },
    });
    assert.match(text, /WARN/);
    assert.match(text, /payments/);
    assert.match(text, /abcd1234/);
    assert.match(text, /Payment failed/);
    assert.match(text, /sessionId:.*cs_test_1/);
    assert.match(text, /reason:.*declined/);
    assert.equal(text.split('\n').length, 3);
  });
});
