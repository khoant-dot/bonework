import { afterEach, expect, test, vi } from 'vitest';
import { newId } from '../../src/core/ids';

// Not in the brief's file list: newId is in the Interfaces block, so it gets a test.
afterEach(() => vi.restoreAllMocks());

const counterOf = (id: string, prefix: string) => parseInt(id.slice(prefix.length, -6), 36);

test('newId is prefix + base36 counter + 6 base36 characters', () => {
  const id = newId('bone_');
  expect(id.startsWith('bone_')).toBe(true);
  expect(id.slice('bone_'.length, -6)).toMatch(/^[0-9a-z]+$/);
  expect(id.slice(-6)).toMatch(/^[0-9a-z]{6}$/);
});
test('the counter part goes up by one per call', () => {
  const a = newId('s'), b = newId('s');
  expect(counterOf(b, 's') - counterOf(a, 's')).toBe(1);
});
test('the random part is 6 base36 characters taken from Math.random', () => {
  const random = vi.spyOn(Math, 'random');
  random.mockReturnValue(0);
  expect(newId('a').endsWith('000000')).toBe(true);
  random.mockReturnValue(0.9999999999);
  expect(newId('a').endsWith('zzzzzz')).toBe(true);
});
test('ids stay unique even if Math.random is constant', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const ids = new Set(Array.from({ length: 2000 }, () => newId('s')));
  expect(ids.size).toBe(2000);
});
test('ids are unique across many real calls', () => {
  const ids = new Set(Array.from({ length: 20000 }, () => newId('b')));
  expect(ids.size).toBe(20000);
});
