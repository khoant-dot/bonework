import type { BoneWorld } from '../core/pose';
import { worldToScreen, type Camera, type Viewport } from './camera';

export interface TranslationGizmo {
  origin: [number, number];
  screen: [number, number];
  x: [number, number];
  y: [number, number];
}

export function translationGizmo(world: BoneWorld, parent: BoneWorld | undefined, axes: 'local' | 'parent' | 'world',
  camera: Camera, size: Viewport): TranslationGizmo {
  const basis = axes === 'local' ? world : axes === 'parent' ? parent : undefined;
  const unit = (x: number, y: number, fallback: [number, number]): [number, number] => {
    const length = Math.hypot(x, y); return length > 1e-10 ? [x / length, y / length] : fallback;
  };
  return { origin: [world.worldX, world.worldY], screen: worldToScreen(camera, size, world.worldX, world.worldY),
    x: unit(basis?.a ?? 1, basis?.c ?? 0, [1, 0]), y: unit(basis?.b ?? 0, basis?.d ?? 1, [0, 1]) };
}

/** Project a screen drag onto the chosen displayed world-space axis. */
export function dragGizmo(gizmo: TranslationGizmo, axis: 'x' | 'y' | 'free', dx: number, dy: number, zoom: number): [number, number] {
  if (axis === 'free') return [gizmo.origin[0] + dx / zoom, gizmo.origin[1] - dy / zoom];
  const direction = gizmo[axis], distance = (dx * direction[0] - dy * direction[1]) / zoom;
  return [gizmo.origin[0] + direction[0] * distance, gizmo.origin[1] + direction[1] * distance];
}
