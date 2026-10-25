import type { RGBA } from './color';
import { getIndex } from './lookup';
import { cosDeg, sinDeg } from './math';
import type { SkeletonDoc } from './model';

export interface LocalTransform { x: number; y: number; rotation: number; scaleX: number; scaleY: number; shearX: number; shearY: number }
/** Affine matrix [a b; c d] plus translation, bone space to world space. */
export interface BoneWorld { a: number; b: number; c: number; d: number; worldX: number; worldY: number }
export interface SlotState { color: RGBA; attachmentKey: string | null }
/** Every array matches the doc's array index for the same thing; `drawOrder` lists slot indices back to front. */
export interface Pose { locals: LocalTransform[]; world: BoneWorld[]; slots: SlotState[]; drawOrder: number[] }

/** A copy of the doc's setup values. World transforms are all 0 until `updateWorldTransforms` runs. */
export function createSetupPose(doc: SkeletonDoc): Pose {
  return {
    locals: doc.bones.map(b => ({ x: b.x, y: b.y, rotation: b.rotation, scaleX: b.scaleX, scaleY: b.scaleY, shearX: b.shearX, shearY: b.shearY })),
    world: doc.bones.map(() => ({ a: 0, b: 0, c: 0, d: 0, worldX: 0, worldY: 0 })),
    slots: doc.slots.map(s => ({ color: { r: s.color.r, g: s.color.g, b: s.color.b, a: s.color.a }, attachmentKey: s.attachmentName })),
    drawOrder: doc.slots.map((_, i) => i),
  };
}

/**
 * Fills `pose.world` from `pose.locals`, in place (spec section 4.1). Bones are visited in array order, which
 * lists a parent before its children. Every transformMode is computed as 'normal'.
 */
export function updateWorldTransforms(doc: SkeletonDoc, pose: Pose): void {
  const { parentIndex } = getIndex(doc);
  const { locals, world } = pose;
  for (let i = 0; i < locals.length; i++) {
    const l = locals[i];
    const rx = l.rotation + l.shearX;
    const ry = l.rotation + 90 + l.shearY;
    const la = cosDeg(rx) * l.scaleX;
    const lb = cosDeg(ry) * l.scaleY;
    const lc = sinDeg(rx) * l.scaleX;
    const ld = sinDeg(ry) * l.scaleY;
    const w = world[i];
    const pi = parentIndex[i];
    if (pi < 0) {
      w.a = la; w.b = lb; w.c = lc; w.d = ld;
      w.worldX = l.x; w.worldY = l.y;
    } else {
      const p = world[pi];
      w.a = p.a * la + p.b * lc; w.b = p.a * lb + p.b * ld;
      w.c = p.c * la + p.d * lc; w.d = p.c * lb + p.d * ld;
      w.worldX = p.a * l.x + p.b * l.y + p.worldX;
      w.worldY = p.c * l.x + p.d * l.y + p.worldY;
    }
  }
}

/** The world position of the point (x, y) given in the bone's own space. */
export function transformPoint(w: BoneWorld, x: number, y: number): [number, number] {
  return [w.a * x + w.b * y + w.worldX, w.c * x + w.d * y + w.worldY];
}
