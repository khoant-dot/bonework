import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { findSpineJsonFiles } from '../helpers/find-skeletons';

const root = mkdtempSync(join(tmpdir(), 'bonework-find-')).replace(/\\/g, '/');
afterAll(() => rmSync(root, { recursive: true, force: true }));

const put = (path: string, text: string) => {
  const full = `${root}/${path}`;
  mkdirSync(full.slice(0, full.lastIndexOf('/')), { recursive: true });
  writeFileSync(full, text);
};
const skeleton = JSON.stringify({ skeleton: { spine: '3.8.75' }, bones: [{ name: 'root' }] });

test('finds skeleton JSON files and skips the rest', () => {
  put('a/hero.json', skeleton);
  put('a/b/c/noversion.json', JSON.stringify({ bones: [{ name: 'root' }] }));
  put('a/package.json', JSON.stringify({ name: 'x', bones: 'no' }));
  put('a/broken.json', '{"bones": [');
  put('node_modules/x/hero.json', skeleton);
  put('Spine Pro v3.8/examples/hero.json', skeleton);
  put('d1/d2/d3/deep.json', skeleton);
  expect(findSpineJsonFiles([root])).toEqual([`${root}/a/b/c/noversion.json`, `${root}/a/hero.json`, `${root}/d1/d2/d3/deep.json`]);
  expect(findSpineJsonFiles([root], 2)).toEqual([`${root}/a/hero.json`]);
});
