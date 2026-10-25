import { expect, test } from 'vitest';
import { writeAtlas, type AtlasPage } from '../../src/io/atlas';
import { getPixel } from '../../src/io/image';
import { loadSpineSkeleton } from '../../src/io/load-spine';
import { decodePng } from '../../src/io/png';
import { SpineFormatError } from '../../src/io/spine-json/errors';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { buildDoc } from '../helpers/build';
import { heroDoc, heroImages } from '../helpers/hero';
import { solidPng } from '../helpers/images';
import { MemoryFs } from '../helpers/memory-fs';

const json = (images: string) => { const j = JSON.parse(writeSpineJson(heroDoc())); j.skeleton.images = images; return JSON.stringify(j); };
const opts = { atlasPremultiplied: true };

test('uses skeleton.images relative to the json', async () => {
  const [a, b] = [...heroImages().values()];
  const fs = new MemoryFs({ '/p/hero.json': json('./imgs/'), '/p/imgs/a.png': a, '/p/imgs/b.png': b });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.name).toBe('hero'); expect([...r.images.keys()].sort()).toEqual(['a', 'b']); expect(r.missing).toEqual([]);
});
test('falls back to images/ when skeleton.images points to another machine', async () => {
  const [a, b] = [...heroImages().values()];
  const fs = new MemoryFs({ '/p/hero.json': json('C:/Users/Khoa/elsewhere/'), '/p/images/a.png': a, '/p/images/b.png': b });
  expect((await loadSpineSkeleton(fs, '/p/hero.json', opts)).missing).toEqual([]);
});
test('cuts images from the atlas when no image folder exists', async () => {
  const page = { name: 'hero.png', width: 2, height: 1, format: 'RGBA8888', minFilter: 'Linear', magFilter: 'Linear', repeat: 'none', regions: [
    { name: 'a', rotate: false, x: 0, y: 0, width: 1, height: 1, origWidth: 1, origHeight: 1, offsetX: 0, offsetY: 0, index: -1 },
    { name: 'b', rotate: false, x: 1, y: 0, width: 1, height: 1, origWidth: 1, origHeight: 1, offsetX: 0, offsetY: 0, index: -1 }] };
  const fs = new MemoryFs({ '/p/hero.json': json('./images/'), '/p/hero.atlas': writeAtlas([page]), '/p/hero.png': solidPng(2, 1, [100, 50, 25, 128]) });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.missing).toEqual([]); expect(getPixel(decodePng(r.images.get('a')!), 0, 0)).toEqual([199, 100, 50, 128]);
});
test('letter-case mismatch is accepted with a warning', async () => {
  const [a, b] = [...heroImages().values()];
  const fs = new MemoryFs({ '/p/hero.json': json('./images/'), '/p/images/A.png': a, '/p/images/b.png': b });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.missing).toEqual([]);
  expect(r.warnings).toContain("Image 'a' matched file 'A.png' only when ignoring letter case.");
});
test('missing atlas page and missing images are reported, not fatal', async () => {
  const fs = new MemoryFs({ '/p/hero.json': json('./images/'), '/p/hero.atlas': '\nhero.png\nsize: 2,1\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\na\n  rotate: false\n  xy: 0, 0\n  size: 1, 1\n  orig: 1, 1\n  offset: 0, 0\n  index: -1\n' });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.missing).toEqual(['a', 'b']);
  expect(r.warnings).toEqual(expect.arrayContaining(["Atlas page 'hero.png' is missing; its 1 images were not imported.", "Missing image 'a'.", "Missing image 'b'."]));
});

// ---- helpers for the cases below -------------------------------------------------------------------------------

const RED = [255, 0, 0, 255], GREEN = [0, 255, 0, 255], BLUE = [0, 0, 255, 255];
const region = (name: string, x: number) => ({ name, rotate: false, x, y: 0, width: 1, height: 1, origWidth: 1, origHeight: 1, offsetX: 0, offsetY: 0, index: -1 });
/** A 2x1 page `png` holding 1x1 regions at x = 0, 1, ... */
const pageOf = (png: string, names: string[] = ['a', 'b']): AtlasPage =>
  ({ name: png, width: 2, height: 1, format: 'RGBA8888', minFilter: 'Linear', magFilter: 'Linear', repeat: 'none', regions: names.map((n, i) => region(n, i)) });
const atlasOf = (png: string, names: string[] = ['a', 'b']): string => writeAtlas([pageOf(png, names)]);
const colorOf = (images: Map<string, Uint8Array>, name: string) => getPixel(decodePng(images.get(name)!), 0, 0);

class SpyFs extends MemoryFs {
  readonly listed: string[] = [];
  readonly listedDirs: string[] = [];
  readonly texts: string[] = [];
  override listDir(dir: string): Promise<string[]> { this.listedDirs.push(dir); return super.listDir(dir); }
  override listFiles(dir: string): Promise<string[]> { this.listed.push(dir); return super.listFiles(dir); }
  override readText(path: string): Promise<string> { this.texts.push(path); return super.readText(path); }
}

// ---- where the images are looked for ---------------------------------------------------------------------------

test('Windows paths with spaces, backslashes and Vietnamese names work', async () => {
  const [a, b] = [...heroImages().values()];
  const files = { 'E:/new enemy/quái vật/Hero 1.json': json('./hình/'), 'E:/new enemy/quái vật/hình/a.png': a, 'E:/new enemy/quái vật/images/b.png': b };
  for (const jsonPath of ['E:/new enemy/quái vật/Hero 1.json', 'E:\\new enemy\\quái vật\\Hero 1.json']) {
    const r = await loadSpineSkeleton(new MemoryFs(files), jsonPath, opts);
    expect(r.name).toBe('Hero 1'); expect(r.missing).toEqual([]); expect([...r.images.keys()]).toEqual(['a', 'b']);
  }
});

test('an image is taken from the first folder that has it: skeleton.images, then images/', async () => {
  const b = heroImages().get('b')!;
  const fs = new MemoryFs({ '/p/hero.json': json('./imgs/'), '/p/imgs/a.png': solidPng(1, 1, RED), '/p/images/a.png': solidPng(1, 1, GREEN), '/p/images/b.png': b });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.missing).toEqual([]); expect(colorOf(r.images, 'a')).toEqual(RED);
  expect([...r.images.get('b')!]).toEqual([...b]);
});

test('an exact file name beats a letter-case match in the same folder, without a warning', async () => {
  const fs = new MemoryFs({ '/p/hero.json': json('./images/'), '/p/images/A.png': solidPng(1, 1, RED), '/p/images/a.png': solidPng(1, 1, GREEN), '/p/images/b.png': solidPng(1, 1, BLUE) });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(colorOf(r.images, 'a')).toEqual(GREEN); expect(r.warnings.filter(w => w.includes('letter case'))).toEqual([]);
});

test('images in sub folders are found by their relative name, also through a region path', async () => {
  const doc = buildDoc({ bones: [['root', null]], slots: [['s', 'root']], regions: [['s', 'sub/c', { width: 2, height: 2 }], ['s', 'k', { width: 2, height: 2, path: 'sub/d' }]] });
  const fs = new MemoryFs({ '/p/x.json': writeSpineJson(doc), '/p/images/sub/c.png': solidPng(1, 1, RED), '/p/images/sub/D.png': solidPng(1, 1, GREEN) });
  const r = await loadSpineSkeleton(fs, '/p/x.json', opts);
  expect([...r.images.keys()]).toEqual(['sub/c', 'sub/d']); expect(r.missing).toEqual([]);
  expect(r.warnings).toContain("Image 'sub/d' matched file 'sub/D.png' only when ignoring letter case.");
});

test('lists each existing candidate folder once and skips folders that do not exist', async () => {
  const [a, b] = [...heroImages().values()];
  const fs = new SpyFs({ '/p/hero.json': json('./imgs/'), '/p/imgs/a.png': a, '/p/images/b.png': b });
  await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(fs.listed).toEqual(['/p/imgs', '/p/images']);

  const same = new SpyFs({ '/p/hero.json': json('images'), '/p/images/a.png': a, '/p/images/b.png': b });
  await loadSpineSkeleton(same, '/p/hero.json', opts);
  expect(same.listed).toEqual(['/p/images']);

  const none = new SpyFs({ '/p/hero.json': json('C:/Users/Khoa/elsewhere/'), '/p/images/a.png': a, '/p/images/b.png': b });
  await loadSpineSkeleton(none, '/p/hero.json', opts);
  expect(none.listed).toEqual(['/p/images']);
});

test('images next to the json are found when skeleton.images is "./", and that folder is listed once', async () => {
  const [a, b] = [...heroImages().values()];
  const fs = new SpyFs({ '/p/hero.json': json('./'), '/p/a.png': a, '/p/b.png': b, '/p/hero.atlas': 'unused' });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.missing).toEqual([]); expect(fs.listed).toEqual(['/p']);

  const partial = new SpyFs({ '/p/hero.json': json('./'), '/p/a.png': a, '/p/hero.atlas': atlasOf('hero.png', ['b']), '/p/hero.png': solidPng(2, 1, RED) });
  const r2 = await loadSpineSkeleton(partial, '/p/hero.json', opts);
  expect(r2.missing).toEqual([]); expect(partial.listed).toEqual(['/p']); expect(partial.listedDirs).toEqual(['/p']);   // the atlas search lists the folder itself, not the tree below
});

test('warnings of the JSON reader are passed on, and a file that is not Spine JSON throws', async () => {
  const j = JSON.parse(json('./images/')); delete j.skeleton.spine;
  const [a, b] = [...heroImages().values()];
  const fs = new MemoryFs({ '/p/hero.json': JSON.stringify(j), '/p/images/a.png': a, '/p/images/b.png': b, '/p/bad.json': '{"nope":1}' });
  expect((await loadSpineSkeleton(fs, '/p/hero.json', opts)).warnings).toEqual(['No Spine version in file; reading it as 3.8.']);
  await expect(loadSpineSkeleton(fs, '/p/bad.json', opts)).rejects.toBeInstanceOf(SpineFormatError);
  await expect(loadSpineSkeleton(fs, '/p/missing.json', opts)).rejects.toThrow('File not found');
});

test('the doc comes back with the images it draws, and not the ones it does not', async () => {
  const [a, b] = [...heroImages().values()];
  const fs = new MemoryFs({ '/p/hero.json': json('./images/'), '/p/images/a.png': a, '/p/images/b.png': b, '/p/images/unused.png': a });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.doc.bones.map(x => x.name)).toEqual(['root', 'body']); expect([...r.images.keys()]).toEqual(['a', 'b']);
});

// ---- the atlas fallback ----------------------------------------------------------------------------------------

test('atlases are tried in the order <name>.atlas.txt, <name>.atlas, then the other atlases sorted', async () => {
  const fs = new SpyFs({
    '/p/hero.json': json('./images/'),
    '/p/hero.atlas.txt': atlasOf('p1.png'), '/p/p1.png': solidPng(2, 1, RED),
    '/p/hero.atlas': atlasOf('p2.png'), '/p/p2.png': solidPng(2, 1, GREEN),
    '/p/zzz.atlas': atlasOf('p3.png'), '/p/p3.png': solidPng(2, 1, BLUE),
  });
  expect(colorOf((await loadSpineSkeleton(fs, '/p/hero.json', opts)).images, 'a')).toEqual(RED);
  expect(fs.texts).toEqual(['/p/hero.json', '/p/hero.atlas.txt']);   // the search stops once nothing is missing
  fs.delete('/p/hero.atlas.txt');
  expect(colorOf((await loadSpineSkeleton(fs, '/p/hero.json', opts)).images, 'a')).toEqual(GREEN);
  fs.delete('/p/hero.atlas');
  expect(colorOf((await loadSpineSkeleton(fs, '/p/hero.json', opts)).images, 'a')).toEqual(BLUE);

  const others = new MemoryFs({ '/p/hero.json': json('./images/'),
    '/p/bbb.atlas.txt': atlasOf('p2.png'), '/p/p2.png': solidPng(2, 1, GREEN), '/p/aaa.atlas': atlasOf('p1.png'), '/p/p1.png': solidPng(2, 1, RED) });
  expect(colorOf((await loadSpineSkeleton(others, '/p/hero.json', opts)).images, 'a')).toEqual(RED);
});

test('only images still missing are taken from the atlas, and the next atlas fills what the first lacks', async () => {
  const atlases = { '/p/hero.atlas.txt': atlasOf('p1.png', ['a']), '/p/p1.png': solidPng(2, 1, RED), '/p/hero.atlas': atlasOf('p2.png', ['a', 'b']), '/p/p2.png': solidPng(2, 1, GREEN) };
  const withFolder = new MemoryFs({ '/p/hero.json': json('./images/'), '/p/images/a.png': solidPng(1, 1, BLUE), ...atlases });
  const r = await loadSpineSkeleton(withFolder, '/p/hero.json', opts);
  expect(r.missing).toEqual([]); expect(colorOf(r.images, 'a')).toEqual(BLUE); expect(colorOf(r.images, 'b')).toEqual(GREEN);

  const atlasOnly = new MemoryFs({ '/p/hero.json': json('./images/'), ...atlases });
  const r2 = await loadSpineSkeleton(atlasOnly, '/p/hero.json', opts);
  expect(colorOf(r2.images, 'a')).toEqual(RED); expect(colorOf(r2.images, 'b')).toEqual(GREEN);
});

test('the atlas search lists only the folder of the JSON, so an unreadable subfolder cannot stop it', async () => {
  class NoWalkFs extends MemoryFs {
    override async listFiles(dir: string): Promise<string[]> { throw new Error(`EPERM: operation not permitted, scandir '${dir}'`); }
  }
  const fs = new NoWalkFs({ '/p/hero.json': json('./images/'), '/p/hero.atlas': atlasOf('hero.png'), '/p/hero.png': solidPng(2, 1, RED), '/p/System Volume Information/x.atlas': 'x' });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.missing).toEqual([]); expect(r.warnings).toEqual([]); expect(colorOf(r.images, 'a')).toEqual(RED);
});

test('an atlas in a subfolder of the JSON folder is a decoy that is never read', async () => {
  const fs = new SpyFs({ '/p/hero.json': json('./images/'), '/p/sub/deep/other.atlas': atlasOf('p1.png'), '/p/sub/deep/p1.png': solidPng(2, 1, RED) });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.missing).toEqual(['a', 'b']); expect(fs.texts).toEqual(['/p/hero.json']); expect(fs.listedDirs).toEqual(['/p']); expect(fs.listed).toEqual([]);
});

test('atlases in other folders are not used, and no atlas is read when every image was found', async () => {
  const [a, b] = [...heroImages().values()];
  const elsewhere = new MemoryFs({ '/p/hero.json': json('./images/'), '/p/p1.png': solidPng(2, 1, RED),
    '/p/sub/hero.atlas': atlasOf('p1.png'), '/p/images/hero.atlas.txt': atlasOf('p1.png') });
  expect((await loadSpineSkeleton(elsewhere, '/p/hero.json', opts)).missing).toEqual(['a', 'b']);

  const complete = new MemoryFs({ '/p/hero.json': json('./images/'), '/p/images/a.png': a, '/p/images/b.png': b, '/p/hero.atlas': 'this is not an atlas: at all' });
  const r = await loadSpineSkeleton(complete, '/p/hero.json', opts);
  expect(r.missing).toEqual([]); expect(r.warnings).toEqual([]);
});

test('atlasPremultiplied false keeps the page pixels as they are', async () => {
  const fs = new MemoryFs({ '/p/hero.json': json('./images/'), '/p/hero.atlas': atlasOf('hero.png'), '/p/hero.png': solidPng(2, 1, [100, 50, 25, 128]) });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', { atlasPremultiplied: false });
  expect(colorOf(r.images, 'a')).toEqual([100, 50, 25, 128]);
});

test('a page is read relative to the atlas folder, also with Windows separators', async () => {
  const fs = new MemoryFs({ 'E:/new enemy/hero.json': json('./images/'), 'E:/new enemy/hero.atlas': atlasOf('pages\\hero.png'), 'E:/new enemy/pages/hero.png': solidPng(2, 1, RED) });
  const r = await loadSpineSkeleton(fs, 'E:/new enemy/hero.json', opts);
  expect(r.missing).toEqual([]); expect(colorOf(r.images, 'b')).toEqual(RED);
});

const MALFORMED = '\nhero.png\nsize: 2,1\na\n  xy: x, y\n  size: 1, 1\n';
const MALFORMED_WARNING = "Atlas '/p/hero.atlas.txt' could not be read: Invalid atlas: line 5: 'xy' must be two numbers, got 'x, y'";

test('a malformed atlas is a warning and the next atlas is tried', async () => {
  const fs = new MemoryFs({ '/p/hero.json': json('./images/'), '/p/hero.atlas.txt': MALFORMED, '/p/hero.atlas': atlasOf('p2.png'), '/p/p2.png': solidPng(2, 1, GREEN) });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.missing).toEqual([]); expect(colorOf(r.images, 'a')).toEqual(GREEN);
  expect(r.warnings).toEqual([MALFORMED_WARNING]);
});

test('when every atlas is malformed the images are reported missing, not thrown', async () => {
  const fs = new MemoryFs({ '/p/hero.json': json('./images/'), '/p/hero.atlas.txt': MALFORMED, '/p/other.atlas': MALFORMED.replace('xy: x, y', 'size: 1') });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.missing).toEqual(['a', 'b']);
  expect(r.warnings).toEqual([MALFORMED_WARNING, "Atlas '/p/other.atlas' could not be read: Invalid atlas: line 5: 'size' must be two numbers, got '1'", "Missing image 'a'.", "Missing image 'b'."]);
});

test('an atlas page that is not a PNG is a warning, and its images count as missing', async () => {
  const fs = new MemoryFs({ '/p/hero.json': json('./images/'), '/p/hero.atlas': atlasOf('hero.png'), '/p/hero.png': 'not a png' });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.missing).toEqual(['a', 'b']);
  expect(r.warnings).toEqual(["Atlas page '/p/hero.png' could not be read: Not a PNG file", "Missing image 'a'.", "Missing image 'b'."]);
});

test('a page that holds nothing still missing is not read, so a lost page of another skeleton is not reported', async () => {
  const fs = new MemoryFs({ '/p/hero.json': json('./images/'),
    '/p/hero.atlas': writeAtlas([pageOf('lost.png', ['other', 'another']), pageOf('p2.png')]), '/p/p2.png': solidPng(2, 1, GREEN) });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.missing).toEqual([]); expect(r.warnings).toEqual([]); expect(colorOf(r.images, 'b')).toEqual(GREEN);
});

test('a byte order mark at the start of the JSON or of the atlas is ignored', async () => {
  const bom = String.fromCharCode(0xfeff);
  const fs = new MemoryFs({ '/p/hero.json': bom + json('./images/'), '/p/hero.atlas': bom + atlasOf('hero.png'), '/p/hero.png': solidPng(2, 1, RED) });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.missing).toEqual([]); expect(r.warnings).toEqual([]); expect(colorOf(r.images, 'a')).toEqual(RED);
});

test('images and the missing list come in sorted order, whatever the order of the skeleton', async () => {
  const doc = buildDoc({ bones: [['root', null]], slots: [['s', 'root']], regions: [['s', 'zeta'], ['s', 'mid'], ['s', 'alpha']] });
  const found = await loadSpineSkeleton(new MemoryFs({ '/p/x.json': writeSpineJson(doc), '/p/images/zeta.png': solidPng(1, 1, RED), '/p/images/alpha.png': solidPng(1, 1, RED) }), '/p/x.json', opts);
  expect([...found.images.keys()]).toEqual(['alpha', 'zeta']); expect(found.missing).toEqual(['mid']);
  const none = await loadSpineSkeleton(new MemoryFs({ '/p/x.json': writeSpineJson(doc) }), '/p/x.json', opts);
  expect(none.missing).toEqual(['alpha', 'mid', 'zeta']); expect(none.warnings).toEqual(["Missing image 'alpha'.", "Missing image 'mid'.", "Missing image 'zeta'."]);
});

test('the outcome does not depend on how an adapter sorts its listing', async () => {
  class ReversedFs extends MemoryFs {
    override async listFiles(dir: string): Promise<string[]> { return (await super.listFiles(dir)).reverse(); }
    override async listDir(dir: string): Promise<string[]> { return (await super.listDir(dir)).reverse(); }
  }
  const files = { '/p/hero.json': json('./images/'), '/p/images/a.PNG': solidPng(1, 1, GREEN), '/p/images/A.png': solidPng(1, 1, RED), '/p/images/b.png': solidPng(1, 1, BLUE),
    '/p/bbb.atlas.txt': atlasOf('p2.png'), '/p/p2.png': solidPng(2, 1, GREEN), '/p/aaa.atlas': atlasOf('p1.png', ['zzz']), '/p/p1.png': solidPng(2, 1, RED) };
  const r = await loadSpineSkeleton(new ReversedFs(files), '/p/hero.json', opts);
  expect(r.warnings).toEqual(["Image 'a' matched file 'A.png' only when ignoring letter case."]);
  expect(colorOf(r.images, 'a')).toEqual(RED);

  const { '/p/images/a.PNG': _a, '/p/images/A.png': _b, ...withoutA } = files;
  const atlasOnly = await loadSpineSkeleton(new ReversedFs({ ...withoutA, '/p/aaa.atlas': atlasOf('p1.png', ['a']) }), '/p/hero.json', opts);
  expect(atlasOnly.missing).toEqual([]); expect(colorOf(atlasOnly.images, 'a')).toEqual(RED);
});
