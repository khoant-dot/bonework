// tests/io/pack.test.ts
import { expect, test } from 'vitest';
import { packRects, type PackedPage } from '../../src/io/pack';
const opts = { maxSize: 256, padding: 2, pot: false };
const noOverlap = (page: PackedPage, pad: number) => {
  for (const a of page.items) {
    expect(a.x).toBeGreaterThanOrEqual(pad); expect(a.y).toBeGreaterThanOrEqual(pad);
    expect(a.x + a.width + pad).toBeLessThanOrEqual(page.width); expect(a.y + a.height + pad).toBeLessThanOrEqual(page.height);
    for (const b of page.items) if (a !== b)
      expect(a.x + a.width + pad <= b.x || b.x + b.width + pad <= a.x || a.y + a.height + pad <= b.y || b.y + b.height + pad <= a.y).toBe(true);
  }
};
test('single item: tight page, optional power of two', () => {
  expect(packRects([{ id: 'a', width: 10, height: 10 }], opts)).toEqual([{ width: 14, height: 14, items: [{ id: 'a', width: 10, height: 10, x: 2, y: 2 }] }]);
  const [p] = packRects([{ id: 'a', width: 10, height: 10 }], { ...opts, pot: true }); expect([p.width, p.height]).toEqual([16, 16]);
});
test('no overlap, deterministic regardless of input order', () => {
  const items = [{ id: 'a', width: 100, height: 50 }, { id: 'b', width: 50, height: 50 }, { id: 'c', width: 30, height: 80 }];
  const pages = packRects(items, opts); expect(pages).toHaveLength(1); noOverlap(pages[0], 2);
  expect(packRects([...items].reverse(), opts)).toEqual(pages);
});
test('overflows into more pages', () => {
  const items = Array.from({ length: 5 }, (_, i) => ({ id: `i${i}`, width: 100, height: 100 }));
  const pages = packRects(items, { ...opts, maxSize: 210 });
  expect(pages.map(p => p.items.length)).toEqual([4, 1]); pages.forEach(p => noOverlap(p, 2));
});
test('errors name the image', () => {
  expect(() => packRects([{ id: 'big', width: 300, height: 10 }], opts)).toThrow("Image 'big' (300x10) does not fit in a 256x256 page with padding 2");
  expect(() => packRects([{ id: 'z', width: 0, height: 5 }], opts)).toThrow("Image 'z' has zero size");
});

test('a large limit still packs a grid without wasting a power-of-two strip', () => {
  const tiles = Array.from({ length: 16 }, (_, i) => ({ id: String(i), width: 60, height: 60 }));
  const pages = packRects(tiles, { maxSize: 2048, padding: 2, pot: true });
  expect(pages.map(p => [p.width, p.height])).toEqual([[256, 256]]);
  noOverlap(pages[0], 2);
});

test('fits complementary rectangles into a tight non-square page', () => {
  const items = [{ id: 'a', width: 90, height: 80 }, { id: 'b', width: 40, height: 39 },
    { id: 'c', width: 40, height: 39 }];
  const [page] = packRects(items, { ...opts, maxSize: 2048 });
  noOverlap(page, 2);
  expect([page.width, page.height]).toEqual([136, 84]);
  expect(page.items).toHaveLength(3);
});
