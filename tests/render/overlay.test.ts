import { expect, test } from 'vitest';
import { boneOutline, gridLines } from '../../src/render/overlay';

const v = { width: 200, height: 200 }, cam = { x: 0, y: 0, zoom: 1 };
const ID = { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 };

test('bone outline is a diamond from origin to tip', () => {
  expect(boneOutline(ID, 100, cam, v)).toEqual([[100, 100], [115, 95], [200, 100], [115, 105]]);
  expect(boneOutline(ID, 0, cam, v)).toBeNull();
  const short = boneOutline(ID, 10, cam, v)!;
  expect(short[1]).toEqual([101.5, 98.5]);
});

test('bone outline follows the bone direction and zoom', () => {
  const up = { a: 0, b: -1, c: 1, d: 0, worldX: 0, worldY: 0 };     // rotated 90°: local x points up
  const o = boneOutline(up, 50, { x: 0, y: 0, zoom: 2 }, v)!;
  expect(o[0]).toEqual([100, 100]); expect(o[2]).toEqual([100, 0]);  // 50 units × zoom 2 = 100 px up
  expect(o[1][1]).toBeCloseTo(85, 9); expect(Math.abs(o[1][0] - 100)).toBeCloseTo(5, 9);
});

test('grid step snaps to 1, 2 or 5 times a power of ten', () => {
  expect(gridLines({ x: 0, y: 0, zoom: 1 }, v).step).toBe(50);
  expect(gridLines({ x: 0, y: 0, zoom: 3 }, v).step).toBe(20);
  expect(gridLines({ x: 0, y: 0, zoom: 0.01 }, v).step).toBe(5000);
  const g = gridLines({ x: 0, y: 0, zoom: 1 }, v);
  expect(g.x).toContain(100); expect(g.y).toContain(100);
  expect(g.x.every(px => px >= 0 && px <= 200)).toBe(true);
});
