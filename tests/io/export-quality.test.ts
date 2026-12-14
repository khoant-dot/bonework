import { expect, test } from 'vitest';
import { parseAtlas, writeAtlas, type AtlasPage } from '../../src/io/atlas';
import { DEFAULT_EXPORT_SETTINGS, exportSkeleton } from '../../src/io/export';
import { getPixel, type RgbaImage } from '../../src/io/image';
import { loadSpineSkeleton } from '../../src/io/load-spine';
import { decodePng } from '../../src/io/png';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { heroDoc, heroImages } from '../helpers/hero';
import { framedPng, solidPng } from '../helpers/images';
import { MemoryFs } from '../helpers/memory-fs';

// GPU linear sampling uses pixel centers at n + 0.5. At a region boundary half the
// sample is outside its rectangle; at a corner three quarters is outside.
function linearSample(page: RgbaImage, x: number, y: number): number[] {
  const x0 = Math.floor(x - 0.5), y0 = Math.floor(y - 0.5);
  const tx = x - 0.5 - x0, ty = y - 0.5 - y0;
  const out = [0, 0, 0, 0];
  for (let iy = 0; iy < 2; iy++) for (let ix = 0; ix < 2; ix++) {
    const pixel = getPixel(page, Math.max(0, Math.min(page.width - 1, x0 + ix)), Math.max(0, Math.min(page.height - 1, y0 + iy)));
    const weight = (ix ? tx : 1 - tx) * (iy ? ty : 1 - ty);
    pixel.forEach((value, c) => { out[c] += value * weight; });
  }
  return out;
}

test.each([true, false])('packed edge and corner samples retain their color/alpha with PMA=%s', async pma => {
  const doc = heroDoc(), images = heroImages();
  images.set('a', framedPng(10, 10, { x: 2, y: 2, width: 6, height: 6 }, [200, 100, 50, 128]));
  const out = await exportSkeleton(doc, async n => images.get(n) ?? null, { ...DEFAULT_EXPORT_SETTINGS, name: 'hero', pma });
  const atlas = parseAtlas(out.files[1].data as string)[0], region = atlas.regions.find(r => r.name === 'a')!;
  const page = decodePng(out.files.find(f => f.path === atlas.name)!.data as Uint8Array);
  const expected = pma ? [100, 50, 25, 128] : [200, 100, 50, 128];
  for (const [x, y] of [[region.x, region.y], [region.x + region.width, region.y],
    [region.x, region.y + region.height], [region.x + region.width, region.y + region.height],
    [region.x, region.y + region.height / 2]]) {
    expect(linearSample(page, x, y)).toEqual(expected);
  }
  // Metadata still excludes padding: cut/re-import recovers exactly the intended original dimensions.
  const fs = new MemoryFs(Object.fromEntries(out.files.map(f => [`/p/${f.path}`, f.data])));
  const loaded = await loadSpineSkeleton(fs, '/p/hero.json', { atlasPremultiplied: true });
  const restored = decodePng(loaded.images.get('a')!);
  expect([restored.width, restored.height]).toEqual([10, 10]);
  expect(getPixel(restored, 0, 0)).toEqual([0, 0, 0, 0]);
  expect(getPixel(restored, 2, 2)).toEqual(pma ? [199, 100, 50, 128] : expected);
});

test.each([2, 3, 4])('extruded neighboring sprites never contaminate one another at padding %s', async padding => {
  const colors = new Map([['a', [255, 0, 0, 255]], ['b', [0, 0, 255, 255]]]);
  const images = new Map([...colors].map(([name, rgba]) => [name, solidPng(4, 4, rgba)]));
  const out = await exportSkeleton(heroDoc(), async n => images.get(n) ?? null,
    { ...DEFAULT_EXPORT_SETTINGS, name: 'hero', padding, maxSize: 32 });
  const atlas = parseAtlas(out.files[1].data as string)[0];
  expect(atlas.regions).toHaveLength(2);
  const page = decodePng(out.files[2].data as Uint8Array);
  for (const r of atlas.regions) {
    for (let y = r.y - 1; y <= r.y + r.height; y++) for (let x = r.x - 1; x <= r.x + r.width; x++) {
      expect(getPixel(page, x, y)).toEqual(colors.get(r.name));
    }
  }
});

const tinyAtlas = (name: string): AtlasPage => ({ name, width: 2, height: 1, format: 'RGBA8888',
  minFilter: 'Linear', magFilter: 'Linear', repeat: 'none', regions: ['a', 'b'].map((name, x) => ({
    name, x, y: 0, width: 1, height: 1, origWidth: 1, origHeight: 1, offsetX: 0, offsetY: 0, rotate: false, index: -1,
  })) });

test('uppercase JSON and atlas extensions import and select the matching atlas ahead of other exports', async () => {
  const fs = new MemoryFs({ '/p/HERO.JSON': writeSpineJson(heroDoc()),
    '/p/Hero.ATLAS.TXT': writeAtlas([tinyAtlas('hero.png')]), '/p/hero.png': solidPng(2, 1, [255, 0, 0, 255]),
    '/p/a-old.atlas': writeAtlas([tinyAtlas('old.png')]), '/p/old.png': solidPng(2, 1, [0, 0, 255, 255]),
  });
  const loaded = await loadSpineSkeleton(fs, '/p/HERO.JSON', { atlasPremultiplied: true });
  expect(loaded.name).toBe('HERO'); expect(loaded.missing).toEqual([]);
  expect(getPixel(decodePng(loaded.images.get('a')!), 0, 0)).toEqual([255, 0, 0, 255]);
});

test('an exact own atlas still takes priority over a case-insensitive match', async () => {
  const fs = new MemoryFs({ '/p/hero.json': writeSpineJson(heroDoc()),
    '/p/HERO.ATLAS.TXT': writeAtlas([tinyAtlas('upper.png')]), '/p/upper.png': solidPng(2, 1, [0, 0, 255, 255]),
    '/p/hero.atlas': writeAtlas([tinyAtlas('exact.png')]), '/p/exact.png': solidPng(2, 1, [255, 0, 0, 255]),
  });
  const loaded = await loadSpineSkeleton(fs, '/p/hero.json', { atlasPremultiplied: true });
  expect(getPixel(decodePng(loaded.images.get('a')!), 0, 0)).toEqual([255, 0, 0, 255]);
});
