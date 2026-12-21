import { expect, test } from 'vitest';
import { roundNum, shortestFloat32 } from '../../src/io/numbers';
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

test('shortestFloat32 gives the short decimal a 32-bit float stands for', () => {
  expect(shortestFloat32(Math.fround(0.1))).toBe(0.1);
  expect(shortestFloat32(Math.fround(2.145))).toBe(2.145);
  expect(shortestFloat32(Math.fround(-33.3))).toBe(-33.3);
  expect(shortestFloat32(5)).toBe(5);
  expect(shortestFloat32(16777216)).toBe(16777216);
});
test('shortestFloat32 is read back as the same 32-bit float, which 6 decimals are not', () => {
  // 2.1450005 and 2.145 are two different floats; 6 decimals turn the first into the second
  for (const value of [2.1450005, 1.0000001, 0.9999999, -0.3333333, 0.1234567, 1e-7, 123456.79, 3.4e38, 1.4e-45]) {
    const float = Math.fround(value);
    expect(Math.fround(shortestFloat32(float))).toBe(float);
  }
  expect(shortestFloat32(Math.fround(2.1450005))).toBe(2.1450005);
  expect(shortestFloat32(Math.fround(1.0000001))).toBe(1.0000001);
});
test('shortestFloat32 never yields -0 and passes NaN and the infinities through', () => {
  expect(Object.is(shortestFloat32(-0), 0)).toBe(true);
  expect(Number.isNaN(shortestFloat32(NaN))).toBe(true);
  expect(shortestFloat32(Infinity)).toBe(Infinity);
  expect(shortestFloat32(-Infinity)).toBe(-Infinity);
});
