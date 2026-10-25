import { expect, test } from 'vitest';
import { MemoryFs } from '../helpers/memory-fs';

const bytesOf = (...n: number[]) => new Uint8Array(n);

test('reads what it was given, as text or bytes, and tells files from directories', async () => {
  const fs = new MemoryFs({ '/p/a.txt': 'Xin chào', '/p/sub/b.bin': bytesOf(1, 2, 3) });
  expect(await fs.readText('/p/a.txt')).toBe('Xin chào');
  expect([...await fs.readBytes('/p/sub/b.bin')]).toEqual([1, 2, 3]);
  expect(fs.text('/p/a.txt')).toBe('Xin chào'); expect([...fs.bytes('/p/sub/b.bin')]).toEqual([1, 2, 3]);
  expect(await fs.exists('/p/a.txt')).toBe(true); expect(await fs.isDirectory('/p/a.txt')).toBe(false);
  expect(await fs.exists('/p/sub')).toBe(true); expect(await fs.isDirectory('/p/sub')).toBe(true); expect(await fs.isDirectory('/p')).toBe(true);
  expect(await fs.exists('/p/nope')).toBe(false); expect(await fs.isDirectory('/p/nope')).toBe(false);
  await expect(fs.readText('/p/nope')).rejects.toThrow('File not found: /p/nope');
  await expect(fs.readBytes('/p/sub')).rejects.toThrow('File not found: /p/sub');
});

test('is case-sensitive like a Linux disk', async () => {
  const fs = new MemoryFs({ '/p/A.png': 'x' });
  expect(fs.has('/p/A.png')).toBe(true); expect(fs.has('/p/a.png')).toBe(false);
  expect(await fs.exists('/P')).toBe(false);
});

test('listFiles is recursive, files only, relative, posix and sorted', async () => {
  const fs = new MemoryFs({ '/p/b.png': 'x', '/p/a.png': 'x', '/p/sub/deep/c.png': 'x', '/p/sub/d.png': 'x', '/q/other.png': 'x', '/pp/near.png': 'x' });
  await fs.mkdirp('/p/empty');
  expect(await fs.listFiles('/p')).toEqual(['a.png', 'b.png', 'sub/d.png', 'sub/deep/c.png']);
  expect(await fs.listFiles('/p/')).toEqual(['a.png', 'b.png', 'sub/d.png', 'sub/deep/c.png']);
  expect(await fs.listFiles('/p/empty')).toEqual([]);
  await expect(fs.listFiles('/p/nope')).rejects.toThrow('Directory not found: /p/nope');
  await expect(fs.listFiles('/p/a.png')).rejects.toThrow('Directory not found: /p/a.png');
});

test('writes, creates directories, renames over an existing file and deletes', async () => {
  const fs = new MemoryFs();
  await fs.mkdirp('/out/deep');
  expect(await fs.isDirectory('/out/deep')).toBe(true); expect(await fs.isDirectory('/out')).toBe(true);
  await fs.writeText('/out/a.txt', 'one'); await fs.writeBytes('/out/b.bin', bytesOf(9));
  await fs.writeText('/out/a.txt.tmp', 'two');
  await fs.rename('/out/a.txt.tmp', '/out/a.txt');
  expect(fs.text('/out/a.txt')).toBe('two'); expect(fs.has('/out/a.txt.tmp')).toBe(false);
  await expect(fs.rename('/out/nope', '/out/x')).rejects.toThrow('File not found: /out/nope');
  fs.delete('/out/b.bin'); expect(fs.has('/out/b.bin')).toBe(false);
});

test('copies bytes on the way in and out, and treats equal paths alike', async () => {
  const fs = new MemoryFs(); const data = bytesOf(1, 2);
  await fs.writeBytes('/p/./x//y.bin', data); data[0] = 99;
  expect([...fs.bytes('/p/x/y.bin')]).toEqual([1, 2]);
  const out = await fs.readBytes('/p/x/y.bin'); out[0] = 77;
  expect([...fs.bytes('/p/x/y.bin')]).toEqual([1, 2]);
});

test('understands Windows drive paths with spaces and non-ASCII names', async () => {
  const fs = new MemoryFs({ 'E:\\new enemy\\thư mục\\a.png': bytesOf(5) });
  expect(await fs.listFiles('E:/new enemy')).toEqual(['thư mục/a.png']);
  expect(await fs.isDirectory('E:/new enemy/thư mục')).toBe(true);
});

test('keeps a byte order mark in the text, as reading a file as utf8 does', async () => {
  const bom = String.fromCharCode(0xfeff);
  const fs = new MemoryFs({ '/p/a.txt': bom + 'ab' });
  expect((await fs.readText('/p/a.txt')).length).toBe(3);
  await fs.writeText('/p/b.txt', bom + 'ab');
  expect(fs.text('/p/b.txt')).toBe(bom + 'ab'); expect([...fs.bytes('/p/b.txt').subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
});

test('listDir lists the files of one folder only: bare names, sorted, no folders', async () => {
  const fs = new MemoryFs({ '/p/b.atlas': 'x', '/p/a.atlas.txt': 'x', '/p/Z.png': 'x', '/p/sub/deep.atlas': 'x', '/pp/near.atlas': 'x' });
  await fs.mkdirp('/p/empty'); await fs.mkdirp('/q');
  expect(await fs.listDir('/p')).toEqual(['Z.png', 'a.atlas.txt', 'b.atlas']);
  expect(await fs.listDir('/p/')).toEqual(['Z.png', 'a.atlas.txt', 'b.atlas']);
  expect(await fs.listDir('/p/empty')).toEqual([]);
  expect(await fs.listDir('/p/sub')).toEqual(['deep.atlas']);
  await expect(fs.listDir('/p/nope')).rejects.toThrow('Directory not found: /p/nope');
  await expect(fs.listDir('/p/Z.png')).rejects.toThrow('Directory not found: /p/Z.png');
});
