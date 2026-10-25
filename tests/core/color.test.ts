import { expect, test } from 'vitest';
import { DEFAULT_BONE_COLOR, WHITE, formatColor, lerpColor, parseColor, sameColor } from '../../src/core/color';
test('parses 8-digit hex', () => expect(parseColor('ff000080')).toEqual({ r: 1, g: 0, b: 0, a: 128 / 255 }));
test('parses 6-digit hex as opaque', () => expect(parseColor('989898').a).toBe(1));
test('round-trips exactly', () => { for (const h of ['ff000080', '00000000', '12abefcd']) expect(formatColor(parseColor(h))).toBe(h); });
test('accepts uppercase, writes lowercase', () => expect(formatColor(parseColor('FF00AA80'))).toBe('ff00aa80'));
test('formats without alpha', () => expect(formatColor(parseColor('ff0000'), false)).toBe('ff0000'));
test('rejects bad input', () => expect(() => parseColor('zz')).toThrow("Invalid color 'zz'"));

// Beyond the brief: the other exported functions and the edge cases named in the Interfaces block.
test('round-trips every byte value on every channel', () => {
  for (let n = 0; n < 256; n++) {
    const h = n.toString(16).padStart(2, '0');
    expect(formatColor(parseColor(h + h + h + h))).toBe(h + h + h + h);
  }
});
test('writes channels in r, g, b, a order, rounding v*255', () => {
  expect(formatColor({ r: 1, g: 0, b: 0.5, a: 0.25 })).toBe('ff008040'); // 127.5 -> 128, 63.75 -> 64
});
test('clamps channels to 0..255 when formatting', () => {
  expect(formatColor({ r: 2, g: -1, b: 1.0001, a: -0.0001 })).toBe('ff00ff00');
});
test('rejects malformed colors and names the offending text', () => {
  for (const bad of ['', 'fff', 'ff00ff0', 'ff00ff00ff', '#ff0000', 'gg0000', ' ff0000', 'ff0000\n'])
    expect(() => parseColor(bad)).toThrow(`Invalid color '${bad}'`);
});
test('WHITE and DEFAULT_BONE_COLOR', () => {
  expect(formatColor(WHITE)).toBe('ffffffff');
  expect(formatColor(DEFAULT_BONE_COLOR)).toBe('989898ff');
});
test('sameColor compares by the written hex', () => {
  expect(sameColor(parseColor('ff000080'), parseColor('FF000080'))).toBe(true);
  expect(sameColor(parseColor('ff000080'), { r: 1, g: 0, b: 0, a: 0.5 })).toBe(true); // 0.5*255 = 127.5 rounds to 128
  expect(sameColor(parseColor('ff000080'), parseColor('ff000081'))).toBe(false);
  expect(sameColor(parseColor('ff0000'), parseColor('ff0000fe'))).toBe(false); // alpha counts
});
test('lerpColor interpolates every channel, endpoints included', () => {
  const a = parseColor('ff000000'), b = parseColor('0000ffff');
  expect(lerpColor(a, b, 0.5)).toEqual({ r: 0.5, g: 0, b: 0.5, a: 0.5 });
  expect(lerpColor(a, b, 0)).toEqual(a);
  expect(lerpColor(a, b, 1)).toEqual(b);
});
test('lerpColor returns a new object', () => {
  const a = parseColor('ff000000'), b = parseColor('0000ffff');
  expect(lerpColor(a, b, 0)).not.toBe(a);
  expect(lerpColor(a, b, 1)).not.toBe(b);
});
