import { expect, test } from 'vitest';
import { curvePercent } from '../../src/core/curve';
import { LINEAR, STEPPED, type Curve } from '../../src/core/model';
const ease: Curve = { type: 'bezier', cx1: 0.25, cy1: 0, cx2: 0.75, cy2: 1 };
test('linear and stepped', () => { expect(curvePercent(LINEAR, 0.3)).toBe(0.3); expect(curvePercent(STEPPED, 0.99)).toBe(0); });
test('bezier endpoints and clamping', () => {
  expect(curvePercent(ease, 0)).toBe(0); expect(curvePercent(ease, 1)).toBe(1);
  expect(curvePercent(ease, -0.1)).toBe(0); expect(curvePercent(ease, 1.2)).toBe(1);
});
test('bezier uses 10 samples with linear interpolation', () => {
  expect(curvePercent(ease, 0.5)).toBeCloseTo(0.5, 9);     // P(0.5) = (0.5, 0.5)
  expect(curvePercent(ease, 0.279)).toBeCloseTo(0.216, 9); // P(0.3) = (0.279, 0.216)
  expect(curvePercent(ease, 0.959)).toBeCloseTo(0.986, 9); // giữa P(0.9) = (0.918, 0.972) và (1, 1)
});

// Beyond the brief: linear and stepped clamp t to [0, 1] first, as the bezier path does.
test('linear clamps t to [0, 1]', () => {
  expect(curvePercent(LINEAR, -0.5)).toBe(0); expect(curvePercent(LINEAR, 1.5)).toBe(1);
  expect(curvePercent(STEPPED, 1)).toBe(0);
});
