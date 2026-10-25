import { decode, encode } from 'fast-png';
import { createImage, type RgbaImage } from './image';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const NOT_A_PNG = 'Not a PNG file';

function hasSignature(bytes: Uint8Array): boolean {
  return bytes.length >= SIGNATURE.length && SIGNATURE.every((b, i) => bytes[i] === b);
}

/** Reads width and height from the IHDR chunk without inflating any pixel data. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } {
  // signature (8) + chunk length (4) + 'IHDR' (4) + width (4) + height (4)
  const isIhdr = bytes.length >= 24 && bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52;
  if (!hasSignature(bytes) || !isIhdr) throw new Error(NOT_A_PNG);
  const u32 = (o: number): number => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
  return { width: u32(16), height: u32(20) };
}

/** One sample per pixel from bit-packed rows (MSB first, every row padded to a whole byte). */
function unpackSamples(data: ArrayLike<number>, width: number, height: number, depth: number): Uint8Array {
  const out = new Uint8Array(width * height);
  const rowBytes = Math.ceil(width * depth / 8);
  const mask = (1 << depth) - 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const bit = x * depth;
      out[y * width + x] = (data[y * rowBytes + (bit >> 3)] >> (8 - depth - (bit & 7))) & mask;
    }
  }
  return out;
}

/** Decodes any PNG colour type and bit depth into straight-alpha RGBA8. */
export function decodePng(bytes: Uint8Array): RgbaImage {
  if (!hasSignature(bytes)) throw new Error(NOT_A_PNG);
  const png = decode(bytes);
  const { width, height, depth, channels, palette } = png;
  const out = createImage(width, height);
  const o = out.data;
  const pixels = width * height;

  // fast-png sets `palette` for any image with a PLTE chunk, but only colour type 3 (indexed, one channel) uses it as a
  // lookup. RGB and RGBA images may carry a "suggested" PLTE (a hint); greyscale cannot have one at all.
  if (palette && channels === 1) {
    const indices = depth === 8 ? png.data : unpackSamples(png.data, width, height, depth);
    for (let i = 0; i < pixels; i++) {
      const entry = palette[indices[i]];
      if (!entry) throw new Error('Invalid PNG: palette index out of range');
      o[i * 4] = entry[0];
      o[i * 4 + 1] = entry[1];
      o[i * 4 + 2] = entry[2];
      o[i * 4 + 3] = entry[3] ?? 255;
    }
    return out;
  }

  if (depth < 8) {
    // Only greyscale can be below 8 bits.
    const samples = unpackSamples(png.data, width, height, depth);
    const max = (1 << depth) - 1;
    for (let i = 0; i < pixels; i++) {
      const v = Math.round(samples[i] * 255 / max);
      o[i * 4] = v;
      o[i * 4 + 1] = v;
      o[i * 4 + 2] = v;
      o[i * 4 + 3] = 255;
    }
    return out;
  }

  let src: ArrayLike<number> = png.data;
  if (depth === 16) {
    const wide = png.data;
    const narrow = new Uint8Array(wide.length);
    for (let i = 0; i < wide.length; i++) narrow[i] = Math.round(wide[i] / 257);
    src = narrow;
  }
  for (let i = 0; i < pixels; i++) {
    const s = i * channels;
    const d = i * 4;
    switch (channels) {
      case 1:
        o[d] = o[d + 1] = o[d + 2] = src[s];
        o[d + 3] = 255;
        break;
      case 2:
        o[d] = o[d + 1] = o[d + 2] = src[s];
        o[d + 3] = src[s + 1];
        break;
      case 3:
        o[d] = src[s];
        o[d + 1] = src[s + 1];
        o[d + 2] = src[s + 2];
        o[d + 3] = 255;
        break;
      case 4:
        o[d] = src[s];
        o[d + 1] = src[s + 1];
        o[d + 2] = src[s + 2];
        o[d + 3] = src[s + 3];
        break;
      default:
        throw new Error(`Unsupported PNG channel count ${channels}`);
    }
  }
  return out;
}

/** Encodes straight-alpha RGBA8 as a non-interlaced 8-bit RGBA PNG. */
export function encodePng(img: RgbaImage): Uint8Array {
  return encode({ width: img.width, height: img.height, data: img.data, channels: 4, depth: 8 });
}
