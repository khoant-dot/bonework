import { poseAt } from './animation';
import { changeBone } from './edit-bones';
import { setBonePoseKey } from './edit-animation';
import type { Id } from './ids';
import type { Animation, SkeletonDoc, Skin } from './model';
import { inverseTransformPoint } from './pose';

export type ScaleAxis = 'uniform' | 'x' | 'y';

/** Uniformly scale from the change in the pointer's distance to the bone origin. */
export function scaleBoneFromDrag(doc: SkeletonDoc, skin: Skin, boneId: Id, animation: Animation | null, time: number,
  start: readonly [number, number], end: readonly [number, number], axis: ScaleAxis = 'uniform'): SkeletonDoc {
  const index = doc.bones.findIndex(b => b.id === boneId), bone = doc.bones[index];
  if (!bone) throw new Error('Choose an existing bone.');
  const constrained = ['ik', 'path', 'transform'].some(kind => {
    const list = doc.extras[kind as 'ik' | 'path' | 'transform'] ?? [];
    return list.some(value => value && typeof value === 'object' && !Array.isArray(value)
      && Array.isArray((value as Record<string, unknown>).bones)
      && ((value as Record<string, unknown>).bones as unknown[]).includes(bone.name));
  });
  if (constrained) throw new Error('Edit constraint values or use numeric scale for a constrained bone.');
  const pose = poseAt(doc, animation, time, skin), world = pose.world[index], local = pose.locals[index];
  const from = Math.hypot(start[0] - world.worldX, start[1] - world.worldY);
  const to = Math.hypot(end[0] - world.worldX, end[1] - world.worldY);
  if (from < 1e-8 || !Number.isFinite(to)) throw new Error('Drag away from the bone origin to scale.');
  if (Math.abs(local.scaleX) < 1e-12 && Math.abs(local.scaleY) < 1e-12)
    throw new Error('Use numeric scale to restore a bone whose scale is zero.');
  let factor = to / from;
  if (axis !== 'uniform') {
    const a = inverseTransformPoint(world, start[0], start[1]), b = inverseTransformPoint(world, end[0], end[1]);
    const i = axis === 'x' ? 0 : 1;
    if (Math.abs(a[i]) < 1e-8) throw new Error(`Drag away from the ${axis.toUpperCase()} axis origin to scale.`);
    factor = b[i] / a[i];
  }
  const scaleX = local.scaleX * (axis === 'y' ? 1 : factor), scaleY = local.scaleY * (axis === 'x' ? 1 : factor);
  if (!Number.isFinite(scaleX) || !Number.isFinite(scaleY)) throw new Error('Scale is too large.');
  if (!animation) return changeBone(doc, boneId, { scaleX, scaleY });
  return setBonePoseKey(doc, animation.id, boneId, 'scale', Math.round(time * doc.fps) / doc.fps, { ...local, scaleX, scaleY });
}
