import { expect, test } from 'vitest';
import { roundNum } from '../../src/io/numbers';
test('roundNum', () => {
  expect(roundNum(0.1 + 0.2)).toBe(0.3); expect(roundNum(1.23456789)).toBe(1.234568);
  expect(roundNum(0.17422)).toBe(0.17422); expect(Object.is(roundNum(-1e-9), 0)).toBe(true);
});

// Beyond the brief: negatives, ties, -0 and magnitudes beyond 6-decimal resolution.
test('roundNum keeps integers and short decimals as they are', () => {
  expect(roundNum(5)).toBe(5); expect(roundNum(-5)).toBe(-5);
  expect(roundNum(0.5)).toBe(0.5); expect(roundNum(-12.25)).toBe(-12.25);
});
test('roundNum rounds negatives the same way as positives', () => {
  expect(roundNum(-1.23456789)).toBe(-1.234568);
  // 0.0078125 = 2^-7 is an exact tie at the 7th decimal; both signs round away from zero
  expect(roundNum(0.0078125)).toBe(0.007813);
  expect(roundNum(-0.0078125)).toBe(-0.007813);
});
test('roundNum never yields -0', () => {
  expect(Object.is(roundNum(-0), 0)).toBe(true);
  expect(Object.is(roundNum(-4e-7), 0)).toBe(true);
  expect(roundNum(6e-7)).toBe(0.000001);
});
test('roundNum does not disturb magnitudes beyond 6-decimal resolution', () => {
  for (const v of [1e15 + 0.5, 123456789012.345678, 1e21, -1e21, Number.MAX_VALUE]) expect(roundNum(v)).toBe(v);
});
test('roundNum passes NaN and the infinities through', () => {
  expect(Number.isNaN(roundNum(NaN))).toBe(true);
  expect(roundNum(Infinity)).toBe(Infinity);
  expect(roundNum(-Infinity)).toBe(-Infinity);
});
