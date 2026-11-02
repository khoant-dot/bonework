import { poseAt } from './animation';
import { changeBone } from './edit-bones';
import { setBonePoseKey } from './edit-animation';
import type { Id } from './ids';
import type { Animation, SkeletonDoc, Skin } from './model';
import { inverseTransformPoint } from './pose';

/** Rotate by the angular change of a drag, retaining the original pointer offset. */
export function rotateBoneFromDrag(doc: SkeletonDoc, skin: Skin, boneId: Id, animation: Animation | null, time: number,
  start: readonly [number, number], end: readonly [number, number]): SkeletonDoc {
  const index = doc.bones.findIndex(b => b.id === boneId), bone = doc.bones[index];
  if (!bone) throw new Error('Choose an existing bone.');
  if (!['normal', 'onlyTranslation'].includes(bone.transformMode))
    throw new Error('Rotate drag currently supports normal and translation-only inheritance.');
  const constrained = ['ik', 'path', 'transform'].some(kind => {
    const list = doc.extras[kind as 'ik' | 'path' | 'transform'] ?? [];
    return list.some(value => value && typeof value === 'object' && !Array.isArray(value)
      && Array.isArray((value as Record<string, unknown>).bones)
      && ((value as Record<string, unknown>).bones as unknown[]).includes(bone.name));
  });
  if (constrained) throw new Error('Edit constraint values or use numeric rotation for a constrained bone.');
  const pose = poseAt(doc, animation, time, skin), world = pose.world[index];
  const parent = bone.parentId && bone.transformMode === 'normal'
    ? pose.world[doc.bones.findIndex(item => item.id === bone.parentId)] : null;
  const origin: [number, number] = [world.worldX, world.worldY];
  const transform = (point: readonly [number, number]): [number, number] => parent
    ? inverseTransformPoint(parent, point[0], point[1]) : [point[0], point[1]];
  const [ox, oy] = transform(origin), [sx, sy] = transform(start), [ex, ey] = transform(end);
  if (Math.hypot(sx - ox, sy - oy) < 1e-8 || Math.hypot(ex - ox, ey - oy) < 1e-8)
    throw new Error('Drag away from the bone origin to rotate.');
  const delta = (Math.atan2(ey - oy, ex - ox) - Math.atan2(sy - oy, sx - ox)) * 180 / Math.PI;
  const wrapped = ((delta + 180) % 360 + 360) % 360 - 180;
  const rotation = pose.locals[index].rotation + wrapped;
  if (!animation) return changeBone(doc, boneId, { rotation });
  const frameTime = Math.round(time * doc.fps) / doc.fps;
  return setBonePoseKey(doc, animation.id, boneId, 'rotate', frameTime, { ...pose.locals[index], rotation });
}
