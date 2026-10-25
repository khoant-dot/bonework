import { expect, test } from 'vitest';
import { clipTransform, fitBounds, MAX_ZOOM, MIN_ZOOM, panBy, screenToWorld, worldToScreen, zoomAt } from '../../src/render/camera';

const v = { width: 200, height: 100 };

test('world <-> screen with y up', () => {
  const c = { x: 0, y: 0, zoom: 2 };
  expect(worldToScreen(c, v, 10, 5)).toEqual([120, 40]);
  expect(screenToWorld(c, v, 120, 40)).toEqual([10, 5]);
});

test('zoomAt keeps the point under the cursor and clamps', () => {
  const c = { x: 3, y: -4, zoom: 1.5 };
  const before = screenToWorld(c, v, 150, 30);
  const z = zoomAt(c, v, 150, 30, 2);
  const after = screenToWorld(z, v, 150, 30);
  expect(after[0]).toBeCloseTo(before[0], 9); expect(after[1]).toBeCloseTo(before[1], 9);
  expect(z.zoom).toBe(3);
  expect(zoomAt(c, v, 0, 0, 1e9).zoom).toBe(MAX_ZOOM);
  expect(zoomAt(c, v, 0, 0, 1e-9).zoom).toBe(MIN_ZOOM);
});

test('panBy moves opposite to the drag in world units', () => {
  expect(panBy({ x: 0, y: 0, zoom: 2 }, 10, 10)).toEqual({ x: -5, y: 5, zoom: 2 });
});

test('fitBounds centres and scales with margin; empty and huge bounds are safe', () => {
  expect(fitBounds({ x: -50, y: 0, width: 100, height: 200 }, { width: 400, height: 400 })).toEqual({ x: 0, y: 100, zoom: 1.8 });
  expect(fitBounds({ x: 7, y: 9, width: 0, height: 0 }, { width: 400, height: 400 })).toEqual({ x: 7, y: 9, zoom: 1 });
  expect(fitBounds({ x: 0, y: 0, width: 1e7, height: 1 }, { width: 400, height: 400 }).zoom).toBe(MIN_ZOOM);
});

test('clipTransform maps the viewport corners to clip space', () => {
  const t = clipTransform({ x: 10, y: 5, zoom: 2 }, v);
  const [sx, sy, tx, ty] = Array.from(t);
  const clip = (x: number, y: number) => [x * sx + tx, y * sy + ty];
  const near = (got: number[], want: number[]) => want.forEach((w, i) => expect(got[i]).toBeCloseTo(w, 6));
  near(clip(10, 5), [0, 0]);
  near(clip(10 + 50, 5 + 25), [1, 1]);
});
