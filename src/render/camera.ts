/**
 * 2D view camera. World space is y-up; screen space is CSS pixels, y-down. The renderer alone
 * multiplies by devicePixelRatio, so everything here stays in CSS pixels.
 */
import type { Bounds } from '../core/bounds';

export interface Camera {
  /** World point at the centre of the view. */
  x: number;
  y: number;
  /** Screen pixels per world unit. */
  zoom: number;
}

export interface Viewport {
  width: number;
  height: number;
}

export const MIN_ZOOM = 0.01;
export const MAX_ZOOM = 100;

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export function worldToScreen(c: Camera, v: Viewport, x: number, y: number): [number, number] {
  return [v.width / 2 + (x - c.x) * c.zoom, v.height / 2 - (y - c.y) * c.zoom];
}

export function screenToWorld(c: Camera, v: Viewport, sx: number, sy: number): [number, number] {
  return [c.x + (sx - v.width / 2) / c.zoom, c.y - (sy - v.height / 2) / c.zoom];
}

/** Zooms by `factor`, keeping the world point under (sx, sy) where it is. */
export function zoomAt(c: Camera, v: Viewport, sx: number, sy: number, factor: number): Camera {
  const [wx, wy] = screenToWorld(c, v, sx, sy);
  const zoom = clampZoom(c.zoom * factor);
  return { zoom, x: wx - (sx - v.width / 2) / zoom, y: wy + (sy - v.height / 2) / zoom };
}

/** Moves the view so the content follows a drag of (dx, dy) screen pixels. */
export function panBy(c: Camera, dxScreen: number, dyScreen: number): Camera {
  return { zoom: c.zoom, x: c.x - dxScreen / c.zoom, y: c.y + dyScreen / c.zoom };
}

/** Centres `b` in the viewport with `margin` (a fraction of the view) left free around it. */
export function fitBounds(b: Bounds, v: Viewport, margin = 0.1): Camera {
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  const fits = [b.width > 0 ? v.width / b.width : Infinity, b.height > 0 ? v.height / b.height : Infinity];
  const best = Math.min(...fits);
  const zoom = Number.isFinite(best) ? clampZoom(best * (1 - margin)) : 1;
  return { x, y, zoom };
}

/** [sx, sy, tx, ty] such that clip = (x·sx + tx, y·sy + ty). */
export function clipTransform(c: Camera, v: Viewport): Float32Array {
  const sx = (2 * c.zoom) / v.width;
  const sy = (2 * c.zoom) / v.height;
  return new Float32Array([sx, sy, -c.x * sx, -c.y * sy]);
}
