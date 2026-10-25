import { expect, test } from 'vitest';
import { parseAtlas, writeAtlas } from '../../src/io/atlas';
import { cutAtlas, cutAtlasRegion } from '../../src/io/atlas-cut';
import { blitImage, createImage, getPixel, rotateCCW, setPixel } from '../../src/io/image';

const TEXT = '\npage.png\nsize: 220,235\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\n' +
  'captain_sushi\n  rotate: false\n  xy: 2, 54\n  size: 216, 179\n  orig: 217, 180\n  offset: 1, 0\n  index: -1\n' +
  'shadow\n  rotate: true\n  xy: 2, 2\n  size: 99, 50\n  orig: 100, 50\n  offset: 0, 0\n  index: -1\n';

test('parses and writes the exact Spine 3.8 format', () => {
  const [p] = parseAtlas(TEXT);
  expect(p).toMatchObject({ name: 'page.png', width: 220, height: 235, format: 'RGBA8888', minFilter: 'Linear', magFilter: 'Linear', repeat: 'none' });
  expect(p.regions[0]).toEqual({ name: 'captain_sushi', rotate: false, x: 2, y: 54, width: 216, height: 179, origWidth: 217, origHeight: 180, offsetX: 1, offsetY: 0, index: -1 });
  expect(p.regions[1].rotate).toBe(true);
  expect(writeAtlas([{ ...p, regions: [p.regions[0]] }])).toBe(TEXT.slice(0, TEXT.indexOf('shadow')));
});
test('tolerates BOM, CRLF, spaced filter, missing fields and several pages', () => {
  const BOM = String.fromCharCode(0xfeff);
  const t = BOM + '\r\na.png\r\nsize: 8,8\r\nformat: RGBA8888\r\nfilter: Linear, Linear\r\nrepeat: none\r\nr1\r\n  rotate: false\r\n  xy: 0, 0\r\n  size: 4, 4\r\n' +
    '\r\nb.png\r\nsize: 8,8\r\nformat: RGBA8888\r\nfilter: Nearest,Nearest\r\nrepeat: none\r\nr2\r\n  rotate: 90\r\n  xy: 1, 1\r\n  size: 2, 3\r\n';
  const pages = parseAtlas(t);
  expect(pages.map(p => p.name)).toEqual(['a.png', 'b.png']);
  expect(pages[0].magFilter).toBe('Linear');
  expect(pages[0].regions[0]).toMatchObject({ origWidth: 4, origHeight: 4, offsetX: 0, offsetY: 0, index: -1 });
  expect(pages[1].regions[0].rotate).toBe(true);
});
test('round trips pages with rotated regions and ignores unknown fields', () => {
  expect(writeAtlas(parseAtlas(TEXT))).toBe(TEXT);
  const withExtras = TEXT.replace('  index: -1\nshadow', '  split: 1, 1, 1, 1\n  pad: 0, 0, 0, 0\n  index: -1\nshadow');
  expect(parseAtlas(withExtras)).toEqual(parseAtlas(TEXT));
});
test('rejects regions without xy or size and malformed numbers', () => {
  expect(() => parseAtlas('a.png\nsize: 8,8\nr\n  size: 4, 4\n')).toThrow("Invalid atlas: line 3: region 'r' has no 'xy'");
  expect(() => parseAtlas('a.png\nsize: 8,8\nr\n  xy: 0, 0\n')).toThrow("Invalid atlas: line 3: region 'r' has no 'size'");
  expect(() => parseAtlas('a.png\nsize: 8,8\nr\n  xy: 0, x\n  size: 4, 4\n')).toThrow("Invalid atlas: line 4: 'xy' must be two numbers, got '0, x'");
});
test('cuts a rotated region back to its original orientation', () => {
  const logical = createImage(4, 2);
  for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) setPixel(logical, i, j, [i * 40, j * 100, 7, 255]);
  const page = createImage(10, 10); blitImage(page, rotateCCW(logical), 1, 1);
  const cut = cutAtlasRegion(page, { name: 'r', rotate: true, x: 1, y: 1, width: 4, height: 2, origWidth: 6, origHeight: 3, offsetX: 1, offsetY: 0, index: -1 });
  expect([cut.width, cut.height]).toEqual([6, 3]);
  for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) expect(getPixel(cut, 1 + i, 1 + j)).toEqual(getPixel(logical, i, j));
  expect(getPixel(cut, 0, 0)).toEqual([0, 0, 0, 0]);
});
test('offset counts from the bottom', () => {
  const page = createImage(10, 10); setPixel(page, 5, 5, [9, 9, 9, 255]);
  const cut = cutAtlasRegion(page, { name: 'r', rotate: false, x: 5, y: 5, width: 2, height: 2, origWidth: 4, origHeight: 4, offsetX: 1, offsetY: 2, index: -1 });
  expect(getPixel(cut, 1, 0)).toEqual([9, 9, 9, 255]);
});
test('cutAtlas un-premultiplies, detects straight pages, reports missing pages', () => {
  const region = { name: 'p', rotate: false, x: 0, y: 0, width: 1, height: 1, origWidth: 1, origHeight: 1, offsetX: 0, offsetY: 0, index: -1 };
  const page = (name: string) => ({ name, width: 1, height: 1, format: 'RGBA8888', minFilter: 'Linear', magFilter: 'Linear', repeat: 'none', regions: [{ ...region, name }] });
  const pma = createImage(1, 1); setPixel(pma, 0, 0, [100, 50, 25, 128]);
  const straight = createImage(1, 1); setPixel(straight, 0, 0, [255, 0, 0, 128]);
  const res = cutAtlas([{ page: page('a'), image: pma }, { page: page('b'), image: straight }, { page: page('c'), image: null }], true);
  expect(getPixel(res.images.get('a')!, 0, 0)).toEqual([199, 100, 50, 128]);
  expect(getPixel(res.images.get('b')!, 0, 0)).toEqual([255, 0, 0, 128]);
  expect(res.images.has('c')).toBe(false);
  expect(res.warnings).toEqual(["Atlas page 'b' is not premultiplied; imported as straight alpha.", "Atlas page 'c' is missing; its 1 images were not imported."]);
});
test('cutAtlas keeps the first of duplicate names and does not un-premultiply when the atlas is not premultiplied', () => {
  const region = { name: 'p', rotate: false, x: 0, y: 0, width: 1, height: 1, origWidth: 1, origHeight: 1, offsetX: 0, offsetY: 0, index: -1 };
  const first = createImage(2, 1); setPixel(first, 0, 0, [10, 20, 30, 255]); setPixel(first, 1, 0, [100, 50, 25, 128]);
  const second = createImage(1, 1); setPixel(second, 0, 0, [1, 2, 3, 255]);
  const page = (name: string, x: number, w: number) => ({ name, width: w, height: 1, format: 'RGBA8888', minFilter: 'Linear', magFilter: 'Linear', repeat: 'none', regions: [{ ...region, x }] });
  const res = cutAtlas([{ page: page('a', 1, 2), image: first }, { page: page('b', 0, 1), image: second }], false);
  expect([...res.images.keys()]).toEqual(['p']);
  expect(getPixel(res.images.get('p')!, 0, 0)).toEqual([100, 50, 25, 128]);
  expect(res.warnings).toEqual([]);
});
