/**
 * Editor overlay drawn with Canvas 2D on top of the WebGL view: grid, world axes and bones.
 * Geometry is computed in CSS pixels by pure functions; drawOverlay only paints.
 */
import type { SkeletonDoc } from '../core/model';
import type { PosedPath } from '../core/path-constraint';
import { transformPoint, type BoneWorld, type Pose } from '../core/pose';
import { screenToWorld, worldToScreen, type Camera, type Viewport } from './camera';
import { heatColor } from './weight-colors';
import { boneDisplayColor } from './bone-colors';

export const BONE_HALF_WIDTH_PX = 8;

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

/** Pick the nearest visible bone in screen pixels; later bones win equal-distance ties. */
export function boneAt(doc: SkeletonDoc, pose: Pose, c: Camera, v: Viewport, sx: number, sy: number, radius = 10,
  quiet?: ReadonlySet<number>): number | null {
  let best: number | null = null;
  let bestDistance = radius;
  doc.bones.forEach((bone, i) => {
    const w = pose.world[i];
    if (!w || !pose.activeBones[i] || quiet?.has(i)) return;
    const [ox, oy] = worldToScreen(c, v, w.worldX, w.worldY);
    const [tx, ty] = transformPoint(w, bone.length, 0);
    const [ex, ey] = worldToScreen(c, v, tx, ty);
    const dx = ex - ox, dy = ey - oy;
    const t = dx * dx + dy * dy > 0 ? Math.min(1, Math.max(0, ((sx - ox) * dx + (sy - oy) * dy) / (dx * dx + dy * dy))) : 0;
    const d = Math.hypot(sx - (ox + t * dx), sy - (oy + t * dy));
    if (d <= bestDistance) { best = i; bestDistance = d; }
  });
  return best;
}

/** A cubic path as short straight pieces on screen, close enough to draw and to click. */
function screenCurve(points: readonly (readonly [number, number])[], c: Camera, v: Viewport, steps = 24): Point[] {
  const screen = points.map(([x, y]) => worldToScreen(c, v, x, y)), line: Point[] = screen.slice(0, 1);
  for (let i = 0; i + 3 < screen.length; i += 3) for (let step = 1; step <= steps; step++) {
    const t = step / steps, u = 1 - t;
    line.push([0, 1].map(axis => u ** 3 * screen[i][axis] + 3 * u * u * t * screen[i + 1][axis]
      + 3 * u * t * t * screen[i + 2][axis] + t ** 3 * screen[i + 3][axis]) as Point);
  }
  return line;
}

/** The slot of the path whose curve is closest to a screen point, within `radius` pixels. */
export function pathAt(paths: readonly PosedPath[], c: Camera, v: Viewport, sx: number, sy: number, radius = 6): string | null {
  let best: string | null = null, bestDistance = radius;
  for (const path of paths) {
    const line = screenCurve(path.points, c, v);
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1], dx = line[i][0] - ax, dy = line[i][1] - ay, square = dx * dx + dy * dy;
      const t = square > 0 ? Math.min(1, Math.max(0, ((sx - ax) * dx + (sy - ay) * dy) / square)) : 0;
      const d = Math.hypot(sx - ax - t * dx, sy - ay - t * dy);
      if (d <= bestDistance) { best = path.slotId; bestDistance = d; }
    }
  }
  return best;
}

/** Draw the curves of the paths over bones and images, each with a dark edge to stand out and a dot where it begins. */
export function drawPathLines(ctx: CanvasRenderingContext2D, paths: readonly PosedPath[], c: Camera, v: Viewport, selectedSlotId: string | null): void {
  ctx.save();
  for (const path of paths) {
    const line = screenCurve(path.points, c, v), selected = path.slotId === selectedSlotId;
    ctx.beginPath(); ctx.moveTo(...line[0]);
    for (const point of line.slice(1)) ctx.lineTo(...point);
    ctx.strokeStyle = '#1b2425cc'; ctx.lineWidth = selected ? 5.5 : 4.5; ctx.stroke();
    ctx.strokeStyle = ctx.fillStyle = selected ? '#a8f1f2' : '#54c9cb'; ctx.lineWidth = selected ? 2.5 : 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(...line[0], 4.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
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

export interface GhostBoneLayer {
  pose: Pose;
  color: string;
  alpha: number;
}

export interface OverlayOptions {
  showBones: boolean;
  showGrid: boolean;
  selectedBone: number | null;
  selectedBones?: readonly number[];
  ghosts?: readonly GhostBoneLayer[];
  ghostBoneIds?: ReadonlySet<string>;
  /** Bones that are drawn only while they are selected, and that a click does not pick: the bones of particles. */
  quietBones?: ReadonlySet<number>;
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
  if (o.ghosts?.length) {
    ctx.save();
    for (const ghost of o.ghosts) {
      ctx.globalAlpha = Math.max(0.08, Math.min(0.85, ghost.alpha));
      ctx.strokeStyle = ghost.color;
      ctx.fillStyle = ghost.color;
      ctx.lineWidth = 1.25;
      doc.bones.forEach((bone, i) => {
        if (o.ghostBoneIds && !o.ghostBoneIds.has(bone.id)) return;
        const w = ghost.pose.world[i];
        if (!w || !ghost.pose.activeBones[i]) return;
        const outline = boneOutline(w, bone.length, c, v);
        if (outline) {
          const [origin, , tip] = outline;
          const dx = tip[0] - origin[0], dy = tip[1] - origin[1];
          const length = Math.hypot(dx, dy);
          const nx = -dy / length, ny = dx / length;
          const base = Math.min(10, length * 0.25), half = Math.min(7, length * 0.18);
          ctx.beginPath();
          ctx.moveTo(origin[0] + dx / length * base + nx * half, origin[1] + dy / length * base + ny * half);
          ctx.lineTo(tip[0], tip[1]);
          ctx.lineTo(origin[0] + dx / length * base - nx * half, origin[1] + dy / length * base - ny * half);
          ctx.closePath();
          ctx.save();
          ctx.globalAlpha *= 0.35;
          ctx.fill();
          ctx.restore();
          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.restore();
        }
        const [jx, jy] = worldToScreen(c, v, w.worldX, w.worldY);
        ctx.beginPath();
        ctx.arc(jx, jy, 4.5, 0, Math.PI * 2);
        ctx.stroke();
      });
    }
    ctx.restore();
  }
  if (!o.showBones) return;
  const selectedSet = o.selectedBones?.length ? new Set(o.selectedBones) : null;
  doc.bones.forEach((bone, i) => {
    const w = pose.world[i];
    if (!w || !pose.activeBones[i]) return;
    const tint = boneDisplayColor(bone,i);
    const selected = o.selectedBone === i || (selectedSet !== null && selectedSet.has(i));
    if (!selected && o.quietBones?.has(i)) return;
    const outline = boneOutline(w, bone.length, c, v);
    if (outline) {
      const [origin, , tip] = outline;
      const dx = tip[0] - origin[0], dy = tip[1] - origin[1];
      const length = Math.hypot(dx, dy);
      const nx = -dy / length, ny = dx / length;
      const base = Math.min(10, length * 0.25), half = Math.min(8, length * 0.2);
      ctx.beginPath();
      ctx.moveTo(origin[0] + dx / length * base + nx * half, origin[1] + dy / length * base + ny * half);
      ctx.lineTo(tip[0] - dx / length * Math.min(7, length * 0.1), tip[1] - dy / length * Math.min(7, length * 0.1));
      ctx.lineTo(origin[0] + dx / length * base - nx * half, origin[1] + dy / length * base - ny * half);
      ctx.closePath();
      ctx.fillStyle = selected ? '#ffffff55' : `${tint}55`;
      ctx.fill();
      ctx.strokeStyle = selected ? '#ffffff' : tint;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath(); ctx.arc(tip[0], tip[1], 6.5, 0, Math.PI * 2); ctx.stroke();
    }
    const [jx, jy] = worldToScreen(c, v, w.worldX, w.worldY);
    ctx.beginPath();
    ctx.arc(jx, jy, selected ? 10 : 8, 0, Math.PI * 2);
    ctx.strokeStyle = selected ? '#ffffff' : tint; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(jx, jy, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = selected ? '#ffffff' : tint;
    ctx.fill();
  });
}

/**
 * Draw a mesh's triangles and vertices. With `weights` (one bone's weight per vertex) the triangles are filled
 * with a heat map, as Spine's weights view does. Outline (hull) edges are drawn brighter than interior edges.
 */
export function drawMeshOverlay(ctx: CanvasRenderingContext2D, world: ArrayLike<number>, triangles: readonly number[], c: Camera, v: Viewport,
  selected: number | null, weights?: readonly number[], hull = 0): void {
  const points: Point[] = [];
  for (let i = 0; i < world.length; i += 2) points.push(worldToScreen(c, v, world[i], world[i + 1]));
  const tri = (i: number) => [points[triangles[i]], points[triangles[i + 1]], points[triangles[i + 2]]] as const;
  if (weights) for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, d] = tri(i);
    if (!a || !b || !d) continue;
    const average = ((weights[triangles[i]] ?? 0) + (weights[triangles[i + 1]] ?? 0) + (weights[triangles[i + 2]] ?? 0)) / 3;
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.lineTo(...d); ctx.closePath();
    ctx.fillStyle = heatColor(average, 0.5); ctx.fill();
  }
  ctx.strokeStyle = weights ? '#ffffff55' : '#f7c56088';
  ctx.lineWidth = 1;
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, d] = tri(i);
    if (!a || !b || !d) continue;
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.lineTo(...d); ctx.closePath(); ctx.stroke();
  }
  if (hull >= 3 && points.length >= hull) {
    ctx.strokeStyle = weights ? '#ffffffaa' : '#f7c560'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(...points[0]);
    for (let i = 1; i < hull; i++) ctx.lineTo(...points[i]);
    ctx.closePath(); ctx.stroke();
  }
  ctx.lineWidth = 1;
  points.forEach(([x, y], index) => {
    ctx.beginPath(); ctx.arc(x, y, index === selected ? 6 : index < hull || !hull ? 4 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = index === selected ? '#ffffff' : weights ? heatColor(weights[index] ?? 0) : index < hull || !hull ? '#f7c560' : '#c9a24a';
    ctx.fill();
    ctx.strokeStyle = '#303030'; ctx.stroke();
  });
}

/** Draw cubic path knots and handles in world space. */
export function drawPolygonOverlay(ctx: CanvasRenderingContext2D, world: ArrayLike<number>, c: Camera, v: Viewport, selected: number | null): void {
  const points: Point[] = [];
  for (let i = 0; i + 1 < world.length; i += 2) points.push(worldToScreen(c, v, world[i], world[i + 1]));
  if (points.length < 3) return;
  ctx.strokeStyle = '#f7c560'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.closePath(); ctx.stroke();
  points.forEach(([x, y], index) => { ctx.beginPath(); ctx.arc(x, y, selected === index ? 6 : 4, 0, Math.PI * 2);
    ctx.fillStyle = selected === index ? '#fff' : '#f7c560'; ctx.fill(); });
}

export function drawPathOverlay(ctx: CanvasRenderingContext2D, world: ArrayLike<number>, closed: boolean,
  c: Camera, v: Viewport, selected: number | null, paintWeights?: readonly number[]): void {
  const points: Point[] = [];
  for (let i = 0; i + 1 < world.length; i += 2) points.push(worldToScreen(c, v, world[i], world[i + 1]));
  if (points.length < 6) return;
  const count = points.length;
  const ordered = Array.from({ length: closed ? count + 1 : count - 2 }, (_, i) => points[(i + 1) % count]);
  ctx.strokeStyle = '#54c9cb'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(...ordered[0]);
  for (let i = 0; i + 3 < ordered.length; i += 3) {
    ctx.bezierCurveTo(...ordered[i + 1], ...ordered[i + 2], ...ordered[i + 3]);
  }
  ctx.stroke();
  ctx.strokeStyle = '#779597'; ctx.lineWidth = 1;
  for (let i = 0; i + 3 < ordered.length; i += 3) {
    ctx.beginPath(); ctx.moveTo(...ordered[i]); ctx.lineTo(...ordered[i + 1]);
    ctx.moveTo(...ordered[i + 2]); ctx.lineTo(...ordered[i + 3]); ctx.stroke();
  }
  points.forEach(([x, y], index) => {
    if (!closed && (index === 0 || index === count - 1)) return;
    const knot = index % 3 === 1;
    ctx.beginPath(); ctx.arc(x, y, index === selected ? 6 : knot ? 5 : 3.5, 0, Math.PI * 2);
    const weight = paintWeights?.[index];
    ctx.fillStyle = weight !== undefined ? `rgb(${Math.round(75 + 180 * weight)}, ${Math.round(200 - 130 * weight)}, ${Math.round(205 - 140 * weight)})`
      : index === selected ? '#ffffff' : knot ? '#54c9cb' : '#aacacb'; ctx.fill();
    ctx.strokeStyle = '#303030'; ctx.stroke();
  });
}
