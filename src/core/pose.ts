import type { RGBA } from './color';
import { getIndex } from './lookup';
import { cosDeg, sinDeg } from './math';
import type { DeformContext } from './deform';
import type { SkeletonDoc, Skin, TransformMode } from './model';
import { activeBoneFlags } from './skin-activation';

export interface LocalTransform { x: number; y: number; rotation: number; scaleX: number; scaleY: number; shearX: number; shearY: number }
/** Affine matrix [a b; c d] plus translation, bone space to world space. */
export interface BoneWorld { a: number; b: number; c: number; d: number; worldX: number; worldY: number }
export interface SlotState { color: RGBA; darkColor: RGBA | null; attachmentKey: string | null }
/** Every array matches the doc's array index for the same thing; `drawOrder` lists slot indices back to front. */
export interface Pose { locals: LocalTransform[]; world: BoneWorld[]; slots: SlotState[]; drawOrder: number[]; activeBones: boolean[];
  deformContext?: DeformContext }

/** A copy of the doc's setup values. World transforms are all 0 until `updateWorldTransforms` runs. */
export function createSetupPose(doc: SkeletonDoc, skin: Skin | null = doc.skins[0] ?? null): Pose {
  return {
    activeBones: activeBoneFlags(doc, skin),
    locals: doc.bones.map(b => ({ x: b.x, y: b.y, rotation: b.rotation, scaleX: b.scaleX, scaleY: b.scaleY, shearX: b.shearX, shearY: b.shearY })),
    world: doc.bones.map(() => ({ a: 0, b: 0, c: 0, d: 0, worldX: 0, worldY: 0 })),
    slots: doc.slots.map(s => ({ color: { r: s.color.r, g: s.color.g, b: s.color.b, a: s.color.a },
      darkColor: s.darkColor ? { r: s.darkColor.r, g: s.darkColor.g, b: s.darkColor.b, a: 1 } : null,
      attachmentKey: s.attachmentName })),
    drawOrder: doc.slots.map((_, i) => i),
  };
}

/**
 * Fills `pose.world` from `pose.locals`, in place (spec section 4.1). Bones are visited in array order, which
 * lists a parent before its children.
 */
function computeWorld(l: LocalTransform, w: BoneWorld, p: BoneWorld | undefined, mode: TransformMode): void {
  let angleX = l.rotation + l.shearX, angleY = l.rotation + 90 + l.shearY;
  let basisA = 1, basisB = 0, basisC = 0, basisD = 1;
  if (p) {
    w.worldX = p.a * l.x + p.b * l.y + p.worldX;
    w.worldY = p.c * l.x + p.d * l.y + p.worldY;
    if (mode === 'normal') { basisA = p.a; basisB = p.b; basisC = p.c; basisD = p.d; }
    else if (mode === 'noRotationOrReflection') {
      // Construct a positive-determinant parent basis, then remove its X-axis direction.
      const length2 = p.a * p.a + p.c * p.c;
      let theta: number;
      if (length2 > 0.0001) {
        const aspect = Math.abs(p.a * p.d - p.b * p.c) / length2;
        basisA = p.a; basisB = -p.c * aspect; basisC = p.c; basisD = p.a * aspect;
        theta = Math.atan2(p.c, p.a) * 180 / Math.PI;
      } else {
        basisA = 0; basisB = -p.b; basisC = 0; basisD = p.d;
        theta = 90 - Math.atan2(p.d, p.b) * 180 / Math.PI;
      }
      angleX -= theta; angleY -= theta;
    } else if (mode === 'noScale' || mode === 'noScaleOrReflection') {
      // The direction inherited from the parent is normalized; the perpendicular axis
      // keeps the parent's handedness only in noScale mode.
      const cos = cosDeg(l.rotation), sin = sinDeg(l.rotation);
      let x = p.a * cos + p.b * sin, y = p.c * cos + p.d * sin;
      const length = Math.hypot(x, y);
      if (length > 0.00001) { x /= length; y /= length; }
      else { x *= length; y *= length; }
      const handedness = mode === 'noScale' && p.a * p.d - p.b * p.c < 0 ? -1 : 1;
      basisA = x; basisC = y; basisB = -y * handedness; basisD = x * handedness;
      angleX = l.shearX; angleY = 90 + l.shearY;
    }
  } else { w.worldX = l.x; w.worldY = l.y; }
  const a = cosDeg(angleX) * l.scaleX, b = cosDeg(angleY) * l.scaleY;
  const c = sinDeg(angleX) * l.scaleX, d = sinDeg(angleY) * l.scaleY;
  w.a = basisA * a + basisB * c; w.b = basisA * b + basisB * d;
  w.c = basisC * a + basisD * c; w.d = basisC * b + basisD * d;
}

/** Solve a setup transform under a different parent, preserving the complete world matrix. */
export function localForWorld(world: BoneWorld, parent: BoneWorld, mode: TransformMode, previous: LocalTransform): LocalTransform {
  const [x, y] = inverseTransformPoint(parent, world.worldX, world.worldY);
  const rotationInBasis = mode === 'noScale' || mode === 'noScaleOrReflection';
  const basis = { a: 0, b: 0, c: 0, d: 0, worldX: 0, worldY: 0 };
  computeWorld({ x: 0, y: 0, rotation: rotationInBasis ? previous.rotation : 0,
    scaleX: 1, scaleY: 1, shearX: 0, shearY: 0 }, basis, parent, mode);
  const det = basis.a * basis.d - basis.b * basis.c;
  if (Math.abs(det) < 1e-10) throw new Error('Cannot preserve this pose under a parent with zero scale.');
  const a = (basis.d * world.a - basis.b * world.c) / det;
  const c = (-basis.c * world.a + basis.a * world.c) / det;
  const b = (basis.d * world.b - basis.b * world.d) / det;
  const d = (-basis.c * world.b + basis.a * world.d) / det;
  const signX = previous.scaleX < 0 ? -1 : 1, signY = previous.scaleY < 0 ? -1 : 1;
  const sx = Math.hypot(a, c), sy = Math.hypot(b, d);
  const axisX = sx > 1e-12 ? Math.atan2(c * signX, a * signX) * 180 / Math.PI
    : previous.shearX + (rotationInBasis ? 0 : previous.rotation);
  const axisY = sy > 1e-12 ? Math.atan2(d * signY, b * signY) * 180 / Math.PI
    : 90 + previous.shearY + (rotationInBasis ? 0 : previous.rotation);
  const rotation = rotationInBasis ? previous.rotation : axisX - previous.shearX;
  const normalize = (angle: number) => ((angle + 180) % 360 + 360) % 360 - 180;
  return { x, y, rotation, scaleX: sx * signX, scaleY: sy * signY,
    shearX: rotationInBasis ? normalize(axisX) : previous.shearX,
    shearY: normalize(axisY - 90 - (rotationInBasis ? 0 : rotation)) };
}

export function updateWorldTransforms(doc: SkeletonDoc, pose: Pose): void {
  const { parentIndex } = getIndex(doc);
  const { locals, world } = pose;
  for (let i = 0; i < locals.length; i++) {
    // Keep setup matrices for inactive bones available to numeric/setup editors.
    // Animation, constraints, rendering and hit testing consult activeBones separately.
    const pi = parentIndex[i];
    computeWorld(locals[i], world[i], pi < 0 ? undefined : world[pi], doc.bones[i].transformMode);
  }
}

/** Recompute a constrained bone and its descendants, or only descendants after a world-space constraint. */
export function updateWorldBranch(doc: SkeletonDoc, pose: Pose, rootIndex: number, includeRoot: boolean): void {
  const { parentIndex } = getIndex(doc);
  const affected = new Set<number>();
  if (includeRoot) affected.add(rootIndex);
  for (let i = rootIndex; i < doc.bones.length; i++) {
    const parent = parentIndex[i];
    if (i !== rootIndex && !affected.has(parent) && parent !== rootIndex) continue;
    if (i === rootIndex && !includeRoot) continue;
    affected.add(i);
    computeWorld(pose.locals[i], pose.world[i], parent < 0 ? undefined : pose.world[parent], doc.bones[i].transformMode);
  }
}

/** Keep editable local values aligned after a constraint directly changes a world matrix. */
export function syncLocalFromWorld(doc: SkeletonDoc, pose: Pose, index: number): void {
  const bone = doc.bones[index], world = pose.world[index], local = pose.locals[index];
  const parentIndex = bone.parentId ? doc.bones.findIndex(b => b.id === bone.parentId) : -1;
  let a = world.a, b = world.b, c = world.c, d = world.d;
  if (parentIndex >= 0) {
    const parent = pose.world[parentIndex], det = parent.a * parent.d - parent.b * parent.c;
    if (Math.abs(det) < 1e-10) return;
    const wx = world.worldX - parent.worldX, wy = world.worldY - parent.worldY;
    local.x = (parent.d * wx - parent.b * wy) / det;
    local.y = (-parent.c * wx + parent.a * wy) / det;
    const oldA = a, oldB = b, oldC = c, oldD = d;
    a = (parent.d * oldA - parent.b * oldC) / det;
    b = (parent.d * oldB - parent.b * oldD) / det;
    c = (-parent.c * oldA + parent.a * oldC) / det;
    d = (-parent.c * oldB + parent.a * oldD) / det;
  } else { local.x = world.worldX; local.y = world.worldY; }
  const sx = Math.hypot(a, c), sy = Math.hypot(b, d);
  if (sx < 1e-10 || sy < 1e-10) return;
  const signX = local.scaleX < 0 ? -1 : 1, signY = local.scaleY < 0 ? -1 : 1;
  const axisX = Math.atan2(c * signX, a * signX) * 180 / Math.PI;
  const axisY = Math.atan2(d * signY, b * signY) * 180 / Math.PI;
  local.rotation = axisX - local.shearX;
  local.scaleX = sx * signX; local.scaleY = sy * signY;
  local.shearY = ((axisY - local.rotation - 90 + 180) % 360 + 360) % 360 - 180;
}

/** The world position of the point (x, y) given in the bone's own space. */
export function transformPoint(w: BoneWorld, x: number, y: number): [number, number] {
  return [w.a * x + w.b * y + w.worldX, w.c * x + w.d * y + w.worldY];
}

/** Convert a world point to the bone's local space; rejects a singular transform. */
export function inverseTransformPoint(w: BoneWorld, x: number, y: number): [number, number] {
  const det = w.a * w.d - w.b * w.c;
  if (Math.abs(det) < 1e-10) throw new Error('Cannot edit under a bone with zero scale.');
  const dx = x - w.worldX, dy = y - w.worldY;
  return [(w.d * dx - w.b * dy) / det, (-w.c * dx + w.a * dy) / det];
}
