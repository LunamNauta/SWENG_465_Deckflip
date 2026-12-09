// Lays straightened card crops out on one sheet, like a binder page, so CardSight can read many cards with one request.
// Each card gets a cell of the same size with a gap around it, on a plain mid-grey background (visible against both white and black card borders).
// Also makes the small preview picture the Scanner shows next to each detected card.
// Used by identify.ts. Needs sharp.
import sharp from 'sharp';
import { grid_layout } from './scan-layout.ts';

// A trading card is 63 x 88 mm, so 5:7 is close. Every card is fitted into a cell this size without stretching it
export const CELL_WIDTH = 480;
export const CELL_HEIGHT = 672;
export const GAP = 24; // Between cells, and around the edge
const BACKGROUND = { r: 128, g: 128, b: 128 };
const GRID_JPEG_QUALITY = 92;
const MAX_COLUMNS = 3;

export const THUMBNAIL_WIDTH = 180;
const THUMBNAIL_JPEG_QUALITY = 80;

export type Grid = {
  image: Buffer;   // JPEG of the whole sheet
  columns: number;
  rows: number;
  width: number;
  height: number;
};

/*
 * Cards are taller than wide, so a crop that came out wider than tall is a card lying on its side. Turn it upright,
 * or it would be shrunk to a thin strip in its cell.
 */
async function upright(tile: Buffer): Promise<Buffer> {
  const { width = 0, height = 0 } = await sharp(tile).metadata();
  return width > height ? await sharp(tile).rotate(90).toBuffer() : tile;
}

/*
 * Puts the cards on one sheet, in order, left to right and top to bottom, each fitted in an equal cell.
 *
 * @param {Buffer[]} tiles JPEG crops, one per card
 * @throws {Error} If there are no tiles
 */
export async function build_grid(tiles: Buffer[]): Promise<Grid> {
  if (tiles.length === 0) throw new Error('A grid needs at least one card');
  const { columns, rows } = grid_layout(tiles.length, MAX_COLUMNS);
  const width = columns * CELL_WIDTH + (columns + 1) * GAP;
  const height = rows * CELL_HEIGHT + (rows + 1) * GAP;

  const cells = await Promise.all(tiles.map(async (tile, index) => {
    const fitted = await sharp(await upright(tile))
      .resize(CELL_WIDTH, CELL_HEIGHT, { fit: 'contain', background: BACKGROUND })
      .jpeg({ quality: GRID_JPEG_QUALITY })
      .toBuffer();
    return {
      input: fitted,
      left: GAP + (index % columns) * (CELL_WIDTH + GAP),
      top: GAP + Math.floor(index / columns) * (CELL_HEIGHT + GAP),
    };
  }));

  const image = await sharp({ create: { width, height, channels: 3, background: BACKGROUND } })
    .composite(cells)
    .jpeg({ quality: GRID_JPEG_QUALITY })
    .toBuffer();
  return { image, columns, rows, width, height };
}

// A small upright picture of one card, as a data: address the browser can show without another request
export async function thumbnail_of(tile: Buffer): Promise<string> {
  const small = await sharp(await upright(tile))
    .resize({ width: THUMBNAIL_WIDTH, withoutEnlargement: true })
    .jpeg({ quality: THUMBNAIL_JPEG_QUALITY })
    .toBuffer();
  return `data:image/jpeg;base64,${small.toString('base64')}`;
}
