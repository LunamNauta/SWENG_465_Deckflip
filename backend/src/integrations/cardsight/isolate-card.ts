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
 * If no confident, unambiguous card outline is found, nothing is changed and the original image is
 * sent to CardSight. Photos containing several cards are also left untouched, because CardSight
 * identifies multiple cards per image on its own and cropping would throw the others away.
 * ---------------------------------------------------------------------------------------------- */

import sharp from 'sharp';
import { config } from '../../core/config.ts';

// Set CARDSIGHT_ISOLATE_CARD=false in backend/.env to send images to CardSight untouched (handy for A/B comparisons).
const ISOLATE_CARD_DEFAULT = config.cardsightIsolateCard;

// OpenCV.js typings lag behind the runtime, so the cv namespace and Mats are deliberately loose here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CV = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CVMat = any;
type CVDeletable = { delete: () => void };

type Point = { x: number; y: number };
// Always ordered: top-left, top-right, bottom-right, bottom-left
type Quad = [Point, Point, Point, Point];
type QuadCandidate = { area: number; quad: Quad };

const WORK_MAX_PX = 2000;               // Longest side of the image we warp from
const DETECT_MAX_PX = 800;              // Longest side of the image we run detection on
const MIN_CARD_AREA_RATIO = 0.05;       // Card must cover at least 5% of the frame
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

function point_in_quad(point: Point, quad: Quad): boolean {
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
function find_quad_candidates(cv: CV, mask: CVMat, width: number, height: number): QuadCandidate[] {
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
        if (cv.contourArea(contour) < MIN_CARD_AREA_RATIO * imageArea * 0.5) {
          continue;
        }

        cv.convexHull(contour, hull, false, true);
        const hullArea: number = cv.contourArea(hull);
        if (hullArea < MIN_CARD_AREA_RATIO * imageArea || hullArea > MAX_CARD_AREA_RATIO * imageArea) {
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
 * Finds the single card outline in a blurred grayscale image, or returns null when there is no
 * confident answer (nothing card-shaped, or several separate cards in the frame).
 * Coordinates are in the pixel space of the image passed in.
 */
function detect_card_quad(cv: CV, blurred: CVMat, width: number, height: number): Quad | null {
  const median = median_of_bytes(blurred.data);
  const candidates: QuadCandidate[] = [];
  const kernel = cv.Mat.ones(5, 5, cv.CV_8U);
  const anchor = new cv.Point(-1, -1);

  try {
    for (const pass of CANNY_PASSES) {
      const [low, high] = pass ?? [Math.min(0.66 * median, 60), Math.min(1.33 * median, 180)];
      const edges = new cv.Mat();
      const closed = new cv.Mat();
      try {
        cv.Canny(blurred, edges, low, high);
        // Close small gaps so a card edge becomes one continuous outline
        cv.morphologyEx(edges, closed, cv.MORPH_CLOSE, kernel, anchor, 2);
        candidates.push(...find_quad_candidates(cv, closed, width, height));
      }
      finally {
        edges.delete();
        closed.delete();
      }
    }
  }
  finally {
    kernel.delete();
  }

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

    const detected = detect_card_quad(cv, blurred, small.cols, small.rows);
    if (!detected) {
      return null;
    }

    // Back to full working resolution, with a hair of padding so the card edge is not clipped
    const scaleX = info.width / small.cols;
    const scaleY = info.height / small.rows;
    const quad = expand_quad(
      detected.map((p) => ({ x: p.x * scaleX, y: p.y * scaleY })) as Quad,
      CROP_PADDING_RATIO,
    );

    const [tl, tr, br, bl] = quad;
    const outWidth = Math.round(Math.max(distance(tl, tr), distance(bl, br)));
    const outHeight = Math.round(Math.max(distance(tl, bl), distance(tr, br)));
    if (outWidth < MIN_OUTPUT_PX || outHeight < MIN_OUTPUT_PX) {
      return null;
    }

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

export {
  ISOLATE_CARD_DEFAULT,
  isolate_card_image
}
