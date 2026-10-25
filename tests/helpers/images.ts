import { createImage, setPixel, type Rect } from '../../src/io/image';
import { encodePng } from '../../src/io/png';

/** A w x h PNG filled with one colour. */
export function solidPng(w: number, h: number, rgba: number[]): Uint8Array {
  const img = createImage(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) setPixel(img, x, y, rgba);
  return encodePng(img);
}

/** A w x h PNG that is transparent except for the `inner` block, which has one colour. */
export function framedPng(w: number, h: number, inner: Rect, rgba: number[]): Uint8Array {
  const img = createImage(w, h);
  for (let y = inner.y; y < inner.y + inner.height; y++) for (let x = inner.x; x < inner.x + inner.width; x++) setPixel(img, x, y, rgba);
  return encodePng(img);
}
