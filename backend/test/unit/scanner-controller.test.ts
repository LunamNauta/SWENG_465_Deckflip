// api/scanner/scanner.controller.ts: what the Scanner screen gets back for a photo
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { answered, fake_req, fake_res } from '../helpers/http.ts';
import { mock_src, quiet_app } from '../helpers/mocks.ts';

const logs = await quiet_app();

class CardsightError extends Error {
  status: number | null;
  constructor(status: number | null) {
    super('boom');
    this.status = status;
  }
}

let single: (...args: unknown[]) => unknown = async () => ({});
let scan: (...args: unknown[]) => unknown = async () => ({});
const scan_calls: unknown[][] = [];

mock_src('integrations/cardsight/client.ts', { CardsightError });
mock_src('integrations/cardsight/identify.ts', {
  cardsight_identify_card: (...args: unknown[]) => single(...args),
  cardsight_scan_cards: (...args: unknown[]) => { scan_calls.push(args); return scan(...args); },
});
const { post_identify_card, post_identify_cards } = await import('../../src/api/scanner/scanner.controller.ts');

beforeEach(() => {
  scan_calls.length = 0;
  logs.length = 0;
  single = async () => ({ success: true });
  scan = async () => ({ success: true, detections: [] });
});

const jpeg = Buffer.from('jpeg-bytes');

describe('POST /api/external/cardsight-identify-cards', () => {
  it('answers 200 with the scan, passing on the photo and the segment', async () => {
    scan = async () => ({ success: true, mode: 'grid', detections: [{ identified: true }] });
    const res = fake_res();
    await post_identify_cards(fake_req({ body: jpeg, query: { segment: 'pokemon' } }) as never, res as never);
    assert.deepEqual(answered(res), { status: 200, body: { success: true, mode: 'grid', detections: [{ identified: true }] } });
    assert.deepEqual(scan_calls, [[jpeg, 'pokemon']]);
  });

  it('works without a segment, and ignores a segment that is not a plain string', async () => {
    await post_identify_cards(fake_req({ body: jpeg }) as never, fake_res() as never);
    await post_identify_cards(fake_req({ body: jpeg, query: { segment: ['a', 'b'] } }) as never, fake_res() as never);
    assert.deepEqual(scan_calls.map((c) => c[1]), [undefined, undefined]);
  });

  it('answers 400 for a missing, empty or non-binary body, without calling CardSight', async () => {
    for (const body of [undefined, Buffer.alloc(0), {}, 'text', null]) {
      const res = fake_res();
      await post_identify_cards({ body, query: {} } as never, res as never);
      assert.equal(res.statusCode, 400, JSON.stringify(body));
    }
    assert.equal(scan_calls.length, 0);
  });

  it('passes a CardSight rate limit on as 429 so the Scanner can ask the person to wait', async () => {
    scan = async () => { throw new CardsightError(429); };
    const res = fake_res();
    await post_identify_cards(fake_req({ body: jpeg }) as never, res as never);
    assert.equal(res.statusCode, 429);
    assert.match((res.body as { error: string }).error, /try again/i);
  });

  it('answers 502 for any other CardSight failure, and logs it', async () => {
    for (const status of [401, 500, null]) {
      logs.length = 0;
      scan = async () => { throw new CardsightError(status); };
      const res = fake_res();
      await post_identify_cards(fake_req({ body: jpeg }) as never, res as never);
      assert.equal(res.statusCode, 502, String(status));
      assert.ok(logs.some((l) => l.level === 'error'));
    }
  });

  it('answers 502 for an unexpected error, without leaking its message', async () => {
    scan = async () => { throw new Error('secret internal detail'); };
    const res = fake_res();
    await post_identify_cards(fake_req({ body: jpeg }) as never, res as never);
    assert.equal(res.statusCode, 502);
    assert.ok(!JSON.stringify(res.body).includes('secret'));
  });
});

describe('POST /api/external/cardsight-identify-card (the original, still there)', () => {
  it('still answers 200 with the first-card result, and 400 for no body', async () => {
    single = async () => ({ success: true, detections: [] });
    const ok = fake_res();
    await post_identify_card(fake_req({ body: jpeg }) as never, ok as never);
    assert.equal(ok.statusCode, 200);
    const bad = fake_res();
    await post_identify_card({ body: Buffer.alloc(0), query: {} } as never, bad as never);
    assert.equal(bad.statusCode, 400);
  });

  it('still answers 500 when identifying fails', async () => {
    single = async () => { throw new Error('x'); };
    const res = fake_res();
    await post_identify_card(fake_req({ body: jpeg }) as never, res as never);
    assert.equal(res.statusCode, 500);
  });
});
