import { mkdtempSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { runCli } from '../../src/cli/run';
import { createNodeFs } from '../../src/cli/node-fs';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { heroDoc, heroImages } from '../helpers/hero';
import { MemoryFs } from '../helpers/memory-fs';

const BS = String.fromCharCode(92);   // a backslash, as a Windows user types it
const setup =() => { const i = heroImages(); return new MemoryFs({ '/p/hero.json': writeSpineJson(heroDoc()), '/p/images/a.png': i.get('a')!, '/p/images/b.png': i.get('b')! }); };
const run = async (fs: MemoryFs, ...argv: string[]) => { const out: string[] = [], err: string[] = []; const code = await runCli(argv, fs, { out: l => out.push(l), err: l => err.push(l) }); return { code, out, err }; };

test('export from json', async () => {
  const fs = setup(); const r = await run(fs, 'export', '/p/hero.json', '/out');
  expect(r.code).toBe(0); expect(['/out/hero.json', '/out/hero.atlas.txt', '/out/hero.png'].every(p => fs.has(p))).toBe(true);
  expect(r.out).toContain('wrote /out/hero.json');
});
test('export flags', async () => {
  const fs = setup(); expect((await run(fs, 'export', '/p/hero.json', '/out', '--atlas-ext', '.atlas', '--no-pma', '--name', 'enemy')).code).toBe(0);
  expect(fs.has('/out/enemy.atlas') && fs.has('/out/enemy.json')).toBe(true);
});
test('missing image fails with a clear error', async () => {
  const fs = setup(); fs.delete('/p/images/b.png');
  const r = await run(fs, 'export', '/p/hero.json', '/out');
  expect(r.code).toBe(1); expect(r.err).toContain("error: Missing image 'b' (attachment 'b' in slot 'b', skin 'default').");
});
test('import, check, export from project', async () => {
  const fs = setup();
  expect((await run(fs, 'import', '/p/hero.json', '/proj')).code).toBe(0);
  expect(fs.has('/proj/hero.bonework') && fs.has('/proj/images/a.png')).toBe(true);
  const c = await run(fs, 'check', '/proj/hero.bonework'); expect(c.code).toBe(0); expect(c.out).toContain('OK');
  expect((await run(fs, 'export', '/proj/hero.bonework', '/out2')).code).toBe(0); expect(fs.has('/out2/hero.png')).toBe(true);
});
test('usage errors', async () => {
  const none = await run(setup()); expect(none.code).toBe(2); expect(none.err.join('\n')).toContain('Usage:');
  expect((await run(setup(), 'frobnicate')).code).toBe(2);
});
test('node fs handles Vietnamese names and spaces', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'bonework-')), 'thư mục thử'); mkdirSync(join(dir, 'images'), { recursive: true });
  writeFileSync(join(dir, 'hero.json'), writeSpineJson(heroDoc()));
  for (const [n, png] of heroImages()) writeFileSync(join(dir, 'images', `${n}.png`), png);
  const code = await runCli(['export', join(dir, 'hero.json'), join(dir, 'ra ngoài')], createNodeFs(), { out: () => {}, err: () => {} });
  expect(code).toBe(0); expect(existsSync(join(dir, 'ra ngoài', 'hero.atlas.txt'))).toBe(true);
});
test('--name must be a bare file stem', async () => {
  for (const name of ['sub/enemy', `sub${BS}enemy`]) {
    const fs = setup(); const r = await run(fs, 'export', '/p/hero.json', '/out', '--name', name);
    expect(r.code).toBe(2); expect(r.err.join('\n')).toContain('Usage:'); expect(fs.has('/out/hero.json')).toBe(false);
  }
});
test('missing arguments and unknown options are usage errors', async () => {
  expect((await run(setup(), 'export', '/p/hero.json')).code).toBe(2);
  expect((await run(setup(), 'check')).code).toBe(2);
  expect((await run(setup(), 'import', '/p/hero.json')).code).toBe(2);
  expect((await run(setup(), 'export', '/p/hero.json', '/out', '--bogus')).code).toBe(2);
  expect((await run(setup(), 'export', '/p/hero.json', '/out', '--atlas-ext', '.txt')).code).toBe(2);
  expect((await run(setup(), 'export', '/p/hero.json', '/out', '--scale', 'abc')).code).toBe(2);
});
test('Windows-style paths are accepted', async () => {
  const fs = setup(); const r = await run(fs, 'export', `${BS}p${BS}hero.json`, `${BS}out`);
  expect(r.code).toBe(0); expect(fs.has('/out/hero.json')).toBe(true);
});
test('export settings from flags reach the exporter', async () => {
  const fs = setup(); const r = await run(fs, 'export', '/p/hero.json', '/out', '--scale', '0');
  expect(r.code).toBe(1); expect(r.err).toContain('error: Scale must be a positive number.');
});
test('check on a json reports missing images and exits 1', async () => {
  const fs = setup(); fs.delete('/p/images/b.png');
  const r = await run(fs, 'check', '/p/hero.json');
  expect(r.code).toBe(1); expect(r.err).toContain("error: Missing image 'b' (attachment 'b' in slot 'b', skin 'default').");
});
test('check on a project reports unused images as warnings', async () => {
  const fs = setup(); await run(fs, 'import', '/p/hero.json', '/proj');
  fs.delete('/proj/images/b.png'); await fs.writeBytes('/proj/images/b.png', heroImages().get('b')!);
  await fs.writeBytes('/proj/images/extra.png', heroImages().get('a')!);
  const r = await run(fs, 'check', '/proj/hero.bonework');
  expect(r.code).toBe(0); expect(r.err.some(l => l.startsWith('warning:') && l.includes('extra'))).toBe(true);
});
test('a file that cannot be read is error: and exit 1', async () => {
  const r = await run(setup(), 'check', '/p/nope.json');
  expect(r.code).toBe(1); expect(r.err[0]).toMatch(/^error: /);
});

// ---- export never overwrites what it read ------------------------------------------------------------------------

const refused = (path: string) => `error: Output '${path}' would overwrite an input file; choose another output folder.`;
const snapshot = (fs: MemoryFs, paths: string[]) => paths.map(p => [...fs.bytes(p)].join(','));

test('export into the folder of its source is refused and writes nothing', async () => {
  const fs = setup(); const paths = ['/p/hero.json', '/p/images/a.png', '/p/images/b.png']; const before = snapshot(fs, paths);
  const r = await run(fs, 'export', '/p/hero.json', '/p', '--scale', '0.5');
  expect(r.code).toBe(1); expect(r.err).toContain(refused('/p/hero.json')); expect(r.out).toEqual([]);
  expect(snapshot(fs, paths)).toEqual(before); expect(fs.has('/p/hero.png')).toBe(false); expect(fs.has('/p/hero.atlas.txt')).toBe(false);
});
test('the comparison ignores letter case and path spelling', async () => {
  const fs = new MemoryFs({ '/p/HERO.json': writeSpineJson(heroDoc()), '/p/images/a.png': heroImages().get('a')!, '/p/images/b.png': heroImages().get('b')! });
  const r = await run(fs, 'export', `${BS}p${BS}HERO.json`, '/P/./', '--name', 'hero');
  expect(r.code).toBe(1); expect(r.err).toContain(refused('/P/hero.json')); expect(fs.has('/P/hero.png')).toBe(false);
});
test('export over an image file the loader read is refused', async () => {
  const fs = setup(); const before = snapshot(fs, ['/p/images/a.png']);
  const r = await run(fs, 'export', '/p/hero.json', '/p/images', '--name', 'a');
  expect(r.code).toBe(1); expect(r.err).toContain(refused('/p/images/a.png')); expect(snapshot(fs, ['/p/images/a.png'])).toEqual(before);
  expect(fs.has('/p/images/a.json')).toBe(false);
});
test('export over the atlas and page it cut its images from is refused', async () => {
  const [a, b] = [...heroImages().values()];
  const setupAtlas = () => new MemoryFs({ '/p/hero.json': writeSpineJson(heroDoc()), '/p/images/a.png': a, '/p/images/b.png': b });
  const first = setupAtlas(); expect((await run(first, 'export', '/p/hero.json', '/packed')).code).toBe(0);
  const fs = new MemoryFs({ '/q/hero.json': first.text('/packed/hero.json'), '/q/hero.atlas.txt': first.text('/packed/hero.atlas.txt'), '/q/hero.png': first.bytes('/packed/hero.png') });
  const before = snapshot(fs, ['/q/hero.png', '/q/hero.atlas.txt']);
  const r = await run(fs, 'export', '/q/hero.json', '/q', '--scale', '0.5');
  expect(r.code).toBe(1); expect(r.err.join('\n')).toContain("would overwrite an input file");
  expect(snapshot(fs, ['/q/hero.png', '/q/hero.atlas.txt'])).toEqual(before);
  const other = await run(fs, 'export', '/q/hero.json', '/q', '--name', 'enemy');   // new names: nothing read is overwritten
  expect(other.code).toBe(0); expect(fs.has('/q/enemy.json')).toBe(true);
});
test('a project is not overwritten either', async () => {
  const fs = setup(); await run(fs, 'import', '/p/hero.json', '/proj');
  const before = snapshot(fs, ['/proj/hero.bonework', '/proj/images/a.png']);
  const r = await run(fs, 'export', '/proj/hero.bonework', '/proj/images', '--name', 'a');
  expect(r.code).toBe(1); expect(r.err).toContain(refused('/proj/images/a.png'));
  expect((await run(fs, 'export', '/proj/hero.bonework', '/proj', '--name', 'hero')).code).toBe(0);
  expect(snapshot(fs, ['/proj/hero.bonework', '/proj/images/a.png'])).toEqual(before);
});
test('export to a different folder still works after the check', async () => {
  const fs = setup(); const r = await run(fs, 'export', '/p/hero.json', '/p/out');
  expect(r.code).toBe(0); expect(fs.has('/p/out/hero.json') && fs.has('/p/out/hero.png') && fs.has('/p/out/hero.atlas.txt')).toBe(true);
});

// ---- an image that is not a PNG ---------------------------------------------------------------------------------

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);
const NOT_READ = "error: Image 'b' could not be read: Not a PNG file";

test('export names the image that is not a PNG', async () => {
  const fs = setup(); await fs.writeBytes('/p/images/b.png', JPEG);
  const r = await run(fs, 'export', '/p/hero.json', '/out');
  expect(r.code).toBe(1); expect(r.err).toContain(NOT_READ); expect(fs.has('/out/hero.json')).toBe(false);
});
test('check on a json reports an image that is not a PNG', async () => {
  const fs = setup(); await fs.writeBytes('/p/images/b.png', JPEG);
  const r = await run(fs, 'check', '/p/hero.json');
  expect(r.code).toBe(1); expect(r.err).toContain(NOT_READ); expect(r.out).not.toContain('OK');
});
test('check on a project reports an image that is not a PNG, but not an unused one', async () => {
  const fs = setup(); await run(fs, 'import', '/p/hero.json', '/proj');
  await fs.writeBytes('/proj/images/unused.png', JPEG);
  const fine = await run(fs, 'check', '/proj/hero.bonework');
  expect(fine.code).toBe(0); expect(fine.err.join('\n')).not.toContain('could not be read');
  await fs.writeBytes('/proj/images/b.png', JPEG);
  const r = await run(fs, 'check', '/proj/hero.bonework');
  expect(r.code).toBe(1); expect(r.err).toContain(NOT_READ);
});
