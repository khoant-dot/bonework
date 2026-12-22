import { expect, test } from 'vitest';
import { neighbourKeyTime } from '../../src/ui/key-step';

const times = [1, 0, 0.5, 0.5, 1 / 3];

test('the nearest key on each side of a time between keys', () => {
  expect(neighbourKeyTime(times, 0.4, 1)).toBe(0.5);
  expect(neighbourKeyTime(times, 0.4, -1)).toBe(1 / 3);
});

test('a key under the playhead is skipped, also when the time is a rounding error away from it', () => {
  expect(neighbourKeyTime(times, 0.5, 1)).toBe(1);
  expect(neighbourKeyTime(times, 0.5, -1)).toBe(1 / 3);
  expect(neighbourKeyTime(times, 10 / 30, 1)).toBe(0.5);
  expect(neighbourKeyTime(times, 0.5 + 1e-9, -1)).toBe(1 / 3);
});

test('no key on that side', () => {
  expect(neighbourKeyTime(times, 1, 1)).toBeNull();
  expect(neighbourKeyTime(times, 0, -1)).toBeNull();
  expect(neighbourKeyTime([], 0.5, 1)).toBeNull();
});
