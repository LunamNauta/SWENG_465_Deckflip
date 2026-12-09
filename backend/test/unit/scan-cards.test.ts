// integrations/cardsight/identify.ts, cardsight_scan_cards: how a photo of one or several cards becomes CardSight requests.
// Isolation, the grid maker and CardSight itself are replaced, so this is about the decisions: grid or one by one,
// when to fall back, which thumbnail goes with which card, and which errors reach the caller.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { mock_src, mocked_config, quiet_app } from '../helpers/mocks.ts';

const logs = await quiet_app();

class CardsightError extends Error {
  status: number | null;
  constructor(status: number | null, message = 'boom') {
    super(message);
    this.name = 'CardsightError';
    this.status = status;
  }
}

const tile = (n: number): Buffer => Buffer.from(`tile-${n}`);
const grid_for = (tiles: Buffer[]): Buffer => Buffer.from(`grid:${tiles.map((t) => t.toString()).join('+')}`);
const photo = Buffer.from('the-photo');

let isolated: Buffer[] = [];
let isolate_error: Error | null = null;
// What each request gets back. A function sees the image sent
let reply: (image: Buffer, path: string) => unknown | Promise<unknown> = () => ({ detections: [] });
const sent: Array<{ path: string; image: string }> = [];
let thumbnail_error = false;

mock_src('integrations/cardsight/isolate-card.ts', {
  ISOLATE_CARD_DEFAULT: true,
  isolate_card_image: async () => null,
  isolate_all_cards: async () => {
    if (isolate_error) throw isolate_error;
    return isolated;
  },
});
mock_src('integrations/cardsight/card-grid.ts', {
  build_grid: async (tiles: Buffer[]) => ({ image: grid_for(tiles), columns: 1, rows: 1, width: 1, height: 1 }),
  thumbnail_of: async (t: Buffer) => {
    if (thumbnail_error) throw new Error('sharp failed');
    return `thumb:${t.toString()}`;
  },
});
mock_src('integrations/cardsight/client.ts', {
  CardsightError,
  cardsight_get: async () => ({}),
  cardsight_post_image: async (path: string, image: Buffer) => {
    sent.push({ path, image: image.toString() });
    const out = await reply(image, path);
    if (out instanceof Error) throw out;
    return out;
  },
});

const { cardsight_scan_cards } = await import('../../src/integrations/cardsight/identify.ts');

// A CardSight detection
const hit = (name: string, extra: Record<string, unknown> = {}) => ({ confidence: 'High', card: { id: `id-${name}`, name }, ...extra });

beforeEach(() => {
  isolated = [];
  isolate_error = null;
  reply = () => ({ detections: [] });
  sent.length = 0;
  thumbnail_error = false;
  logs.length = 0;
  mocked_config().cardsightMultiMode = 'grid';
  mocked_config().cardsightGridMax = 9;
});

describe('a photo with no card outline, or one', () => {
  it('sends the original photo when nothing was isolated, and returns whatever CardSight finds', async () => {
    reply = () => ({ detections: [hit('A'), hit('B')] });
    const result = await cardsight_scan_cards(photo);
    assert.deepEqual(sent, [{ path: '/identify/card', image: 'the-photo' }]);
    assert.equal(result.mode, 'single');
    assert.equal(result.requestsUsed, 1);
    assert.equal(result.photoCards, 0);
    assert.deepEqual(result.detections.map((d) => d.card.name), ['A', 'B']);
    assert.ok(result.detections.every((d) => d.thumbnail === undefined), 'no crop, no thumbnail');
  });

  it('sends the one crop, and gives its thumbnail to the first detection only', async () => {
    isolated = [tile(1)];
    reply = () => ({ detections: [hit('A'), hit('B')] });
    const result = await cardsight_scan_cards(photo);
    assert.deepEqual(sent, [{ path: '/identify/card', image: 'tile-1' }]);
    assert.equal(result.mode, 'single');
    assert.equal(result.detections[0]?.thumbnail, 'thumb:tile-1');
    assert.equal(result.detections[1]?.thumbnail, undefined);
  });

  it('uses the segment route', async () => {
    reply = () => ({ detections: [] });
    await cardsight_scan_cards(photo, 'pokemon');
    assert.equal(sent[0]?.path, '/identify/card/pokemon');
    await cardsight_scan_cards(photo, 'a b/c');
    assert.equal(sent[1]?.path, '/identify/card/a%20b%2Fc');
  });

  it('reports a photo CardSight found nothing in', async () => {
    const result = await cardsight_scan_cards(photo);
    assert.equal(result.success, true);
    assert.deepEqual([result.detectedCount, result.identifiedCount], [0, 0]);
  });

  it('does not isolate when told not to, and sends the photo as it is', async () => {
    isolated = [tile(1), tile(2)];
    const result = await cardsight_scan_cards(photo, undefined, false);
    assert.deepEqual(sent.map((s) => s.image), ['the-photo']);
    assert.equal(result.mode, 'single');
  });

  it('falls back to the original photo when isolation throws, and logs it', async () => {
    isolate_error = new Error('opencv exploded');
    reply = () => ({ detections: [hit('A')] });
    const result = await cardsight_scan_cards(photo);
    assert.deepEqual(sent.map((s) => s.image), ['the-photo']);
    assert.equal(result.detections.length, 1);
    assert.ok(logs.some((l) => l.level === 'warn' && /isolation failed/i.test(l.message)));
  });
});

describe('several cards, grid mode', () => {
  it('sends one request with the grid, and pairs thumbnails when the counts match', async () => {
    isolated = [tile(1), tile(2), tile(3)];
    reply = () => ({ detections: [hit('A'), hit('B'), hit('C')] });
    const result = await cardsight_scan_cards(photo);
    assert.deepEqual(sent, [{ path: '/identify/card', image: 'grid:tile-1+tile-2+tile-3' }]);
    assert.equal(result.mode, 'grid');
    assert.equal(result.requestsUsed, 1);
    assert.equal(result.photoCards, 3);
    assert.deepEqual(result.detections.map((d) => [d.card.name, d.thumbnail]), [
      ['A', 'thumb:tile-1'], ['B', 'thumb:tile-2'], ['C', 'thumb:tile-3'],
    ]);
    assert.deepEqual([result.detectedCount, result.identifiedCount, result.failedCount, result.fellBack], [3, 3, 0, false]);
  });

  it('shows no thumbnails when CardSight found a different number of cards than were laid out', async () => {
    isolated = [tile(1), tile(2), tile(3)];
    reply = () => ({ detections: [hit('A'), hit('B')] });
    const result = await cardsight_scan_cards(photo);
    assert.equal(result.detections.length, 2);
    assert.ok(result.detections.every((d) => d.thumbnail === undefined));
    assert.ok(logs.some((l) => l.level === 'warn' && /skipping thumbnails/.test(l.message)));
  });

  it('keeps the detections when making thumbnails fails', async () => {
    isolated = [tile(1), tile(2)];
    thumbnail_error = true;
    reply = () => ({ detections: [hit('A'), hit('B')] });
    const result = await cardsight_scan_cards(photo);
    assert.equal(result.detections.length, 2);
    assert.ok(result.detections.every((d) => d.thumbnail === undefined));
  });

  it('keeps grading and the rest of each detection', async () => {
    isolated = [tile(1), tile(2)];
    const grading = { confidence: 'High', company: { name: 'PSA' }, grade: { value: '10' }, certNumber: '123' };
    reply = () => ({ detections: [hit('A', { grading }), hit('B')] });
    const result = await cardsight_scan_cards(photo);
    assert.deepEqual(result.detections[0]?.grading, grading);
    assert.equal(result.detections[1]?.grading, undefined);
  });

  it('marks a detection with no card in it as not identified', async () => {
    isolated = [tile(1), tile(2)];
    reply = () => ({ detections: [hit('A'), { confidence: 'Low', card: {} }] });
    const result = await cardsight_scan_cards(photo);
    assert.deepEqual(result.detections.map((d) => d.identified), [true, false]);
    assert.equal(result.identifiedCount, 1);
    assert.equal(result.detectedCount, 2);
  });

  it('splits more cards than CARDSIGHT_GRID_MAX into balanced batches, one request each, in order', async () => {
    mocked_config().cardsightGridMax = 4;
    isolated = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(tile);
    let call = 0;
    reply = () => {
      const size = [4, 3, 3][call++] as number;
      return { detections: Array.from({ length: size }, (_, i) => hit(`c${call}-${i}`)) };
    };
    const result = await cardsight_scan_cards(photo);
    assert.equal(result.requestsUsed, 3);
    assert.equal(sent.length, 3);
    assert.equal(sent[0]?.image, 'grid:tile-1+tile-2+tile-3+tile-4');
    assert.equal(sent[1]?.image, 'grid:tile-5+tile-6+tile-7');
    assert.equal(sent[2]?.image, 'grid:tile-8+tile-9+tile-10');
    assert.equal(result.detections.length, 10);
    // Thumbnails line up across batches
    assert.deepEqual(result.detections.map((d) => d.thumbnail), isolated.map((t) => `thumb:${t.toString()}`));
  });

  it('sends a batch of one card as that card, not as a one-cell grid', async () => {
    mocked_config().cardsightGridMax = 2;
    isolated = [tile(1), tile(2), tile(3)]; // 2 + 1 would be unbalanced; balanced is 2 + 1 -> sizes [2,1]
    reply = () => ({ detections: [hit('x')] });
    await cardsight_scan_cards(photo);
    assert.equal(sent[1]?.image, 'tile-3');
  });

  it('lets a rate limit reach the caller, without trying cards one by one', async () => {
    isolated = [tile(1), tile(2)];
    reply = () => new CardsightError(429);
    await assert.rejects(cardsight_scan_cards(photo), (e: CardsightError) => e.status === 429);
    assert.equal(sent.length, 1);
  });

  it('lets a bad key, a CardSight outage and a network failure reach the caller too', async () => {
    isolated = [tile(1), tile(2)];
    for (const status of [401, 500, 503, null]) {
      sent.length = 0;
      reply = () => new CardsightError(status);
      await assert.rejects(cardsight_scan_cards(photo), (e: CardsightError) => e.status === status, String(status));
      assert.equal(sent.length, 1, `status ${status}`);
    }
  });
});

describe('falling back to one request per card', () => {
  for (const status of [402, 403, 413, 422]) {
    it(`does it when the grid is refused with ${status}`, async () => {
      isolated = [tile(1), tile(2), tile(3)];
      reply = (image) => (image.toString().startsWith('grid:') ? new CardsightError(status) : { detections: [hit(image.toString())] });
      const result = await cardsight_scan_cards(photo);
      assert.equal(result.mode, 'individual');
      assert.equal(result.fellBack, true);
      assert.equal(result.requestsUsed, 3);
      assert.deepEqual(sent.map((s) => s.image).sort(), ['grid:tile-1+tile-2+tile-3', 'tile-1', 'tile-2', 'tile-3']);
      assert.deepEqual(result.detections.map((d) => d.card.name), ['tile-1', 'tile-2', 'tile-3']);
      assert.deepEqual(result.detections.map((d) => d.thumbnail), ['thumb:tile-1', 'thumb:tile-2', 'thumb:tile-3']);
    });
  }

  it('is used straight away when CARDSIGHT_MULTI_MODE is individual, with no grid request', async () => {
    mocked_config().cardsightMultiMode = 'individual';
    isolated = [tile(1), tile(2)];
    reply = (image) => ({ detections: [hit(image.toString())] });
    const result = await cardsight_scan_cards(photo);
    assert.equal(result.mode, 'individual');
    assert.equal(result.fellBack, false);
    assert.deepEqual(sent.map((s) => s.image).sort(), ['tile-1', 'tile-2']);
  });

  it('keeps results in the order of the cards, whatever order the answers come back in', async () => {
    mocked_config().cardsightMultiMode = 'individual';
    isolated = [1, 2, 3, 4, 5, 6, 7].map(tile);
    // Earlier cards answer later, so the answers finish in reverse
    reply = async (image) => {
      const n = Number(image.toString().replace('tile-', ''));
      await new Promise((resolve) => setTimeout(resolve, (8 - n) * 5));
      return { detections: [hit(image.toString())] };
    };
    const result = await cardsight_scan_cards(photo);
    assert.deepEqual(result.detections.map((d) => d.card.name), isolated.map((t) => t.toString()));
  });

  it('takes the best detection of each crop, and leaves a card unidentified when CardSight sees nothing in its crop', async () => {
    mocked_config().cardsightMultiMode = 'individual';
    isolated = [tile(1), tile(2)];
    reply = (image) => (image.toString() === 'tile-1' ? { detections: [hit('first'), hit('stray')] } : { detections: [] });
    const result = await cardsight_scan_cards(photo);
    assert.equal(result.detections.length, 2);
    assert.equal(result.detections[0]?.card.name, 'first');
    assert.equal(result.detections[1]?.identified, false);
    assert.equal(result.detections[1]?.thumbnail, 'thumb:tile-2', 'the person still gets the crop to fill in by hand');
    assert.equal(result.identifiedCount, 1);
  });

  it('keeps going when some requests fail, leaving those cards unidentified and counting them', async () => {
    mocked_config().cardsightMultiMode = 'individual';
    isolated = [tile(1), tile(2), tile(3)];
    reply = (image) => (image.toString() === 'tile-2' ? new CardsightError(500) : { detections: [hit(image.toString())] });
    const result = await cardsight_scan_cards(photo);
    assert.deepEqual(result.detections.map((d) => d.identified), [true, false, true]);
    assert.equal(result.failedCount, 1);
    assert.equal(result.detections[1]?.thumbnail, 'thumb:tile-2');
  });

  it('throws when every request fails, since that is an outage or a bad key and not unlucky cards', async () => {
    mocked_config().cardsightMultiMode = 'individual';
    isolated = [tile(1), tile(2)];
    reply = () => new CardsightError(401);
    await assert.rejects(cardsight_scan_cards(photo), (e: CardsightError) => e.status === 401);
  });

  it('does not run more than 3 requests at once, and still sends every card', async () => {
    mocked_config().cardsightMultiMode = 'individual';
    isolated = Array.from({ length: 10 }, (_, i) => tile(i));
    let inFlight = 0;
    let peak = 0;
    reply = async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight--;
      return { detections: [hit('x')] };
    };
    const result = await cardsight_scan_cards(photo);
    assert.equal(peak, 3);
    assert.equal(sent.length, 10);
    assert.equal(result.detections.length, 10);
  });
});
