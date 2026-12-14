import { expect, test } from 'vitest';
import { createRegion, createSkin, createSlot, WHITE } from '../../src/core/model';
import { parseAtlas } from '../../src/io/atlas';
import { DEFAULT_EXPORT_SETTINGS, exportSkeleton, ExportValidationError } from '../../src/io/export';
import { getPixel } from '../../src/io/image';
import { decodePng } from '../../src/io/png';
import { heroDoc, heroImages } from '../helpers/hero';
import { framedPng, solidPng } from '../helpers/images';
import { MemoryFs } from '../helpers/memory-fs';
import { loadSpineSkeleton } from '../../src/io/load-spine';

const settings = { ...DEFAULT_EXPORT_SETTINGS, name: 'hero' };
const loader = (m: Map<string, Uint8Array>) => async (n: string) => m.get(n) ?? null;
const atlasOf = (r: { files: { path: string; data: Uint8Array | string }[] }) => parseAtlas(r.files[1].data as string);
const region = (r: any, name: string) => atlasOf(r).flatMap(p => p.regions).find(x => x.name === name)!;

test.each([true, false])('atlas alpha survives export and re-import (PMA=%s)', async pma => {
  const imgs = heroImages(); imgs.set('b', solidPng(4, 4, [200, 100, 50, 128]));
  const out = await exportSkeleton(heroDoc(), loader(imgs), { ...settings, pma });
  const fs = new MemoryFs(Object.fromEntries(out.files.map(f => [`/export/${f.path}`, f.data])));
  const result = await loadSpineSkeleton(fs, '/export/hero.json', { atlasPremultiplied: !pma });
  expect(result.missing).toEqual([]);
  const pixel = getPixel(decodePng(result.images.get('b')!), 0, 0);
  [200, 100, 50, 128].forEach((n, i) => expect(Math.abs(pixel[i] - n)).toBeLessThanOrEqual(pma ? 1 : 0));
});

test('pretty print, runtime-only data and an optional matching Unity guide', async () => {
  const out = await exportSkeleton(heroDoc(), loader(heroImages()), { ...settings, prettyPrint: true, nonessential: false, unityGuide: true, pma: false });
  const text = out.files[0].data as string;
  expect(text).toContain('\n  "skeleton"');
  const raw = JSON.parse(text);
  expect(raw.skeleton.fps).toBeUndefined(); expect(raw.skeleton.images).toBeUndefined();
  expect(raw.skins[0].attachments.a.a.width).toBe(10);
  expect(raw.skeleton.bonework.atlasPremultiplied).toBe(false);
  const guide = out.files.find(f => f.path === 'hero-unity-import.txt')!.data;
  expect(guide).toContain('spine-unity 3.8'); expect(guide).toContain('enable Straight Alpha Texture');
});

test('exports json, atlas and page with trimmed regions', async () => {
  const r = await exportSkeleton(heroDoc(), loader(heroImages()), settings);
  expect(r.files.map(f => f.path)).toEqual(['hero.json', 'hero.atlas.txt', 'hero.png']);
  expect(region(r, 'a')).toMatchObject({ width: 6, height: 6, origWidth: 10, origHeight: 10, offsetX: 2, offsetY: 2, rotate: false, index: -1 });
  expect(region(r, 'b')).toMatchObject({ width: 4, height: 4, origWidth: 4, origHeight: 4, offsetX: 0, offsetY: 0 });
  const page = decodePng(r.files[2].data as Uint8Array); const a = region(r, 'a');
  expect(getPixel(page, a.x, a.y)).toEqual([255, 0, 0, 255]);
  expect(JSON.parse(r.files[0].data as string).skeleton.spine).toBe('3.8.99');
});
test('premultiplied by default, straight on request', async () => {
  const doc = heroDoc(); const imgs = heroImages(); imgs.set('b', solidPng(1, 1, [200, 100, 50, 128]));
  const at = async (pma: boolean) => { const r = await exportSkeleton(doc, loader(imgs), { ...settings, pma }); const b = region(r, 'b'); return getPixel(decodePng(r.files[2].data as Uint8Array), b.x, b.y); };
  expect(await at(true)).toEqual([100, 50, 25, 128]); expect(await at(false)).toEqual([200, 100, 50, 128]);
});
test('trim off, .atlas extension, scale', async () => {
  expect(region(await exportSkeleton(heroDoc(), loader(heroImages()), { ...settings, trim: false }), 'a')).toMatchObject({ width: 10, offsetX: 0, offsetY: 0 });
  expect((await exportSkeleton(heroDoc(), loader(heroImages()), { ...settings, atlasExtension: '.atlas' })).files[1].path).toBe('hero.atlas');
  const half = await exportSkeleton(heroDoc(), loader(heroImages()), { ...settings, scale: 0.5 });
  expect(region(half, 'a')).toMatchObject({ origWidth: 5, origHeight: 5 });
  expect(JSON.parse(half.files[0].data as string).bones[1].x).toBe(5);
});
test('several pages are numbered', async () => {
  const doc = heroDoc(); const imgs = new Map([['a', solidPng(10, 10, [1, 1, 1, 255])], ['b', solidPng(10, 10, [2, 2, 2, 255])]]);
  doc.skins[0].entries.push({ slotId: doc.slots[1].id, key: 'c', attachment: createRegion('c', { width: 10, height: 10 }) }); imgs.set('c', solidPng(10, 10, [3, 3, 3, 255]));
  const r = await exportSkeleton(doc, loader(imgs), { ...settings, maxSize: 16 });
  expect(r.files.map(f => f.path)).toEqual(['hero.json', 'hero.atlas.txt', 'hero.png', 'hero2.png', 'hero3.png']);
  expect(atlasOf(r).map(p => p.name)).toEqual(['hero.png', 'hero2.png', 'hero3.png']);
});
test('missing image blocks the export', async () => {
  const imgs = heroImages(); imgs.delete('b');
  const err = await exportSkeleton(heroDoc(), loader(imgs), settings).catch(e => e);
  expect(err).toBeInstanceOf(ExportValidationError);
  expect(err.errors).toContain("Missing image 'b' (attachment 'b' in slot 'b', skin 'default').");
});
test('shared image is packed once; transparent image becomes 1x1; mesh images are never trimmed', async () => {
  const doc = heroDoc(); const imgs = heroImages();
  doc.skins[0].entries.push({ slotId: doc.slots[1].id, key: 'a2', attachment: createRegion('a2', { path: 'a', width: 10, height: 10 }) });
  doc.skins[0].entries.push({ slotId: doc.slots[1].id, key: 'ghost', attachment: createRegion('ghost', { width: 8, height: 8 }) }); imgs.set('ghost', solidPng(8, 8, [0, 0, 0, 0]));
  doc.skins[0].entries.push({ slotId: doc.slots[0].id, key: 'm', attachment: { type: 'mesh', name: 'm', color: WHITE, uvs: [0, 0, 1, 0, 1, 1],
    triangles: [0, 1, 2], vertices: { weighted: false, xy: [0, 0, 10, 0, 10, 10] }, hull: 3 } });
  imgs.set('m', framedPng(10, 10, { x: 3, y: 3, width: 2, height: 2 }, [9, 9, 9, 255]));
  const r = await exportSkeleton(doc, loader(imgs), settings);
  expect(atlasOf(r).flatMap(p => p.regions).filter(x => x.name === 'a')).toHaveLength(1);
  expect(region(r, 'ghost')).toMatchObject({ width: 1, height: 1, origWidth: 8, origHeight: 8, offsetX: 0, offsetY: 7 });
  expect(region(r, 'm')).toMatchObject({ width: 10, height: 10, offsetX: 0, offsetY: 0 });
});

// Settings are checked before anything is loaded; every problem is reported at once.
const attempt = (patch: object) => exportSkeleton(heroDoc(), loader(heroImages()), { ...settings, ...patch }).catch(e => e);

test('settings: max page size must be a power of two when pot is on', async () => {
  const err = await attempt({ pot: true, maxSize: 1000 });
  expect(err).toBeInstanceOf(ExportValidationError);
  expect(err.errors).toEqual(['Max page size 1000 must be a power of two when power-of-two pages are on.']);
  expect(err.message).toBe('Max page size 1000 must be a power of two when power-of-two pages are on.');
  expect((await attempt({ pot: false, maxSize: 1000 })).files).toHaveLength(3);
  expect((await attempt({ pot: true, maxSize: 1024 })).files).toHaveLength(3);
});
test('settings: scale must be a positive number', async () => {
  for (const scale of [0, -1, NaN, Infinity]) {
    const err = await attempt({ scale });
    expect(err).toBeInstanceOf(ExportValidationError);
    expect(err.errors).toEqual(['Scale must be a positive number.']);
  }
});
test('settings: padding must be a whole number of 0 or more', async () => {
  for (const padding of [-1, 1.5, NaN, Infinity]) {
    const err = await attempt({ padding });
    expect(err).toBeInstanceOf(ExportValidationError);
    expect(err.errors).toEqual(['Padding must be a whole number of 0 or more.']);
  }
  expect((await attempt({ padding: 0 })).files).toHaveLength(3);
});
test('settings: max page size must be a whole number greater than 0', async () => {
  for (const maxSize of [0, -8, 2.5, NaN, Infinity]) {
    const err = await attempt({ maxSize });
    expect(err).toBeInstanceOf(ExportValidationError);
    expect(err.errors).toEqual(['Max page size must be a whole number greater than 0.']);
  }
  expect((await attempt({ pot: true, maxSize: 0 })).errors).toEqual(['Max page size must be a whole number greater than 0.']);   // not reported twice
});
test('settings: all problems come together, and nothing is loaded or validated first', async () => {
  const calls: string[] = [];
  const doc = heroDoc();   // its images are missing, which must not be reported
  const err = await exportSkeleton(doc, async n => { calls.push(n); return null; }, { ...settings, scale: 0, padding: -1 }).catch(e => e);
  expect(err).toBeInstanceOf(ExportValidationError);
  expect(err.errors).toEqual(['Scale must be a positive number.', 'Padding must be a whole number of 0 or more.']);
  expect(err.message).toBe('Scale must be a positive number.\nPadding must be a whole number of 0 or more.');
  expect(calls).toEqual([]);
});

test('an image larger than a page is an ExportValidationError carrying the packer message', async () => {
  const err = await exportSkeleton(heroDoc(), loader(heroImages()), { ...settings, trim: false, maxSize: 8 }).catch(e => e);
  expect(err).toBeInstanceOf(ExportValidationError);
  expect(err.errors).toHaveLength(1);
  expect(err.errors[0]).toMatch(/^Image 'a' \(10x10\) does not fit in a 8x8 page/);
});

test('each distinct image is loaded once, and only the images the skeleton uses', async () => {
  const doc = heroDoc(); const imgs = heroImages(); imgs.set('unused', solidPng(2, 2, [1, 1, 1, 255]));
  doc.skins[0].entries.push({ slotId: doc.slots[1].id, key: 'a2', attachment: createRegion('a2', { path: 'a', width: 10, height: 10 }) });
  const alt = createSkin('alt'); alt.entries.push({ slotId: doc.slots[1].id, key: 'b', attachment: createRegion('b', { width: 4, height: 4 }) }); doc.skins.push(alt);
  const calls: string[] = [];
  const r = await exportSkeleton(doc, async n => { calls.push(n); return imgs.get(n) ?? null; }, settings);
  expect(calls.sort()).toEqual(['a', 'b']);
  expect(r.warnings).toEqual([]);   // no `names` are given to the validator, so the unused image is not mentioned
  expect(atlasOf(r).flatMap(p => p.regions).map(x => x.name).sort()).toEqual(['a', 'b']);
});

test('validation warnings are returned, and the scale is given to the validator', async () => {
  const doc = heroDoc(); doc.slots.push(createSlot('empty', doc.bones[0].id));
  doc.extras.ik = [{ name: 'k', bones: ['body'], target: 'root' }];
  expect((await exportSkeleton(doc, loader(heroImages()), settings)).warnings).toEqual(["Slot 'empty' has no attachments."]);
  expect((await exportSkeleton(doc, loader(heroImages()), { ...settings, scale: 0.5 })).warnings)
    .toEqual(["Slot 'empty' has no attachments."]);
});

test('an image used by a linkedmesh, or shared by a mesh and a region, is never trimmed', async () => {
  const doc = heroDoc(); const imgs = heroImages(); const slot = doc.slots[1].id; const dot = { x: 4, y: 4, width: 2, height: 2 };
  doc.skins[0].entries.push({ slotId: slot, key: 'lm', attachment: { type: 'preserved', spineType: 'linkedmesh', raw: { type: 'linkedmesh', parent: 'm', path: 'lmimg' } } });
  imgs.set('lmimg', framedPng(10, 10, dot, [1, 2, 3, 255]));
  doc.skins[0].entries.push({ slotId: slot, key: 'quad', attachment: createRegion('quad', { path: 'shared', width: 10, height: 10 }) });
  doc.skins[0].entries.push({ slotId: slot, key: 'm', attachment: { type: 'mesh', name: 'm', path: 'shared', color: WHITE, uvs: [0, 0, 1, 0, 1, 1],
    triangles: [0, 1, 2], vertices: { weighted: false, xy: [0, 0, 10, 0, 10, 10] }, hull: 3 } });
  imgs.set('shared', framedPng(10, 10, dot, [4, 5, 6, 255]));
  const r = await exportSkeleton(doc, loader(imgs), settings);
  expect(region(r, 'lmimg')).toMatchObject({ width: 10, height: 10, offsetX: 0, offsetY: 0 });
  expect(region(r, 'shared')).toMatchObject({ width: 10, height: 10, offsetX: 0, offsetY: 0 });
  expect(atlasOf(r).flatMap(p => p.regions).filter(x => x.name === 'shared')).toHaveLength(1);
  expect(region(r, 'a')).toMatchObject({ width: 6, height: 6 });   // the others are still trimmed
});

test('a fully transparent image is only collapsed when it may be trimmed', async () => {
  const doc = heroDoc(); const imgs = heroImages(); imgs.set('a', solidPng(10, 10, [0, 0, 0, 0]));
  expect(region(await exportSkeleton(doc, loader(imgs), settings), 'a')).toMatchObject({ width: 1, height: 1, origWidth: 10, origHeight: 10, offsetX: 0, offsetY: 9 });
  expect(region(await exportSkeleton(doc, loader(imgs), { ...settings, trim: false }), 'a')).toMatchObject({ width: 10, height: 10, offsetX: 0, offsetY: 0 });
  doc.skins[0].entries.push({ slotId: doc.slots[0].id, key: 'm', attachment: { type: 'mesh', name: 'm', path: 'a', color: WHITE, uvs: [0, 0, 1, 0, 1, 1],
    triangles: [0, 1, 2], vertices: { weighted: false, xy: [0, 0, 10, 0, 10, 10] }, hull: 3 } });
  expect(region(await exportSkeleton(doc, loader(imgs), settings), 'a')).toMatchObject({ width: 10, height: 10, origWidth: 10, origHeight: 10, offsetX: 0, offsetY: 0 });
});

test('offset counts from the bottom-left of the original image', async () => {
  const imgs = heroImages(); imgs.set('a', framedPng(10, 10, { x: 1, y: 0, width: 3, height: 4 }, [255, 0, 0, 255]));
  const r = await exportSkeleton(heroDoc(), loader(imgs), settings); const a = region(r, 'a');
  expect(a).toMatchObject({ width: 3, height: 4, origWidth: 10, origHeight: 10, offsetX: 1, offsetY: 6 });
});

test('the atlas page size is the size of the PNG, a power of two when pot is on', async () => {
  const r = await exportSkeleton(heroDoc(), loader(heroImages()), { ...settings, pot: true, maxSize: 64 });
  const [page] = atlasOf(r); const png = decodePng(r.files[2].data as Uint8Array);
  expect([page.width, page.height]).toEqual([png.width, png.height]);
  expect(page).toMatchObject({ format: 'RGBA8888', minFilter: 'Linear', magFilter: 'Linear', repeat: 'none' });
  for (const n of [png.width, png.height]) expect(Math.log2(n) % 1).toBe(0);
});

test('an image that cannot be decoded is named, and every such image is listed', async () => {
  const imgs = heroImages(); const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);
  imgs.set('b', jpeg);
  const one = await exportSkeleton(heroDoc(), loader(imgs), settings).catch(e => e);
  expect(one).toBeInstanceOf(ExportValidationError);
  expect(one.errors).toEqual(["Image 'b' could not be read: Not a PNG file"]);
  imgs.set('a', jpeg.slice());
  const both = await exportSkeleton(heroDoc(), loader(imgs), settings).catch(e => e);
  expect(both.errors).toEqual(["Image 'a' could not be read: Not a PNG file", "Image 'b' could not be read: Not a PNG file"]);
});
test('a PNG signature with broken data is reported with the decoder message', async () => {
  const imgs = heroImages(); const png = imgs.get('a')!; imgs.set('a', png.slice(0, 40));
  const err = await exportSkeleton(heroDoc(), loader(imgs), settings).catch(e => e);
  expect(err).toBeInstanceOf(ExportValidationError); expect(err.errors).toHaveLength(1); expect(err.errors[0]).toMatch(/^Image 'a' could not be read: .+/);
});
