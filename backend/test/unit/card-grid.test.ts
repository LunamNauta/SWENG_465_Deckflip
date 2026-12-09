// integrations/cardsight/card-grid.ts: the sheet of cards sent to CardSight, and the small preview of each card.
// Uses the real sharp, on small solid-colour "cards".
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import sharp from 'sharp';
import {
  CELL_HEIGHT, CELL_WIDTH, GAP, THUMBNAIL_WIDTH, build_grid, thumbnail_of,
} from '../../src/integrations/cardsight/card-grid.ts';

type Rgb = [number, number, number];

// A solid-colour JPEG
async function tile(width: number, height: number, [r, g, b]: Rgb): Promise<Buffer> {
  return await sharp({ create: { width, height, channels: 3, background: { r, g, b } } }).jpeg({ quality: 95 }).toBuffer();
}

// The colour at a point of a JPEG
async function colour_at(image: Buffer, x: number, y: number): Promise<Rgb> {
  const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return [data[i] as number, data[i + 1] as number, data[i + 2] as number];
}

// Close enough, JPEG is lossy
function near(actual: Rgb, expected: Rgb, tolerance = 12): void {
  actual.forEach((value, i) => assert.ok(Math.abs(value - (expected[i] as number)) <= tolerance, `${actual} is not near ${expected}`));
}

const RED: Rgb = [220, 30, 30];
const GREEN: Rgb = [30, 200, 40];
const BLUE: Rgb = [30, 40, 220];
const YELLOW: Rgb = [230, 220, 30];

// The middle of cell number `index` on a sheet with `columns` columns
function cell_centre(index: number, columns: number): [number, number] {
  return [
    GAP + (index % columns) * (CELL_WIDTH + GAP) + CELL_WIDTH / 2,
    GAP + Math.floor(index / columns) * (CELL_HEIGHT + GAP) + CELL_HEIGHT / 2,
  ];
}

describe('build_grid', () => {
  it('refuses an empty list', async () => {
    await assert.rejects(build_grid([]), /at least one/);
  });

  it('makes a sheet that fits the cells, with a gap around each', async () => {
    const grid = await build_grid([await tile(500, 700, RED), await tile(500, 700, GREEN), await tile(500, 700, BLUE), await tile(500, 700, YELLOW)]);
    assert.deepEqual([grid.columns, grid.rows], [2, 2]);
    assert.equal(grid.width, 2 * CELL_WIDTH + 3 * GAP);
    assert.equal(grid.height, 2 * CELL_HEIGHT + 3 * GAP);
    const meta = await sharp(grid.image).metadata();
    assert.equal(meta.format, 'jpeg');
    assert.deepEqual([meta.width, meta.height], [grid.width, grid.height]);
  });

  it('puts the cards in order, left to right and top to bottom', async () => {
    const grid = await build_grid([await tile(500, 700, RED), await tile(500, 700, GREEN), await tile(500, 700, BLUE), await tile(500, 700, YELLOW)]);
    const wanted = [RED, GREEN, BLUE, YELLOW];
    for (const [i, colour] of wanted.entries()) {
      const [x, y] = cell_centre(i, grid.columns);
      near(await colour_at(grid.image, x, y), colour);
    }
  });

  it('puts 5 cards on 3 columns and leaves the last cell empty grey', async () => {
    const colours = [RED, GREEN, BLUE, YELLOW, RED];
    const grid = await build_grid(await Promise.all(colours.map((c) => tile(500, 700, c))));
    assert.deepEqual([grid.columns, grid.rows], [3, 2]);
    const [x, y] = cell_centre(5, 3);
    near(await colour_at(grid.image, x, y), [128, 128, 128]);
    const [x4, y4] = cell_centre(4, 3);
    near(await colour_at(grid.image, x4, y4), RED);
  });

  it('keeps a gap of plain background between cards', async () => {
    const grid = await build_grid([await tile(500, 700, RED), await tile(500, 700, GREEN)]);
    near(await colour_at(grid.image, GAP + CELL_WIDTH + GAP / 2, CELL_HEIGHT / 2), [128, 128, 128]);
    near(await colour_at(grid.image, GAP / 2, CELL_HEIGHT / 2), [128, 128, 128]);
  });

  it('turns a card that lies on its side upright, so it is not shrunk to a strip', async () => {
    // A landscape crop: left half red, right half blue. Turned 90 degrees clockwise: red on top, blue on the bottom
    const landscape = await sharp({ create: { width: 700, height: 500, channels: 3, background: { r: 30, g: 40, b: 220 } } })
      .composite([{ input: await sharp({ create: { width: 350, height: 500, channels: 3, background: { r: 220, g: 30, b: 30 } } }).jpeg().toBuffer(), left: 0, top: 0 }])
      .jpeg({ quality: 95 })
      .toBuffer();
    const grid = await build_grid([landscape]);
    const [x, y] = cell_centre(0, grid.columns);
    // Fills (nearly) the whole cell height, the proof it was turned upright
    near(await colour_at(grid.image, x, y - CELL_HEIGHT / 2 + 40), RED);
    near(await colour_at(grid.image, x, y + CELL_HEIGHT / 2 - 40), BLUE);
  });

  it('does not stretch a card of another shape: it is centred with grey either side', async () => {
    const grid = await build_grid([await tile(300, 700, RED)]); // Narrower than a card
    const [x, y] = cell_centre(0, grid.columns);
    near(await colour_at(grid.image, x, y), RED);
    near(await colour_at(grid.image, GAP + 10, y), [128, 128, 128]);
  });
});

describe('thumbnail_of', () => {
  it('is a small JPEG data address', async () => {
    const url = await thumbnail_of(await tile(1000, 1400, RED));
    assert.match(url, /^data:image\/jpeg;base64,/);
    const bytes = Buffer.from(url.split(',')[1] as string, 'base64');
    const meta = await sharp(bytes).metadata();
    assert.equal(meta.format, 'jpeg');
    assert.equal(meta.width, THUMBNAIL_WIDTH);
    assert.equal(meta.height, 252);
  });

  it('never makes a small card bigger', async () => {
    const url = await thumbnail_of(await tile(100, 140, RED));
    const meta = await sharp(Buffer.from(url.split(',')[1] as string, 'base64')).metadata();
    assert.equal(meta.width, 100);
  });

  it('turns a sideways card upright', async () => {
    const url = await thumbnail_of(await tile(1400, 1000, RED));
    const meta = await sharp(Buffer.from(url.split(',')[1] as string, 'base64')).metadata();
    assert.ok((meta.height ?? 0) > (meta.width ?? 0));
  });

  it('fails on something that is not an image', async () => {
    await assert.rejects(thumbnail_of(Buffer.from('not an image')));
  });
});
