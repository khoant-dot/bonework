import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { createNodeFs, type DirEntry } from '../../src/cli/node-fs';

const BS = String.fromCharCode(92);   // a backslash
const root = mkdtempSync(join(tmpdir(), 'bonework-fs-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const file = (name: string): DirEntry => ({ name, isDirectory: () => false, isFile: () => true, isSymbolicLink: () => false });
const folder = (name: string): DirEntry => ({ name, isDirectory: () => true, isFile: () => false, isSymbolicLink: () => false });
const failure = (code: string) => Object.assign(new Error(`${code}: simulated`), { code });

test('rename retries temporary file locks but surfaces persistent and unrelated failures', async () => {
  let attempts = 0; const delays: number[] = [];
  const fs = createNodeFs({ rename: async () => { if (++attempts < 3) throw failure('EPERM'); },
    retryDelay: async ms => { delays.push(ms); } });
  await fs.rename('from', 'to');
  expect(attempts).toBe(3); expect(delays).toEqual([30, 60]);
  let failures = 0;
  const locked = createNodeFs({ rename: async () => { failures++; throw failure('EBUSY'); }, retryDelay: async () => {} });
  await expect(locked.rename('from', 'to')).rejects.toThrow('EBUSY'); expect(failures).toBe(6);
  const missing = createNodeFs({ rename: async () => { throw failure('ENOENT'); }, retryDelay: async () => { throw new Error('should not retry'); } });
  await expect(missing.rename('from', 'to')).rejects.toThrow('ENOENT');
});

/** A disk of `tree` (path -> entries or an error code), which records what was asked of it. */
function fakeDisk(tree: Record<string, DirEntry[] | string>) {
  const asked: string[] = [];
  const readdir = async (dir: string): Promise<DirEntry[]> => {
    asked.push(dir);
    const entries = tree[dir];
    if (entries === undefined) throw failure('ENOENT');
    if (typeof entries === 'string') throw failure(entries);
    return entries;
  };
  return { asked, fs: createNodeFs({ readdir }) };
}

test('listDir lists the files of one folder, sorted, without folders and without going deeper', async () => {
  const dir = join(root, 'flat'); mkdirSync(join(dir, 'sub'), { recursive: true });
  for (const name of ['b.atlas', 'a.atlas.txt', 'Z.png']) writeFileSync(join(dir, name), 'x');
  writeFileSync(join(dir, 'sub', 'deep.atlas'), 'x');
  const fs = createNodeFs();
  expect(await fs.listDir(dir)).toEqual(['Z.png', 'a.atlas.txt', 'b.atlas']);
  expect(await fs.listDir(`${dir.split(BS).join('/')}/`)).toEqual(['Z.png', 'a.atlas.txt', 'b.atlas']);
  await expect(fs.listDir(join(dir, 'nope'))).rejects.toThrow();
});

test('listFiles keeps walking the folders below', async () => {
  const dir = join(root, 'deep'); mkdirSync(join(dir, 'sub', 'more'), { recursive: true });
  writeFileSync(join(dir, 'a.png'), 'x'); writeFileSync(join(dir, 'sub', 'b.png'), 'x'); writeFileSync(join(dir, 'sub', 'more', 'c.png'), 'x');
  expect(await createNodeFs().listFiles(dir)).toEqual(['a.png', 'sub/b.png', 'sub/more/c.png']);
});

test('a drive root stays a drive root, and names are joined without a doubled slash', async () => {
  const { asked, fs } = fakeDisk({ 'C:/': [file('a.png'), folder('sub')], 'C:/sub': [file('b.png')] });
  expect(await fs.listFiles('C:/')).toEqual(['a.png', 'sub/b.png']);
  expect(await fs.listFiles(`C:${BS}`)).toEqual(['a.png', 'sub/b.png']);
  expect(await fs.listFiles('C:///')).toEqual(['a.png', 'sub/b.png']);
  expect(asked).toEqual(['C:/', 'C:/sub', 'C:/', 'C:/sub', 'C:/', 'C:/sub']);
  expect(await fs.listDir('C:/')).toEqual(['a.png']);
  expect(asked.at(-1)).toBe('C:/');
});

test('trailing slashes are dropped from ordinary folders and the unix root stays', async () => {
  const { asked, fs } = fakeDisk({ 'E:/a/b': [file('x.png')], '/': [file('y.png')] });
  expect(await fs.listFiles('E:/a/b///')).toEqual(['x.png']);
  expect(await fs.listFiles('/')).toEqual(['y.png']);
  expect(asked).toEqual(['E:/a/b', '/']);
});

test('a folder that may not be read is skipped, whatever the permission error is called', async () => {
  for (const code of ['EPERM', 'EACCES']) {
    const { fs } = fakeDisk({
      'E:/': [file('a.png'), folder('System Volume Information'), folder('ok')],
      'E:/System Volume Information': code, 'E:/ok': [file('b.png')],
    });
    expect(await fs.listFiles('E:/')).toEqual(['a.png', 'ok/b.png']);
  }
});

test('other read errors are not hidden, and the folder asked for itself must be readable', async () => {
  const broken = fakeDisk({ '/p': [folder('sub')], '/p/sub': 'EIO' });
  await expect(broken.fs.listFiles('/p')).rejects.toThrow('EIO');
  const denied = fakeDisk({ '/p': 'EACCES' });
  await expect(denied.fs.listFiles('/p')).rejects.toThrow('EACCES');
  await expect(denied.fs.listDir('/p')).rejects.toThrow('EACCES');
});

test('a link that points back into its own folder does not make the walk endless', async (ctx) => {
  const dir = join(root, 'cycle'); mkdirSync(join(dir, 'a', 'b'), { recursive: true });
  writeFileSync(join(dir, 'top.png'), 'x'); writeFileSync(join(dir, 'a', 'b', 'leaf.png'), 'x');
  try {
    symlinkSync(dir, join(dir, 'a', 'b', 'loop'), 'junction');   // a junction needs no privilege on Windows
  } catch {
    ctx.skip(); return;
  }
  expect(existsSync(join(dir, 'a', 'b', 'loop', 'top.png'))).toBe(true);   // the link works
  expect(await createNodeFs().listFiles(dir)).toEqual(['a/b/leaf.png', 'top.png']);
});

test('a link to a folder elsewhere is followed once per path', async (ctx) => {
  const dir = join(root, 'linked'); const other = join(root, 'linked-target');
  mkdirSync(dir, { recursive: true }); mkdirSync(other, { recursive: true });
  writeFileSync(join(other, 't.png'), 'x'); writeFileSync(join(dir, 'own.png'), 'x');
  try { symlinkSync(other, join(dir, 'alias'), 'junction'); } catch { ctx.skip(); return; }
  expect(await createNodeFs().listFiles(dir)).toEqual(['alias/t.png', 'own.png']);
});
