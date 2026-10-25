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
