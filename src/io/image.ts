/**
 * RGBA 8-bit raster images and the pixel operations the importer/exporter need.
 * Pure JS: no Node, DOM or Buffer, so it runs unchanged in the CLI and the renderer.
 */

/** RGBA, 8 bits per channel, rows stored top row first. `data.length === width * height * 4`. */
export interface RgbaImage { width: number; height: number; data: Uint8Array }
export interface Rect { x: number; y: number; width: number; height: number }

function checkInt(name: string, v: number): void {
  if (!Number.isInteger(v)) throw new RangeError(`${name} must be an integer, got ${v}`);
}

function checkPixel(img: RgbaImage, x: number, y: number): void {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= img.width || y >= img.height) {
    throw new RangeError(`Pixel (${x}, ${y}) is outside the ${img.width}x${img.height} image`);
  }
}

/** A fully transparent image. */
export function createImage(width: number, height: number): RgbaImage {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 0 || height < 0) {
    throw new RangeError(`Invalid image size ${width}x${height}`);
  }
  return { width, height, data: new Uint8Array(width * height * 4) };
}

export function getPixel(img: RgbaImage, x: number, y: number): [number, number, number, number] {
  checkPixel(img, x, y);
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

export function setPixel(img: RgbaImage, x: number, y: number, rgba: readonly number[]): void {
  checkPixel(img, x, y);
  const i = (y * img.width + x) * 4;
  img.data[i] = rgba[0];
  img.data[i + 1] = rgba[1];
  img.data[i + 2] = rgba[2];
  img.data[i + 3] = rgba[3];
}

/** Copies a w x h window starting at (x, y). Parts of the window outside `img` are transparent. */
export function cropImage(img: RgbaImage, x: number, y: number, w: number, h: number): RgbaImage {
  checkInt('x', x);
  checkInt('y', y);
  const out = createImage(w, h);
  blitImage(out, img, -x, -y);
  return out;
}

/** Copies `src` into `dst` with its top-left corner at (dx, dy), replacing pixels (no blending). Clips to `dst`. */
export function blitImage(dst: RgbaImage, src: RgbaImage, dx: number, dy: number): void {
  checkInt('dx', dx);
  checkInt('dy', dy);
  const x0 = Math.max(0, dx);
  const x1 = Math.min(dst.width, dx + src.width);
  const y0 = Math.max(0, dy);
  const y1 = Math.min(dst.height, dy + src.height);
  if (x1 <= x0 || y1 <= y0) return;
  for (let y = y0; y < y1; y++) {
    const from = ((y - dy) * src.width + (x0 - dx)) * 4;
    dst.data.set(src.data.subarray(from, from + (x1 - x0) * 4), (y * dst.width + x0) * 4);
  }
}

function copyPixel(from: Uint8Array, fi: number, to: Uint8Array, ti: number): void {
  to[ti] = from[fi];
  to[ti + 1] = from[fi + 1];
  to[ti + 2] = from[fi + 2];
  to[ti + 3] = from[fi + 3];
}

/** Rotates 90 degrees clockwise: out(x', y') = in(y', h-1-x'). The result is h wide and w tall. */
export function rotateCW(img: RgbaImage): RgbaImage {
  const { width: w, height: h } = img;
  const out = createImage(h, w);
  for (let y = 0; y < w; y++) {
    for (let x = 0; x < h; x++) copyPixel(img.data, ((h - 1 - x) * w + y) * 4, out.data, (y * h + x) * 4);
  }
  return out;
}

/** Rotates 90 degrees counter-clockwise (the inverse of rotateCW): out(x', y') = in(w-1-y', x'). */
export function rotateCCW(img: RgbaImage): RgbaImage {
  const { width: w, height: h } = img;
  const out = createImage(h, w);
  for (let y = 0; y < w; y++) {
    for (let x = 0; x < h; x++) copyPixel(img.data, (x * w + (w - 1 - y)) * 4, out.data, (y * h + x) * 4);
  }
  return out;
}

/** Straight to premultiplied alpha: c' = round(c*a/255). Returns a new image. */
export function premultiply(img: RgbaImage): RgbaImage {
  const out = createImage(img.width, img.height);
  const s = img.data;
  const d = out.data;
  for (let i = 0; i < s.length; i += 4) {
    const a = s[i + 3];
    d[i] = Math.round(s[i] * a / 255);
    d[i + 1] = Math.round(s[i + 1] * a / 255);
    d[i + 2] = Math.round(s[i + 2] * a / 255);
    d[i + 3] = a;
  }
  return out;
}

/** Premultiplied to straight alpha: c = min(255, round(c'*255/a)); a = 0 gives (0,0,0,0). Returns a new image. */
export function unpremultiply(img: RgbaImage): RgbaImage {
  const out = createImage(img.width, img.height);
  const s = img.data;
  const d = out.data;
  for (let i = 0; i < s.length; i += 4) {
    const a = s[i + 3];
    if (a === 0) continue;
    d[i] = Math.min(255, Math.round(s[i] * 255 / a));
    d[i + 1] = Math.min(255, Math.round(s[i + 1] * 255 / a));
    d[i + 2] = Math.min(255, Math.round(s[i + 2] * 255 / a));
    d[i + 3] = a;
  }
  return out;
}

/** True when some pixel has a colour channel above its alpha, which a premultiplied image can never have. */
export function isDefinitelyStraight(img: RgbaImage): boolean {
  const s = img.data;
  for (let i = 0; i < s.length; i += 4) {
    const a = s[i + 3];
    if (s[i] > a || s[i + 1] > a || s[i + 2] > a) return true;
  }
  return false;
}

/** Bounding box of the pixels with a > 0, or null when the image is fully transparent. */
export function trimBounds(img: RgbaImage): Rect | null {
  const { width, height, data } = img;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      maxY = y;
    }
  }
  return maxX < 0 ? null : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

interface Taps { start: number; weights: number[] }

/**
 * Per-output-pixel source taps for resampling one axis from `inSize` to `outSize` pixels.
 * Shrinking averages over the covered source area; enlarging is linear between pixel centres.
 */
function axisTaps(inSize: number, outSize: number): Taps[] {
  const taps: Taps[] = [];
  if (outSize <= inSize) {
    // Output pixel i covers [i*in/out, (i+1)*in/out) in source space. Measured in units of 1/out
    // the overlaps are exact integers, so box weights carry no rounding error.
    for (let i = 0; i < outSize; i++) {
      const lo = i * inSize;
      const hi = lo + inSize;
      const first = Math.floor(lo / outSize);
      const last = Math.ceil(hi / outSize) - 1;
      const weights: number[] = [];
      for (let j = first; j <= last; j++) {
        weights.push((Math.min(hi, (j + 1) * outSize) - Math.max(lo, j * outSize)) / inSize);
      }
      taps.push({ start: first, weights });
    }
    return taps;
  }
  for (let i = 0; i < outSize; i++) {
    const pos = Math.min(Math.max((i + 0.5) * inSize / outSize - 0.5, 0), inSize - 1);
    const i0 = Math.floor(pos);
    const f = pos - i0;
    taps.push(f === 0 ? { start: i0, weights: [1] } : { start: i0, weights: [1 - f, f] });
  }
  return taps;
}

/**
 * Scales by `scale` to max(1, round(w*scale)) x max(1, round(h*scale)): area average when an axis
 * shrinks, bilinear when it grows. Colour is filtered premultiplied so transparent pixels do not darken edges.
 */
export function resizeImage(img: RgbaImage, scale: number): RgbaImage {
  if (!Number.isFinite(scale) || scale <= 0) throw new RangeError(`Invalid scale ${scale}`);
  const ow = Math.max(1, Math.round(img.width * scale));
  const oh = Math.max(1, Math.round(img.height * scale));
  if (img.width === 0 || img.height === 0) return createImage(ow, oh);
  const tapsX = axisTaps(img.width, ow);
  const tapsY = axisTaps(img.height, oh);
  const src = img.data;

  // Horizontal pass into premultiplied floats; alpha stays on the 0..255 scale.
  const mid = new Float32Array(ow * img.height * 4);
  for (let y = 0; y < img.height; y++) {
    for (let ox = 0; ox < ow; ox++) {
      const { start, weights } = tapsX[ox];
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let t = 0; t < weights.length; t++) {
        const p = (y * img.width + start + t) * 4;
        const alpha = src[p + 3];
        const wa = weights[t] * alpha / 255;
        r += src[p] * wa;
        g += src[p + 1] * wa;
        b += src[p + 2] * wa;
        a += weights[t] * alpha;
      }
      const q = (y * ow + ox) * 4;
      mid[q] = r;
      mid[q + 1] = g;
      mid[q + 2] = b;
      mid[q + 3] = a;
    }
  }

  // Vertical pass, then back to straight alpha.
  const out = createImage(ow, oh);
  const acc = new Float64Array(ow * 4);
  for (let oy = 0; oy < oh; oy++) {
    acc.fill(0);
    const { start, weights } = tapsY[oy];
    for (let t = 0; t < weights.length; t++) {
      const base = (start + t) * ow * 4;
      for (let i = 0; i < acc.length; i++) acc[i] += weights[t] * mid[base + i];
    }
    for (let ox = 0; ox < ow; ox++) {
      const i = ox * 4;
      const a = Math.round(acc[i + 3]);
      if (a === 0) continue;
      const q = (oy * ow + ox) * 4;
      out.data[q] = Math.min(255, Math.round(acc[i] * 255 / acc[i + 3]));
      out.data[q + 1] = Math.min(255, Math.round(acc[i + 1] * 255 / acc[i + 3]));
      out.data[q + 2] = Math.min(255, Math.round(acc[i + 2] * 255 / acc[i + 3]));
      out.data[q + 3] = a;
    }
  }
  return out;
}
