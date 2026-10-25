/**
 * Editor overlay drawn with Canvas 2D on top of the WebGL view: grid, world axes and bones.
 * Geometry is computed in CSS pixels by pure functions; drawOverlay only paints.
 */
import { formatColor } from '../core/color';
import type { SkeletonDoc } from '../core/model';
import { transformPoint, type BoneWorld, type Pose } from '../core/pose';
import { screenToWorld, worldToScreen, type Camera, type Viewport } from './camera';

export const BONE_HALF_WIDTH_PX = 5;

type Point = [number, number];

/** [origin, side 1, tip, side 2] in screen pixels, or null for a bone with no length on screen. */
export function boneOutline(w: BoneWorld, length: number, c: Camera, v: Viewport): Point[] | null {
  if (length === 0) return null;
  const o = worldToScreen(c, v, w.worldX, w.worldY);
  const [tx, ty] = transformPoint(w, length, 0);
  const t = worldToScreen(c, v, tx, ty);
  const dx = t[0] - o[0], dy = t[1] - o[1];
  const lenPx = Math.hypot(dx, dy);
  if (lenPx === 0) return null;
  const ux = dx / lenPx, uy = dy / lenPx;
  const half = Math.min(BONE_HALF_WIDTH_PX, 0.15 * lenPx);
  const px = o[0] + ux * 0.15 * lenPx, py = o[1] + uy * 0.15 * lenPx;
  return [o, [px + uy * half, py - ux * half], t, [px - uy * half, py + ux * half]];
}

/** Grid line positions on screen, with the world step: 1, 2 or 5 × 10^k, at least `targetSpacingPx` apart. */
export function gridLines(c: Camera, v: Viewport, targetSpacingPx = 50): { x: number[]; y: number[]; step: number } {
  const raw = targetSpacingPx / c.zoom;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 5, 10].map(m => m * p).find(s => s >= raw) ?? 10 * p;
  const [minX, maxY] = screenToWorld(c, v, 0, 0);
  const [maxX, minY] = screenToWorld(c, v, v.width, v.height);
  const x: number[] = [], y: number[] = [];
  for (let wx = Math.ceil(minX / step) * step; wx <= maxX; wx += step) x.push(worldToScreen(c, v, wx, 0)[0]);
  for (let wy = Math.ceil(minY / step) * step; wy <= maxY; wy += step) y.push(worldToScreen(c, v, 0, wy)[1]);
  return { x, y, step };
}

export interface OverlayOptions {
  showBones: boolean;
  showGrid: boolean;
  selectedBone: number | null;
}

/** Paints the overlay. `ctx` is expected to be scaled so that one unit is one CSS pixel. */
export function drawOverlay(ctx: CanvasRenderingContext2D, doc: SkeletonDoc, pose: Pose, c: Camera, v: Viewport, o: OverlayOptions): void {
  ctx.clearRect(0, 0, v.width, v.height);
  if (o.showGrid) {
    const g = gridLines(c, v);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const px of g.x) { ctx.moveTo(Math.round(px) + 0.5, 0); ctx.lineTo(Math.round(px) + 0.5, v.height); }
    for (const py of g.y) { ctx.moveTo(0, Math.round(py) + 0.5); ctx.lineTo(v.width, Math.round(py) + 0.5); }
    ctx.stroke();
    const [ox, oy] = worldToScreen(c, v, 0, 0);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.moveTo(Math.round(ox) + 0.5, 0); ctx.lineTo(Math.round(ox) + 0.5, v.height);
    ctx.moveTo(0, Math.round(oy) + 0.5); ctx.lineTo(v.width, Math.round(oy) + 0.5);
    ctx.stroke();
  }
  if (!o.showBones) return;
  doc.bones.forEach((bone, i) => {
    const w = pose.world[i];
    if (!w) return;
    const selected = o.selectedBone === i;
    const outline = boneOutline(w, bone.length, c, v);
    if (outline) {
      ctx.beginPath();
      ctx.moveTo(outline[0][0], outline[0][1]);
      for (let k = 1; k < outline.length; k++) ctx.lineTo(outline[k][0], outline[k][1]);
      ctx.closePath();
      ctx.fillStyle = `#${formatColor({ ...bone.color, a: 0.35 })}`;
      ctx.fill();
      ctx.strokeStyle = selected ? '#4fc3f7' : '#e0e0e0';
      ctx.lineWidth = selected ? 2 : 1;
      ctx.stroke();
    }
    const [jx, jy] = worldToScreen(c, v, w.worldX, w.worldY);
    ctx.beginPath();
    ctx.arc(jx, jy, 3, 0, Math.PI * 2);
    ctx.fillStyle = selected ? '#4fc3f7' : '#e0e0e0';
    ctx.fill();
  });
}
