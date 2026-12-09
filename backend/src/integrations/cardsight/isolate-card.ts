/* ------------------------------------------------------------------------------------------------
 * Card isolation: find the card outline, correct rotation/perspective, and crop to just the card.
 *
 * Why a perspective warp instead of "rotate then crop": a phone photo is rarely perfectly top-down.
 * Mapping the four detected corners onto an upright rectangle fixes rotation, keystone skew and
 * background in a single step.
 *
 * Uses sharp for image decode/encode (it also applies EXIF orientation) and OpenCV.js (WASM) for the
 * geometry. Install with:  npm i sharp @techstark/opencv-js
 *
 * Two entry points:
 *   isolate_card_image  one card. If no confident, unambiguous outline is found, or the photo holds several cards,
 *                       it returns null and the original image is sent as it is.
 *   isolate_all_cards   every card in the photo, each straightened and cropped, in reading order (rows top to bottom,
 *                       left to right). The Scanner uses this to scan a handful of cards at once (see identify.ts).
 * ---------------------------------------------------------------------------------------------- */

import sharp from 'sharp';
import { config } from '../../core/config.ts';
import { pick_cards, point_in_quad, reading_order } from './scan-layout.ts';
import type { Point, Quad, QuadCandidate } from './scan-layout.ts';

// Set CARDSIGHT_ISOLATE_CARD=false in backend/.env to send images to CardSight untouched (handy for A/B comparisons).
const ISOLATE_CARD_DEFAULT = config.cardsightIsolateCard;

// OpenCV.js typings lag behind the runtime, so the cv namespace and Mats are deliberately loose here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CV = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CVMat = any;
type CVDeletable = { delete: () => void };

const WORK_MAX_PX = 2000;               // Longest side of the image we warp from
const DETECT_MAX_PX = 800;              // Longest side of the image we run detection on
const MIN_CARD_AREA_RATIO = 0.05;       // Card must cover at least 5% of the frame (a photo of one card)
const MIN_MULTI_CARD_AREA_RATIO = 0.02; // ...and at least 2% when looking for many cards in one photo
const MAX_CARD_AREA_RATIO = 0.95;       // ...and not be the whole frame (nothing to crop)
const CARD_ASPECT_MIN = 0.55;           // short side / long side. Raw cards ~0.714, graded slabs ~0.6
const CARD_ASPECT_MAX = 0.85;
const MIN_QUAD_FILL = 0.9;              // Shape must actually fill its 4-corner approximation
const MAX_OPPOSITE_SIDE_RATIO = 1.6;    // Rejects extreme perspective / non-card shapes
const BORDER_MARGIN_RATIO = 0.015;      // Quads hugging the frame edge are usually the frame itself
const MULTI_CARD_AREA_RATIO = 0.35;     // A second, separate card-like shape this big => leave image alone
const CROP_PADDING_RATIO = 0.01;        // Grow the quad slightly so edge pixels are not clipped
const MIN_OUTPUT_PX = 200;
const OUTPUT_JPEG_QUALITY = 92;

// Canny thresholds, tried from conservative to sensitive and merged. `null` means "derive from the
// image median" (clamped so very bright photos still get usable thresholds). The sensitive passes
// catch low-contrast edges such as a white card border on a white desk.
const CANNY_PASSES: Array<[number, number] | null> = [null, [30, 90], [8, 24]];

// How hard to close gaps in the edge map: [kernel size, iterations]. A strong close mends a card edge that has small
// breaks, but it also welds cards that sit close together into one blob, so a photo of several cards also gets a light
// close, where each card stays its own outline. Photos of one card use only the strong close.
type Closing = [number, number];
const STRONG_CLOSE: Closing = [5, 2];
const LIGHT_CLOSE: Closing = [3, 1];

let opencv_promise: Promise<{ cv: CV }> | null = null;

/*
 * Loads OpenCV.js once and reuses it. Initialization compiles the WASM module, which takes a moment
 * on the first request. The result is wrapped in an object so the (thenable) cv namespace is never
 * returned directly from an async function.
 */
function load_opencv(): Promise<{ cv: CV }> {
  if (!opencv_promise) {
    opencv_promise = (async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const mod: any = await import('@techstark/opencv-js');
      const cvModule = mod.default ?? mod;
      if (cvModule instanceof Promise) {
        return { cv: await cvModule };
      }
      if (!cvModule.Mat) {
        await new Promise<void>((resolve) => {
          cvModule.onRuntimeInitialized = () => resolve();
        });
      }
      return { cv: cvModule };
    })();
    // Do not cache a failed load
    opencv_promise.catch(() => {
      opencv_promise = null;
    });
  }
  return opencv_promise;
}

function quad_point(quad: Quad, index: number): Point {
  return quad[((index % 4) + 4) % 4] as Point;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function quad_area(quad: Quad): number {
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad_point(quad, i);
    const b = quad_point(quad, i + 1);
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/*
 * Orders four corners clockwise and starts at the corner that makes the first edge the "top" edge,
 * i.e. the edge closest to horizontal that points rightwards. The warped output therefore keeps the
 * orientation the card has in the photo (a sideways card stays sideways, a tilted one is levelled).
 */
function order_quad(points: Point[]): Quad {
  const cx = points.reduce((sum, p) => sum + p.x, 0) / points.length;
  const cy = points.reduce((sum, p) => sum + p.y, 0) / points.length;
  const clockwise = [...points].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
  );

  let start = 0;
  let smallestAngle = Infinity;
  for (let k = 0; k < 4; k++) {
    const a = clockwise[k] as Point;
    const b = clockwise[(k + 1) % 4] as Point;
    if (b.x <= a.x) {
      continue;
    }
    const angle = Math.abs(Math.atan2(b.y - a.y, b.x - a.x));
    if (angle < smallestAngle) {
      smallestAngle = angle;
      start = k;
    }
  }

  return [0, 1, 2, 3].map((i) => clockwise[(start + i) % 4] as Point) as Quad;
}

function expand_quad(quad: Quad, ratio: number): Quad {
  const cx = quad.reduce((sum, p) => sum + p.x, 0) / 4;
  const cy = quad.reduce((sum, p) => sum + p.y, 0) / 4;
  return quad.map((p) => ({
    x: cx + (p.x - cx) * (1 + ratio),
    y: cy + (p.y - cy) * (1 + ratio),
  })) as Quad;
}

function median_of_bytes(data: Uint8Array): number {
  const histogram = new Uint32Array(256);
  for (let i = 0; i < data.length; i++) {
    const value = data[i] as number;
    histogram[value] = (histogram[value] as number) + 1;
  }
  const half = data.length / 2;
  let seen = 0;
  for (let value = 0; value < 256; value++) {
    seen += histogram[value] as number;
    if (seen >= half) {
      return value;
    }
  }
  return 128;
}

/*
 * Walks every contour in a binary edge map and keeps the ones that look like a trading card:
 * convex, roughly 4-sided (rounded corners are fine), a plausible aspect ratio, and not the
 * frame border itself.
 */
function find_quad_candidates(cv: CV, mask: CVMat, width: number, height: number, minAreaRatio: number): QuadCandidate[] {
  const imageArea = width * height;
  const found: QuadCandidate[] = [];
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();

  try {
    cv.findContours(mask, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      const hull = new cv.Mat();
      const approx = new cv.Mat();

      try {
        if (cv.contourArea(contour) < minAreaRatio * imageArea * 0.5) {
          continue;
        }

        cv.convexHull(contour, hull, false, true);
        const hullArea: number = cv.contourArea(hull);
        if (hullArea < minAreaRatio * imageArea || hullArea > MAX_CARD_AREA_RATIO * imageArea) {
          continue;
        }

        // Simplify the hull to 4 corners, loosening the tolerance until it fits.
        // Rounded card corners often need a looser tolerance to collapse to 4 points.
        const perimeter: number = cv.arcLength(hull, true);
        let points: Point[] | null = null;
        for (const epsilon of [0.015, 0.02, 0.03, 0.04, 0.06]) {
          cv.approxPolyDP(hull, approx, epsilon * perimeter, true);
          if (approx.rows === 4) {
            const d = approx.data32S;
            points = [0, 1, 2, 3].map((k) => ({ x: d[k * 2] as number, y: d[k * 2 + 1] as number }));
            break;
          }
        }
        if (!points) {
          const rect = cv.minAreaRect(hull);
          points = cv.RotatedRect.points(rect).map((p: Point) => ({ x: p.x, y: p.y }));
        }
        if (!points || points.length !== 4) {
          continue;
        }

        const quad = order_quad(points);
        const area = quad_area(quad);
        if (area <= 0) {
          continue;
        }

        const fill = hullArea / area;
        if (fill < MIN_QUAD_FILL || fill > 1.1) {
          continue;
        }

        const [tl, tr, br, bl] = quad;
        const top = distance(tl, tr);
        const bottom = distance(bl, br);
        const left = distance(tl, bl);
        const right = distance(tr, br);
        if (Math.min(top, bottom, left, right) <= 0) {
          continue;
        }

        const w = (top + bottom) / 2;
        const h = (left + right) / 2;
        const aspect = Math.min(w, h) / Math.max(w, h);
        if (aspect < CARD_ASPECT_MIN || aspect > CARD_ASPECT_MAX) {
          continue;
        }
        if (
          Math.max(top, bottom) / Math.min(top, bottom) > MAX_OPPOSITE_SIDE_RATIO ||
          Math.max(left, right) / Math.min(left, right) > MAX_OPPOSITE_SIDE_RATIO
        ) {
          continue;
        }

        // Three or more corners hugging the frame edge means we found the photo's own border
        const marginX = width * BORDER_MARGIN_RATIO;
        const marginY = height * BORDER_MARGIN_RATIO;
        const cornersOnBorder = quad.filter(
          (p) => p.x < marginX || p.y < marginY || p.x > width - marginX || p.y > height - marginY,
        ).length;
        if (cornersOnBorder >= 3) {
          continue;
        }

        found.push({ area, quad });
      }
      finally {
        contour.delete();
        hull.delete();
        approx.delete();
      }
    }
  }
  finally {
    contours.delete();
    hierarchy.delete();
  }

  return found;
}

/*
 * Every card-like outline in a blurred grayscale image, found at several edge sensitivities and merged. The same card
 * usually turns up more than once (once per sensitivity, and its artwork box too), so callers sort the duplicates out.
 * Coordinates are in the pixel space of the image passed in.
 */
function find_all_candidates(
  cv: CV,
  blurred: CVMat,
  width: number,
  height: number,
  minAreaRatio: number,
  closings: Closing[] = [STRONG_CLOSE],
): QuadCandidate[] {
  const median = median_of_bytes(blurred.data);
  const candidates: QuadCandidate[] = [];
  const anchor = new cv.Point(-1, -1);

  for (const pass of CANNY_PASSES) {
    const [low, high] = pass ?? [Math.min(0.66 * median, 60), Math.min(1.33 * median, 180)];
    const edges = new cv.Mat();
    try {
      cv.Canny(blurred, edges, low, high);
      for (const [size, iterations] of closings) {
        const kernel = cv.Mat.ones(size, size, cv.CV_8U);
        const closed = new cv.Mat();
        try {
          // Close small gaps so a card edge becomes one continuous outline
          cv.morphologyEx(edges, closed, cv.MORPH_CLOSE, kernel, anchor, iterations);
          candidates.push(...find_quad_candidates(cv, closed, width, height, minAreaRatio));
        }
        finally {
          kernel.delete();
          closed.delete();
        }
      }
    }
    finally {
      edges.delete();
    }
  }
  return candidates;
}

/*
 * Finds the single card outline in a blurred grayscale image, or returns null when there is no
 * confident answer (nothing card-shaped, or several separate cards in the frame).
 * Coordinates are in the pixel space of the image passed in.
 */
function detect_card_quad(cv: CV, blurred: CVMat, width: number, height: number): Quad | null {
  const candidates = find_all_candidates(cv, blurred, width, height, MIN_CARD_AREA_RATIO);
  if (candidates.length === 0) {
    return null;
  }

  // Largest card-like shape wins. This also makes a graded slab beat the card inside it, and a card
  // beat its own artwork box.
  candidates.sort((a, b) => b.area - a.area);
  const best = candidates[0] as QuadCandidate;

  // A second large shape that is NOT inside the best one means several cards in the photo
  for (const other of candidates.slice(1)) {
    if (other.area < best.area * MULTI_CARD_AREA_RATIO) {
      break;
    }
    const centre: Point = {
      x: other.quad.reduce((sum, p) => sum + p.x, 0) / 4,
      y: other.quad.reduce((sum, p) => sum + p.y, 0) / 4,
    };
    if (!point_in_quad(centre, best.quad)) {
      return null;
    }
  }

  return best.quad;
}

// A photo decoded and ready for detection
type Photo = {
  cv: CV;
  work: CVMat;        // The photo at working size, RGBA. Cards are warped out of this one
  detectWidth: number;
  detectHeight: number;
  blurred: CVMat;     // A smaller grayscale copy, for finding outlines
  scaleX: number;     // Detection coordinates times this give working coordinates
  scaleY: number;
};

/*
 * Decodes the photo, makes the working and detection copies, and runs `use` on them. OpenCV.js Mats live in WASM
 * memory, so every Mat made here is freed when `use` finishes, whether or not it threw. Warping each card out of the
 * photo happens inside `use`, before that.
 */
async function with_photo<T>(imageBuffer: Buffer, use: (photo: Photo) => Promise<T>): Promise<T> {
  // rotate() with no arguments applies the EXIF orientation, which phone photos rely on
  const { data, info } = await sharp(imageBuffer)
    .rotate()
    .resize({ width: WORK_MAX_PX, height: WORK_MAX_PX, fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { cv } = await load_opencv();

  // OpenCV.js Mats live in WASM memory and must be freed by hand
  const garbage: CVDeletable[] = [];
  const track = <T extends CVDeletable>(obj: T): T => {
    garbage.push(obj);
    return obj;
  };

  try {
    const work = track(new cv.Mat(info.height, info.width, cv.CV_8UC4));
    work.data.set(data);

    // Detect on a smaller copy for speed, then warp from the larger one for quality
    const scale = Math.min(1, DETECT_MAX_PX / Math.max(info.width, info.height));
    let small = work;
    if (scale < 1) {
      small = track(new cv.Mat());
      cv.resize(
        work,
        small,
        new cv.Size(Math.round(info.width * scale), Math.round(info.height * scale)),
        0,
        0,
        cv.INTER_AREA,
      );
    }

    const gray = track(new cv.Mat());
    cv.cvtColor(small, gray, cv.COLOR_RGBA2GRAY);
    const blurred = track(new cv.Mat());
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0, 0, cv.BORDER_DEFAULT);

    return await use({
      cv,
      work,
      detectWidth: small.cols,
      detectHeight: small.rows,
      blurred,
      scaleX: info.width / small.cols,
      scaleY: info.height / small.rows,
    });
  }
  finally {
    for (const obj of garbage.reverse()) {
      try {
        obj.delete();
      }
      catch {
        // Already freed
      }
    }
  }
}

// An outline found on the detection copy, moved to the working copy's pixels, with a hair of padding so the card edge is not clipped
function to_work_quad(detected: Quad, photo: Photo): Quad {
  return expand_quad(
    detected.map((p) => ({ x: p.x * photo.scaleX, y: p.y * photo.scaleY })) as Quad,
    CROP_PADDING_RATIO,
  );
}

/*
 * Cuts one card out of the working copy with a perspective transform, so it comes out upright and flat.
 * Returns null when the result would be too small to read.
 */
async function warp_quad(cv: CV, work: CVMat, quad: Quad): Promise<Buffer | null> {
  const [tl, tr, br, bl] = quad;
  const outWidth = Math.round(Math.max(distance(tl, tr), distance(bl, br)));
  const outHeight = Math.round(Math.max(distance(tl, bl), distance(tr, br)));
  if (outWidth < MIN_OUTPUT_PX || outHeight < MIN_OUTPUT_PX) {
    return null;
  }

  const garbage: CVDeletable[] = [];
  const track = <T extends CVDeletable>(obj: T): T => {
    garbage.push(obj);
    return obj;
  };

  try {
    const sourceCorners = track(
      cv.matFromArray(4, 1, cv.CV_32FC2, [tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y]),
    );
    const targetCorners = track(
      cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, outWidth - 1, 0, outWidth - 1, outHeight - 1, 0, outHeight - 1]),
    );
    const transform = track(cv.getPerspectiveTransform(sourceCorners, targetCorners));
    const warped = track(new cv.Mat());
    cv.warpPerspective(
      work,
      warped,
      transform,
      new cv.Size(outWidth, outHeight),
      cv.INTER_CUBIC,
      cv.BORDER_REPLICATE,
      new cv.Scalar(),
    );

    // Buffer.from copies the pixels out of WASM memory before the Mats are freed below
    return await sharp(Buffer.from(warped.data), {
      raw: { width: outWidth, height: outHeight, channels: 4 },
    })
      .removeAlpha()
      .jpeg({ quality: OUTPUT_JPEG_QUALITY, chromaSubsampling: '4:4:4' })
      .toBuffer();
  }
  finally {
    for (const obj of garbage.reverse()) {
      try {
        obj.delete();
      }
      catch {
        // Already freed
      }
    }
  }
}

/*
 * Detects the card in a photo, straightens it with a perspective transform, and returns a JPEG
 * containing only the card.
 *
 * Note: OpenCV.js runs synchronously, so expect a short blocking burst per image.
 *
 * @param {Buffer} imageBuffer The binary buffer of the photo
 * @returns {Promise<Buffer | null>} Cropped JPEG, or null when no confident card outline was found
 */
async function isolate_card_image(imageBuffer: Buffer): Promise<Buffer | null> {
  return await with_photo(imageBuffer, async (photo) => {
    const detected = detect_card_quad(photo.cv, photo.blurred, photo.detectWidth, photo.detectHeight);
    if (!detected) {
      return null;
    }
    return await warp_quad(photo.cv, photo.work, to_work_quad(detected, photo));
  });
}

/*
 * Finds every card in a photo and cuts each one out, straightened, in reading order (the top row left to right,
 * then the next row). An empty list means no card-shaped outline was found.
 * See pick_cards in scan-layout.ts for how duplicates, slabs and touching cards are sorted out.
 *
 * @param {Buffer} imageBuffer The binary buffer of the photo
 * @returns {Promise<Buffer[]>} One JPEG per card
 */
async function isolate_all_cards(imageBuffer: Buffer): Promise<Buffer[]> {
  return await with_photo(imageBuffer, async (photo) => {
    const found = pick_cards(
      find_all_candidates(
        photo.cv,
        photo.blurred,
        photo.detectWidth,
        photo.detectHeight,
        MIN_MULTI_CARD_AREA_RATIO,
        [STRONG_CLOSE, LIGHT_CLOSE],
      ),
    );
    const crops: Buffer[] = [];
    for (const card of reading_order(found)) {
      const crop = await warp_quad(photo.cv, photo.work, to_work_quad(card.quad, photo));
      if (crop) {
        crops.push(crop);
      }
    }
    return crops;
  });
}

export {
  ISOLATE_CARD_DEFAULT,
  isolate_all_cards,
  isolate_card_image
}
