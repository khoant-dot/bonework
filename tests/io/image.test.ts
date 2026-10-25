import { encode } from 'fast-png';
import { expect, test } from 'vitest';
import { blitImage, createImage, cropImage, getPixel, isDefinitelyStraight, premultiply, resizeImage, rotateCCW, rotateCW, setPixel, trimBounds, unpremultiply, type RgbaImage } from '../../src/io/image';
import { decodePng, encodePng, pngSize } from '../../src/io/png';

const img = (w: number, h: number, px: number[]): RgbaImage => ({ width: w, height: h, data: new Uint8Array(px) });
const PALETTE_2BIT = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACAgMAAAAP2OW3AAAADFBMVEVMaXEA/wD/AAAAAP/dH8lbAAAAAnRSTlMAgJsrThgAAAAJcEhZcwAAA+gAAAPoAbV7UmsAAAAMSURBVAiZY5jAcAAAAnQBUc8/z00AAAAASUVORK5CYII=';

test('PNG round trip and size', () => {
  const a = img(2, 1, [255, 0, 0, 255, 0, 0, 255, 128]);
  const bytes = encodePng(a);
  expect(pngSize(bytes)).toEqual({ width: 2, height: 1 });
  expect(Array.from(decodePng(bytes).data)).toEqual(Array.from(a.data));
  expect(() => pngSize(new Uint8Array(30))).toThrow('Not a PNG file');
});
test('decodes palette, gray, gray+alpha and 16-bit', () => {
  expect(Array.from(decodePng(Uint8Array.from(Buffer.from(PALETTE_2BIT, 'base64'))).data))
    .toEqual([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 76, 105, 113, 0]);
  expect(Array.from(decodePng(encode({ width: 2, height: 1, data: new Uint8Array([0, 200]), channels: 1, depth: 8 })).data))
    .toEqual([0, 0, 0, 255, 200, 200, 200, 255]);
  expect(Array.from(decodePng(encode({ width: 1, height: 1, data: new Uint8Array([10, 128]), channels: 2, depth: 8 })).data))
    .toEqual([10, 10, 10, 128]);
  expect(Array.from(decodePng(encode({ width: 1, height: 1, data: new Uint16Array([65535, 0, 32768, 65535]), channels: 4, depth: 16 })).data))
    .toEqual([255, 0, 128, 255]);
});
test('premultiply / unpremultiply', () => {
  expect(Array.from(premultiply(img(1, 1, [200, 100, 50, 128])).data)).toEqual([100, 50, 25, 128]);
  expect(Array.from(unpremultiply(img(1, 1, [100, 50, 25, 128])).data)).toEqual([199, 100, 50, 128]);
  expect(Array.from(unpremultiply(img(1, 1, [9, 9, 9, 0])).data)).toEqual([0, 0, 0, 0]);
});
test('isDefinitelyStraight', () => {
  expect(isDefinitelyStraight(img(1, 1, [255, 0, 0, 128]))).toBe(true);
  expect(isDefinitelyStraight(img(1, 1, [10, 0, 0, 0]))).toBe(true);
  expect(isDefinitelyStraight(img(1, 1, [100, 50, 25, 128]))).toBe(false);
});
test('trimBounds', () => {
  const t = createImage(4, 4); setPixel(t, 1, 2, [1, 2, 3, 4]);
  expect(trimBounds(t)).toEqual({ x: 1, y: 2, width: 1, height: 1 });
  expect(trimBounds(createImage(3, 3))).toBeNull();
});
test('rotateCW', () => {
  const r = rotateCW(img(2, 1, [1, 1, 1, 1, 2, 2, 2, 2]));
  expect([r.width, r.height]).toEqual([1, 2]); expect(getPixel(r, 0, 0)[0]).toBe(1); expect(getPixel(r, 0, 1)[0]).toBe(2);
});
test('resize averages in premultiplied space', () => {
  const half = resizeImage(img(2, 2, [255, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0, 255, 0, 0, 255, 255]), 0.5);
  expect(Array.from(half.data)).toEqual([128, 0, 128, 255]);
  const edge = resizeImage(img(2, 2, [0, 0, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255]), 0.5);
  expect(Array.from(edge.data)).toEqual([255, 0, 0, 191]);
  const odd = resizeImage(createImage(10, 7), 0.37); expect([odd.width, odd.height]).toEqual([4, 3]);
});

// Additional coverage beyond the brief's tests.

const gradient = (w: number, h: number): RgbaImage => {
  const g = createImage(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) setPixel(g, x, y, [y * w + x + 1, 0, 0, 255]);
  return g;
};

test('getPixel / setPixel reject coordinates outside the image', () => {
  const t = createImage(2, 2);
  expect(() => getPixel(t, 2, 0)).toThrow(RangeError);
  expect(() => getPixel(t, 0, -1)).toThrow(RangeError);
  expect(() => setPixel(t, 0, 2, [1, 2, 3, 4])).toThrow(RangeError);
  expect(() => createImage(-1, 2)).toThrow(RangeError);
});
test('cropImage copies a window and leaves outside parts transparent', () => {
  const c = cropImage(gradient(3, 3), 1, 1, 2, 2);
  expect([c.width, c.height]).toEqual([2, 2]);
  expect([0, 1, 2, 3].map(i => c.data[i * 4])).toEqual([5, 6, 8, 9]);
  const o = cropImage(gradient(3, 3), -1, -1, 2, 2);
  expect(getPixel(o, 0, 0)).toEqual([0, 0, 0, 0]);
  expect(getPixel(o, 1, 1)).toEqual([1, 0, 0, 255]);
  expect(getPixel(o, 1, 0)).toEqual([0, 0, 0, 0]);
});
test('blitImage replaces pixels and clips to the destination', () => {
  const src = img(2, 2, [1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4]);
  const d = createImage(2, 2); blitImage(d, src, 1, 1);
  expect(Array.from(d.data)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4]);
  const e = createImage(2, 2); blitImage(e, src, -1, 0);
  expect(Array.from(e.data)).toEqual([1, 2, 3, 4, 0, 0, 0, 0, 1, 2, 3, 4, 0, 0, 0, 0]);
  const f = createImage(2, 2); blitImage(f, src, 5, 5); blitImage(f, src, -2, 0);
  expect(Array.from(f.data)).toEqual(Array.from(createImage(2, 2).data));
  const over = img(1, 1, [9, 9, 9, 0]); blitImage(d, over, 1, 1);
  expect(getPixel(d, 1, 1)).toEqual([9, 9, 9, 0]);
});
test('rotateCCW is the inverse of rotateCW', () => {
  const r = rotateCCW(img(2, 1, [1, 1, 1, 1, 2, 2, 2, 2]));
  expect([r.width, r.height]).toEqual([1, 2]); expect(getPixel(r, 0, 0)[0]).toBe(2); expect(getPixel(r, 0, 1)[0]).toBe(1);
  const g = gradient(3, 2);
  expect(Array.from(rotateCCW(rotateCW(g)).data)).toEqual(Array.from(g.data));
  expect(Array.from(rotateCW(rotateCCW(g)).data)).toEqual(Array.from(g.data));
  const cw = rotateCW(g);
  expect([cw.width, cw.height]).toEqual([2, 3]);
  expect([0, 1, 2, 3, 4, 5].map(i => cw.data[i * 4])).toEqual([4, 1, 5, 2, 6, 3]);
});
test('unpremultiply clamps to 255 and trimBounds spans every opaque pixel', () => {
  expect(Array.from(unpremultiply(img(1, 1, [200, 0, 0, 100])).data)).toEqual([255, 0, 0, 100]);
  const t = createImage(5, 5); setPixel(t, 3, 1, [0, 0, 0, 1]); setPixel(t, 1, 3, [0, 0, 0, 255]);
  expect(trimBounds(t)).toEqual({ x: 1, y: 1, width: 3, height: 3 });
});
test('resize: fractional area weights, bilinear enlarge in premultiplied space, validation', () => {
  expect(Array.from(resizeImage(img(5, 1, [0, 0, 0, 255, 100, 0, 0, 255, 200, 0, 0, 255, 100, 0, 0, 255, 0, 0, 0, 255]), 0.4).data))
    .toEqual([80, 0, 0, 255, 80, 0, 0, 255]);
  const up = resizeImage(img(2, 1, [0, 0, 0, 255, 255, 255, 255, 255]), 2);
  expect([up.width, up.height]).toEqual([4, 2]);
  expect([0, 1, 2, 3].map(i => up.data[i * 4])).toEqual([0, 64, 191, 255]);
  expect([4, 5, 6, 7].map(i => up.data[i * 4])).toEqual([0, 64, 191, 255]);
  const fade = resizeImage(img(2, 1, [255, 0, 0, 255, 0, 0, 0, 0]), 2);
  const fadeRow = [255, 0, 0, 255, 255, 0, 0, 191, 255, 0, 0, 64, 0, 0, 0, 0];
  expect(Array.from(fade.data)).toEqual([...fadeRow, ...fadeRow]);
  const same = gradient(3, 2);
  expect(Array.from(resizeImage(same, 1).data)).toEqual(Array.from(same.data));
  expect(() => resizeImage(same, 0)).toThrow(RangeError);
  expect(() => resizeImage(same, NaN)).toThrow(RangeError);
});
test('decodes RGB, 16-bit gray, 8-bit palette and bit-packed gray with byte-aligned rows', () => {
  expect(Array.from(decodePng(encode({ width: 1, height: 1, data: new Uint8Array([1, 2, 3]), channels: 3, depth: 8 })).data))
    .toEqual([1, 2, 3, 255]);
  expect(Array.from(decodePng(encode({ width: 3, height: 1, data: new Uint16Array([0, 65535, 25700]), channels: 1, depth: 16 })).data))
    .toEqual([0, 0, 0, 255, 255, 255, 255, 255, 100, 100, 100, 255]);
  expect(Array.from(decodePng(encode({ width: 2, height: 1, data: new Uint8Array([0, 1]), channels: 1, depth: 8, palette: [[40, 50, 60, 100], [10, 20, 30, 255]] })).data))
    .toEqual([40, 50, 60, 100, 10, 20, 30, 255]);
  const g4 = decodePng(encode({ width: 3, height: 2, data: new Uint8Array([0x07, 0xf0, 0xf0, 0x70]), channels: 1, depth: 4 }));
  expect([0, 1, 2, 3, 4, 5].map(i => g4.data[i * 4])).toEqual([0, 119, 255, 255, 0, 119]);
  const g1 = decodePng(encode({ width: 9, height: 1, data: new Uint8Array([0x80, 0x80]), channels: 1, depth: 1 }));
  expect(Array.from({ length: 9 }, (_, i) => g1.data[i * 4])).toEqual([255, 0, 0, 0, 0, 0, 0, 0, 255]);
  const g2 = decodePng(encode({ width: 4, height: 1, data: new Uint8Array([0x1b]), channels: 1, depth: 2 }));
  expect([0, 1, 2, 3].map(i => g2.data[i * 4])).toEqual([0, 85, 170, 255]);
});
test('rejects non-PNG bytes and palette indices past the palette', () => {
  expect(() => decodePng(new Uint8Array(30))).toThrow('Not a PNG file');
  expect(() => pngSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toThrow('Not a PNG file');
  const bad = encode({ width: 1, height: 1, data: new Uint8Array([0xc0]), channels: 1, depth: 2, palette: [[0, 0, 0, 255], [255, 255, 255, 255]] });
  expect(() => decodePng(bad)).toThrow('palette index out of range');
});

// A PLTE chunk is legal ("suggested palette") in colour types 2 and 6; it must not turn true-colour data into indices.
function crc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of buf) {
    let c = (crc ^ byte) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: number[]): number[] {
  const body = [...Array.from(type).map(ch => ch.charCodeAt(0)), ...data];
  const crc = crc32(Uint8Array.from(body));
  const n = data.length;
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255, ...body, (crc >>> 24) & 255, (crc >>> 16) & 255, (crc >>> 8) & 255, crc & 255];
}
function withPlte(png: Uint8Array, entries: number): Uint8Array {
  const plte = pngChunk('PLTE', Array.from({ length: entries * 3 }, (_, i) => (i * 7 + 1) & 255));
  const afterIhdr = 8 + 25; // signature + IHDR chunk (4 length + 4 type + 13 data + 4 crc)
  return Uint8Array.from([...png.slice(0, afterIhdr), ...plte, ...png.slice(afterIhdr)]);
}
test('ignores a suggested PLTE chunk in RGBA and RGB images', () => {
  const rgba = encode({ width: 2, height: 1, data: new Uint8Array([10, 20, 30, 255, 200, 100, 50, 128]), channels: 4, depth: 8 });
  expect(Array.from(decodePng(withPlte(rgba, 2)).data)).toEqual([10, 20, 30, 255, 200, 100, 50, 128]);
  const rgb = encode({ width: 2, height: 1, data: new Uint8Array([1, 2, 3, 4, 5, 6]), channels: 3, depth: 8 });
  expect(Array.from(decodePng(withPlte(rgb, 256)).data)).toEqual(Array.from(decodePng(rgb).data));
  expect(Array.from(decodePng(withPlte(rgb, 256)).data)).toEqual([1, 2, 3, 255, 4, 5, 6, 255]);
});
