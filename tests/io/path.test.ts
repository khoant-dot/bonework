import { expect, test } from 'vitest';
import { basenamePath, dirnamePath, isAbsolutePath, joinPath, resolvePath, toPosix } from '../../src/io/path';

test('paths', () => {
  expect(toPosix('E:\\new enemy\\a.json')).toBe('E:/new enemy/a.json');
  expect(joinPath('E:/a', '../b')).toBe('E:/b'); expect(joinPath('/a/b', './c/')).toBe('/a/b/c');
  expect(resolvePath('E:/x/y', './images/')).toBe('E:/x/y/images'); expect(resolvePath('E:/x', 'C:/Users/Khoa/img')).toBe('C:/Users/Khoa/img');
  expect(isAbsolutePath('C:\\Users')).toBe(true); expect(isAbsolutePath('images')).toBe(false);
  expect(dirnamePath('E:/a/b.json')).toBe('E:/a'); expect(basenamePath('E:/a/thư mục/b.json', '.json')).toBe('b');
});

test('joinPath merges ., .. and repeated slashes, and keeps the root', () => {
  expect(joinPath('/a//b', '.', 'c', '..', 'd')).toBe('/a/b/d');
  expect(joinPath('E:/a', 'b', '..', '..', 'c')).toBe('E:/c');
  expect(joinPath('E:\\new enemy', 'thư mục\\x.json')).toBe('E:/new enemy/thư mục/x.json');
  expect(joinPath('/', 'a')).toBe('/a');
  expect(joinPath('E:', 'a')).toBe('E:/a');
  expect(joinPath('/a', '', 'b')).toBe('/a/b');
  expect(joinPath('/')).toBe('/'); expect(joinPath('E:/')).toBe('E:/');
});

test('joinPath cannot climb above the root, but a relative path keeps its leading ..', () => {
  expect(joinPath('/a', '../../..', 'b')).toBe('/b');
  expect(joinPath('E:/a', '../../b')).toBe('E:/b');
  expect(joinPath('a', '../../b')).toBe('../b');
  expect(joinPath('a', '..')).toBe('.');
  expect(joinPath()).toBe('.'); expect(joinPath('', './')).toBe('.');
});

test('dirnamePath', () => {
  expect(dirnamePath('E:/a')).toBe('E:/'); expect(dirnamePath('E:/')).toBe('E:/');
  expect(dirnamePath('/a')).toBe('/'); expect(dirnamePath('/')).toBe('/');
  expect(dirnamePath('a')).toBe('.'); expect(dirnamePath('a/b/')).toBe('a');
  expect(dirnamePath('E:\\new enemy\\a.json')).toBe('E:/new enemy');
  expect(dirnamePath('/p/./x//y.json')).toBe('/p/x');
});

test('basenamePath', () => {
  expect(basenamePath('/a/b.json')).toBe('b.json'); expect(basenamePath('/a/b.json', '.json')).toBe('b');
  expect(basenamePath('/a/b.json', '.atlas')).toBe('b.json'); expect(basenamePath('/a/.json', '.json')).toBe('.json');
  expect(basenamePath('/a/b/')).toBe('b'); expect(basenamePath('b.atlas.txt', '.atlas.txt')).toBe('b');
  expect(basenamePath('E:\\new enemy\\Quái vật.json', '.json')).toBe('Quái vật');
  expect(basenamePath('/')).toBe(''); expect(basenamePath('E:/')).toBe('');
});

test('isAbsolutePath and resolvePath', () => {
  expect(isAbsolutePath('/x')).toBe(true); expect(isAbsolutePath('E:/x')).toBe(true); expect(isAbsolutePath('E:\\x')).toBe(true);
  expect(isAbsolutePath('')).toBe(false); expect(isAbsolutePath('./x')).toBe(false); expect(isAbsolutePath('..')).toBe(false);
  expect(isAbsolutePath('E:x')).toBe(false);
  expect(resolvePath('/p', '/q/r')).toBe('/q/r'); expect(resolvePath('E:/x', 'C:\\Users\\Khoa\\img\\')).toBe('C:/Users/Khoa/img');
  expect(resolvePath('/p/q', '../images')).toBe('/p/images'); expect(resolvePath('/p', '.')).toBe('/p');
});
