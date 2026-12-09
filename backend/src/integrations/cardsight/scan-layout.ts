// Pure geometry for scanning several cards in one photo. No OpenCV and no image code here, so it is easy to test.
//   - pick_cards: from every card-shaped outline found in a photo, keep one outline per real card
//   - reading_order: put them in the order a person reads the photo (rows top to bottom, left to right)
//   - grid_layout / batch_sizes: how many columns and rows a grid of N cards has, and how to split a big photo into grids
// Used by isolate-card.ts (finding the cards), card-grid.ts (laying them out) and identify.ts (sending them).

export type Point = { x: number; y: number };
// Always ordered: top-left, top-right, bottom-right, bottom-left
export type Quad = [Point, Point, Point, Point];
export type QuadCandidate = { area: number; quad: Quad };

// A shape smaller than this fraction of the biggest card in the photo is noise (a sticker, a logo), not a card
export const MIN_AREA_RATIO = 0.3;
// Most cards read from one photo. More than this is almost certainly a busy background, not a binder page
export const MAX_CARDS_PER_PHOTO = 18;
// A child counts toward "this outline is two cards joined together" when it is at least this fraction of the outline
const UNION_CHILD_MIN_RATIO = 0.08;
// ...and is shaped like a card (short side over long side). This stops a single card being mistaken for "two cards joined"
// when a busy illustration splits its artwork box into two pieces: those pieces are rarely card-shaped
const UNION_CHILD_ASPECT = [0.58, 0.8] as const;
// Two outlines on the same card within this size of each other: keep the squarer one. A loose outline (a corner dragged
// out by a shadow) is bigger than the true one, so "biggest wins" alone would pick it
const SIMILAR_SIZE_RATIO = 0.74;
const SKEW_MARGIN_DEGREES = 6;
// An outline whose corners are this far from right angles (added up over the 4 corners) is not a card in a photo. It is
// a sheared shape from a shadow or a busy background (a real card, even at a slant, stays well under this)
const MAX_SKEW_DEGREES = 60;

function quad_point(quad: Quad, index: number): Point {
  return quad[((index % 4) + 4) % 4] as Point;
}

export function centre_of(quad: Quad): Point {
  return {
    x: quad.reduce((sum, p) => sum + p.x, 0) / 4,
    y: quad.reduce((sum, p) => sum + p.y, 0) / 4,
  };
}

export function point_in_quad(point: Point, quad: Quad): boolean {
  let positive = 0;
  let negative = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad_point(quad, i);
    const b = quad_point(quad, i + 1);
    const cross = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
    if (cross > 0) positive++;
    if (cross < 0) negative++;
  }
  return positive === 0 || negative === 0;
}

// True if the two outlines are on top of each other: the centre of either one is inside the other.
// That is how the same card found by two edge passes, a slab and the card in it, and a card and its art box all look
function nested(a: QuadCandidate, b: QuadCandidate): boolean {
  return point_in_quad(centre_of(a.quad), b.quad) || point_in_quad(centre_of(b.quad), a.quad);
}

// Short side over long side, from the average length of opposite sides
function aspect_of(quad: Quad): number {
  const side = (i: number): number => {
    const a = quad_point(quad, i);
    const b = quad_point(quad, i + 1);
    return Math.hypot(b.x - a.x, b.y - a.y);
  };
  const w = (side(0) + side(2)) / 2;
  const h = (side(1) + side(3)) / 2;
  return Math.min(w, h) / Math.max(w, h);
}

// How far the corners are from right angles, in degrees, added up. 0 is a perfect rectangle
function skew_of(quad: Quad): number {
  let total = 0;
  for (let i = 0; i < 4; i++) {
    const prev = quad_point(quad, i - 1);
    const corner = quad_point(quad, i);
    const next = quad_point(quad, i + 1);
    const ax = prev.x - corner.x;
    const ay = prev.y - corner.y;
    const bx = next.x - corner.x;
    const by = next.y - corner.y;
    const cos = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
    total += Math.abs((Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI - 90);
  }
  return total;
}

/*
 * An outline that wraps two or more separate cards is not a card. It happens when cards touch (a binder page, a row of
 * cards with no gap): the edges join up and the outline around the pair looks like one big card. It would also win
 * "the biggest outline", and swallow the real cards inside it. So: an outline is dropped when two or more
 * separate outlines of a decent size sit inside it.
 * A slab is fine: the card inside it, and that card's art box, all sit on top of each other, so they count as one.
 */
function without_unions(candidates: QuadCandidate[]): QuadCandidate[] {
  // Smallest first, so an outline is judged only against smaller outlines that are not unions themselves. Without this, a
  // second, slightly smaller wrapper around the same two cards would count as their one "child" and hide that they are two
  const ascending = [...candidates].sort((a, b) => a.area - b.area);
  const kept: QuadCandidate[] = [];
  for (const outer of ascending) {
    const inside = kept
      .filter((inner) => inner.area < outer.area && inner.area >= outer.area * UNION_CHILD_MIN_RATIO
        && aspect_of(inner.quad) >= UNION_CHILD_ASPECT[0] && aspect_of(inner.quad) <= UNION_CHILD_ASPECT[1]
        && point_in_quad(centre_of(inner.quad), outer.quad))
      .sort((a, b) => b.area - a.area);
    const separate: QuadCandidate[] = [];
    for (const inner of inside) {
      if (!separate.some((seen) => nested(seen, inner))) separate.push(inner);
    }
    if (separate.length < 2) kept.push(outer);
  }
  return kept;
}

/*
 * One outline per card, biggest first. Outlines that sit on top of one already kept are the same card seen twice
 * (found by a different edge pass, or the artwork box inside the card) and are dropped, except that a squarer outline of
 * nearly the same size replaces a lopsided one.
 *
 * @param {QuadCandidate[]} candidates Every card-shaped outline found, in any order, duplicates and all
 * @returns {QuadCandidate[]} The cards, biggest first
 */
export function pick_cards(candidates: QuadCandidate[]): QuadCandidate[] {
  const sorted = without_unions(candidates.filter((c) => skew_of(c.quad) <= MAX_SKEW_DEGREES)).sort((a, b) => b.area - a.area);
  const kept: QuadCandidate[] = [];
  for (const candidate of sorted) {
    const biggest = kept[0];
    if (biggest && candidate.area < biggest.area * MIN_AREA_RATIO) break;
    const twin = kept.findIndex((other) => nested(other, candidate));
    if (twin >= 0) {
      const other = kept[twin] as QuadCandidate;
      if (candidate.area >= other.area * SIMILAR_SIZE_RATIO && skew_of(candidate.quad) + SKEW_MARGIN_DEGREES < skew_of(other.quad)) {
        kept[twin] = candidate;
      }
      continue;
    }
    kept.push(candidate);
    if (kept.length >= MAX_CARDS_PER_PHOTO) break;
  }
  return kept.sort((a, b) => b.area - a.area);
}

// How tall an outline is on the photo, from its corners
function height_of(quad: Quad): number {
  const ys = quad.map((p) => p.y);
  return Math.max(...ys) - Math.min(...ys);
}

/*
 * Puts cards in reading order: the top row first, left to right, then the next row. Cards are on the same row when their
 * centres are less than half a card height apart, which copes with a photo that is a little tilted.
 */
export function reading_order<T extends { quad: Quad }>(items: T[]): T[] {
  if (items.length < 2) return [...items];
  const heights = items.map((item) => height_of(item.quad)).sort((a, b) => a - b);
  const rowGap = (heights[Math.floor(heights.length / 2)] as number) * 0.5;

  const byTop = [...items].sort((a, b) => centre_of(a.quad).y - centre_of(b.quad).y);
  const rows: T[][] = [];
  let rowStart = -Infinity;
  for (const item of byTop) {
    const y = centre_of(item.quad).y;
    if (rows.length === 0 || y - rowStart > rowGap) {
      rows.push([item]);
      rowStart = y;
    }
    else {
      (rows[rows.length - 1] as T[]).push(item);
    }
  }
  return rows.flatMap((row) => row.sort((a, b) => centre_of(a.quad).x - centre_of(b.quad).x));
}

/*
 * The shape of a grid for n cards: close to square, never more than maxColumns wide.
 * 2 cards: 2 by 1. 4: 2 by 2. 5 or 6: 3 by 2. 9: 3 by 3.
 */
export function grid_layout(n: number, maxColumns = 3): { columns: number; rows: number } {
  if (n < 1) return { columns: 0, rows: 0 };
  const columns = Math.min(maxColumns, Math.ceil(Math.sqrt(n)));
  return { columns, rows: Math.ceil(n / columns) };
}

/*
 * Splits n cards into the fewest grids of at most `max` cards, as even as possible.
 * 10 cards at most 9: 5 and 5, not 9 and 1. Returns the size of each grid, in order.
 */
export function batch_sizes(n: number, max: number): number[] {
  if (n < 1) return [];
  const limit = Math.max(1, Math.floor(max));
  const count = Math.ceil(n / limit);
  const base = Math.floor(n / count);
  const extra = n % count;
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
}
