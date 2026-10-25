import { expect, test } from 'vitest';
import { cosDeg, sinDeg, wrapDeg } from '../../src/core/math';
test('wrapDeg', () => {
  expect(wrapDeg(190)).toBe(-170); expect(wrapDeg(-190)).toBe(170);
  expect(wrapDeg(180)).toBe(-180); expect(wrapDeg(-180)).toBe(-180); expect(wrapDeg(540)).toBe(-180);
});
test('cosDeg', () => expect(cosDeg(90)).toBeCloseTo(0, 12));

// Beyond the brief: sinDeg, and wrapDeg away from the +-180 boundary.
test('cosDeg and sinDeg take degrees', () => {
  expect(cosDeg(0)).toBe(1); expect(sinDeg(0)).toBe(0);
  expect(cosDeg(60)).toBeCloseTo(0.5, 12); expect(sinDeg(30)).toBeCloseTo(0.5, 12);
  expect(sinDeg(90)).toBeCloseTo(1, 12); expect(cosDeg(180)).toBeCloseTo(-1, 12); expect(sinDeg(-90)).toBeCloseTo(-1, 12);
});
test('wrapDeg keeps in-range angles and folds whole turns', () => {
  expect(wrapDeg(0)).toBe(0); expect(wrapDeg(10)).toBe(10); expect(wrapDeg(-10)).toBe(-10);
  expect(wrapDeg(360)).toBe(0); expect(wrapDeg(-360)).toBe(0);
  expect(wrapDeg(750)).toBe(30); expect(wrapDeg(-750)).toBe(-30);
  expect(wrapDeg(190.5)).toBeCloseTo(-169.5, 12);
});
test('wrapDeg lands in [-180, 180) and differs from the input by whole turns', () => {
  for (let d = -1080; d <= 1080; d += 7.5) {
    const w = wrapDeg(d);
    expect(w).toBeGreaterThanOrEqual(-180);
    expect(w).toBeLessThan(180);
    expect(Number.isInteger((d - w) / 360)).toBe(true);
  }
});
