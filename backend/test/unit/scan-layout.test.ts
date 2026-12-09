// integrations/cardsight/scan-layout.ts: choosing which outlines are cards, putting them in reading order, and the grid shape
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_CARDS_PER_PHOTO, batch_sizes, centre_of, grid_layout, pick_cards, point_in_quad, reading_order,
} from '../../src/integrations/cardsight/scan-layout.ts';
import type { Quad, QuadCandidate } from '../../src/integrations/cardsight/scan-layout.ts';

// An upright rectangle as an outline, corners clockwise from the top left
function rect(x: number, y: number, w: number, h: number): QuadCandidate {
  return { area: w * h, quad: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] };
}

// A card (63 x 88) at a spot
const card = (x: number, y: number, scale = 1): QuadCandidate => rect(x, y, 630 * scale, 880 * scale);

describe('point_in_quad and centre_of', () => {
  const square: Quad = rect(0, 0, 10, 10).quad;

  it('says which points are inside, and treats either winding the same', () => {
    assert.equal(point_in_quad({ x: 5, y: 5 }, square), true);
    assert.equal(point_in_quad({ x: 11, y: 5 }, square), false);
    assert.equal(point_in_quad({ x: -1, y: -1 }, square), false);
    const anticlockwise = [...square].reverse() as Quad;
    assert.equal(point_in_quad({ x: 5, y: 5 }, anticlockwise), true);
    assert.equal(point_in_quad({ x: 20, y: 5 }, anticlockwise), false);
  });

  it('works on a tilted quad', () => {
    const diamond: Quad = [{ x: 5, y: 0 }, { x: 10, y: 5 }, { x: 5, y: 10 }, { x: 0, y: 5 }];
    assert.equal(point_in_quad({ x: 5, y: 5 }, diamond), true);
    assert.equal(point_in_quad({ x: 1, y: 1 }, diamond), false);
  });

  it('finds the middle', () => {
    assert.deepEqual(centre_of(square), { x: 5, y: 5 });
  });
});

describe('pick_cards', () => {
  it('returns nothing for nothing', () => {
    assert.deepEqual(pick_cards([]), []);
  });

  it('keeps separate cards, biggest first', () => {
    const small = card(2000, 0, 0.9);
    const big = card(0, 0);
    const picked = pick_cards([small, big]);
    assert.deepEqual(picked, [big, small]);
  });

  it('counts the same card found twice as one card', () => {
    const a = card(0, 0);
    const again = card(10, 10, 0.98);
    assert.equal(pick_cards([a, again]).length, 1);
    assert.equal(pick_cards([a, again])[0], a);
  });

  it('counts a card and its artwork box as one card', () => {
    const outer = card(0, 0);
    const art = rect(80, 100, 470, 400); // Inside the card, a decent size
    assert.equal(pick_cards([outer, art]).length, 1);
  });

  it('counts a slab and the card inside it as one, keeping the slab (the biggest)', () => {
    const slab = rect(0, 0, 800, 1300);
    const inner = card(80, 200, 0.9);
    const art = rect(150, 260, 400, 380);
    const picked = pick_cards([inner, art, slab]);
    assert.equal(picked.length, 1);
    assert.equal(picked[0], slab);
  });

  it('drops one outline that wraps two touching cards, and keeps both cards', () => {
    const left = card(0, 0);
    const right = card(640, 0);
    const wrapper = rect(0, 0, 1270, 880);
    const picked = pick_cards([wrapper, left, right]);
    assert.equal(picked.length, 2);
    assert.ok(picked.includes(left) && picked.includes(right));
    assert.ok(!picked.includes(wrapper));
  });

  it('drops several wrappers around the same two cards (one tidy, one a loose wedge), keeping both cards', () => {
    const left = card(0, 0);
    const right = card(700, 0);
    const tidy = rect(0, 0, 1330, 880);
    const wedge: QuadCandidate = { area: 1350000, quad: [{ x: 0, y: 10 }, { x: 1330, y: 0 }, { x: 1500, y: 900 }, { x: 20, y: 890 }] };
    const picked = pick_cards([wedge, tidy, left, right]);
    assert.equal(picked.length, 2);
    assert.ok(picked.includes(left) && picked.includes(right));
  });

  it('drops the wrapper around a whole binder page of cards', () => {
    const cards = [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => card(col * 660, row * 900)));
    const page = rect(0, 0, 1950, 2700);
    const picked = pick_cards([page, ...cards]);
    assert.equal(picked.length, 9);
    assert.ok(!picked.includes(page));
  });

  it('drops the wrapper around a 2 by 2 page too (each card is a bit under a quarter of it)', () => {
    const cards = [0, 1].flatMap((row) => [0, 1].map((col) => card(col * 660, row * 900)));
    const page = rect(0, 0, 1320, 1800);
    const picked = pick_cards([page, ...cards]);
    assert.equal(picked.length, 4);
    assert.ok(!picked.includes(page));
  });

  it('ignores a badly sheared shape, which a card never makes, so it cannot swallow the real cards', () => {
    const cards = [0, 1, 2].map((i) => card(i * 700, 0));
    const sheared: QuadCandidate = { area: 5000000, quad: [{ x: 300, y: 0 }, { x: 3000, y: 0 }, { x: 2700, y: 1500 }, { x: 0, y: 1500 }] };
    const picked = pick_cards([sheared, ...cards]);
    assert.equal(picked.length, 3);
    assert.ok(!picked.includes(sheared));
  });

  it('keeps the squarer of two outlines of one card when they are about the same size', () => {
    const tidy = card(0, 0);
    const loose: QuadCandidate = { area: tidy.area * 1.1, quad: [{ x: 0, y: 0 }, { x: 630, y: 0 }, { x: 800, y: 880 }, { x: 0, y: 880 }] };
    assert.deepEqual(pick_cards([loose, tidy]), [tidy]);
  });

  it('still prefers a much bigger outline (a slab) to the squarer card inside it', () => {
    const inner = card(100, 100);
    const slab: QuadCandidate = { area: inner.area * 1.8, quad: [{ x: 0, y: 0 }, { x: 800, y: 20 }, { x: 790, y: 1300 }, { x: 10, y: 1290 }] };
    assert.deepEqual(pick_cards([inner, slab]), [slab]);
  });

  it('does not take a card and a wide strip inside it (a text box) for two cards joined together', () => {
    const whole = card(0, 0);
    const art = rect(60, 60, 510, 400);   // Card-shaped (aspect 0.78)
    const strip = rect(60, 470, 510, 200); // Much wider than tall, so not card-shaped: ignored when judging "two cards"
    assert.deepEqual(pick_cards([whole, art, strip]), [whole]);
  });

  it('ignores small shapes (a sticker, a coin) next to real cards', () => {
    const a = card(0, 0);
    const b = card(700, 0);
    const sticker = rect(1500, 0, 150, 200);
    const picked = pick_cards([a, b, sticker]);
    assert.equal(picked.length, 2);
  });

  it('keeps a small card when it is at least 30% of the biggest, and drops it below that', () => {
    const big = card(0, 0);
    assert.equal(pick_cards([big, rect(1000, 0, 630 * 0.6, 880 * 0.6)]).length, 2); // 36%
    assert.equal(pick_cards([big, rect(1000, 0, 630 * 0.5, 880 * 0.5)]).length, 1);  // 25%
  });

  it('does not mutate what it was given', () => {
    const input = [card(2000, 0, 0.9), card(0, 0)];
    const before = [...input];
    pick_cards(input);
    assert.deepEqual(input, before);
  });

  it(`stops at ${MAX_CARDS_PER_PHOTO} cards`, () => {
    const many = Array.from({ length: 30 }, (_, i) => card((i % 6) * 700, Math.floor(i / 6) * 900));
    assert.equal(pick_cards(many).length, MAX_CARDS_PER_PHOTO);
  });
});

describe('reading_order', () => {
  it('goes along the top row, then the next', () => {
    const items = [card(700, 1000), card(0, 0), card(0, 1000), card(700, 0)];
    const ordered = reading_order(items).map((i) => [i.quad[0].x, i.quad[0].y]);
    assert.deepEqual(ordered, [[0, 0], [700, 0], [0, 1000], [700, 1000]]);
  });

  it('keeps a slightly tilted row together (centres a little off from each other)', () => {
    const left = card(0, 120);     // Lower on the left...
    const middle = card(700, 60);
    const right = card(1400, 0);   // ...higher on the right, but all one row
    const below = card(0, 1100);
    assert.deepEqual(reading_order([below, right, left, middle]), [left, middle, right, below]);
  });

  it('copes with zero and one item, and returns a new array', () => {
    assert.deepEqual(reading_order([]), []);
    const one = [card(0, 0)];
    const out = reading_order(one);
    assert.deepEqual(out, one);
    assert.notEqual(out, one);
  });

  it('keeps the extra fields of what it sorts', () => {
    const items = [{ ...card(700, 0), name: 'B' }, { ...card(0, 0), name: 'A' }];
    assert.deepEqual(reading_order(items).map((i) => i.name), ['A', 'B']);
  });
});

describe('grid_layout', () => {
  it('is close to square and at most 3 wide', () => {
    const shapes = [1, 2, 3, 4, 5, 6, 7, 9, 10, 18].map((n) => grid_layout(n));
    assert.deepEqual(shapes, [
      { columns: 1, rows: 1 }, { columns: 2, rows: 1 }, { columns: 2, rows: 2 }, { columns: 2, rows: 2 },
      { columns: 3, rows: 2 }, { columns: 3, rows: 2 }, { columns: 3, rows: 3 }, { columns: 3, rows: 3 },
      { columns: 3, rows: 4 }, { columns: 3, rows: 6 },
    ]);
  });

  it('always has room for every card', () => {
    for (let n = 1; n <= 30; n++) {
      const { columns, rows } = grid_layout(n);
      assert.ok(columns * rows >= n, String(n));
      assert.ok(columns <= 3, String(n));
    }
  });

  it('has no cells for no cards, and honours another column limit', () => {
    assert.deepEqual(grid_layout(0), { columns: 0, rows: 0 });
    assert.deepEqual(grid_layout(8, 2), { columns: 2, rows: 4 });
  });
});

describe('batch_sizes', () => {
  it('uses one batch when everything fits', () => {
    assert.deepEqual(batch_sizes(5, 9), [5]);
    assert.deepEqual(batch_sizes(9, 9), [9]);
  });

  it('balances instead of leaving a lone card at the end', () => {
    assert.deepEqual(batch_sizes(10, 9), [5, 5]);
    assert.deepEqual(batch_sizes(19, 9), [7, 6, 6]);
  });

  it('adds up, never exceeds the limit, and uses the fewest batches', () => {
    for (let max = 1; max <= 9; max++) {
      for (let n = 1; n <= 40; n++) {
        const sizes = batch_sizes(n, max);
        assert.equal(sizes.reduce((a, b) => a + b, 0), n);
        assert.ok(sizes.every((s) => s >= 1 && s <= max));
        assert.equal(sizes.length, Math.ceil(n / max));
        assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
      }
    }
  });

  it('handles no cards and a silly limit', () => {
    assert.deepEqual(batch_sizes(0, 9), []);
    assert.deepEqual(batch_sizes(3, 0), [1, 1, 1]);
  });
});
