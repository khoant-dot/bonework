import { poseAt } from './animation';
import { changeBone } from './edit-bones';
import { setBonePoseKey } from './edit-animation';
import type { Id } from './ids';
import { assertBoneFree } from './constraint-hold';
import type { Animation, Bone, SkeletonDoc, Skin } from './model';
import { inverseTransformPoint, keyableLocal } from './pose';

export type PivotMode = 'individual' | 'active';

function dragAngleDelta(
  doc: SkeletonDoc,
  pose: ReturnType<typeof poseAt>,
  index: number,
  start: readonly [number, number],
  end: readonly [number, number],
): number {
  const bone = doc.bones[index];
  const world = pose.world[index];
  const parent = bone.parentId && bone.transformMode === 'normal'
    ? pose.world[doc.bones.findIndex(item => item.id === bone.parentId)] : null;
  const origin: [number, number] = [world.worldX, world.worldY];
  const transform = (point: readonly [number, number]): [number, number] => parent
    ? inverseTransformPoint(parent, point[0], point[1]) : [point[0], point[1]];
  const [ox, oy] = transform(origin), [sx, sy] = transform(start), [ex, ey] = transform(end);
  if (Math.hypot(sx - ox, sy - oy) < 1e-8 || Math.hypot(ex - ox, ey - oy) < 1e-8) {
    throw new Error('Drag away from the bone origin to rotate.');
  }
  const delta = (Math.atan2(ey - oy, ex - ox) - Math.atan2(sy - oy, sx - ox)) * 180 / Math.PI;
  return ((delta + 180) % 360 + 360) % 360 - 180;
}

/** Rotate by the angular change of a drag, retaining the original pointer offset. */
export function rotateBoneFromDrag(doc: SkeletonDoc, skin: Skin, boneId: Id, animation: Animation | null, time: number,
  start: readonly [number, number], end: readonly [number, number]): SkeletonDoc {
  const index = doc.bones.findIndex(b => b.id === boneId), bone = doc.bones[index];
  if (!bone) throw new Error('Choose an existing bone.');
  if (!['normal', 'onlyTranslation'].includes(bone.transformMode))
    throw new Error('Rotate drag currently supports normal and translation-only inheritance.');
  const pose = poseAt(doc, animation, time, skin);
  const wrapped = dragAngleDelta(doc, pose, index, start, end);
  assertBoneFree(doc, skin, boneId, animation, time, 'rotation');
  const own = keyableLocal(pose, index), rotation = own.rotation + wrapped;
  if (!animation) return changeBone(doc, boneId, { rotation });
  const frameTime = Math.round(time * doc.fps) / doc.fps;
  return setBonePoseKey(doc, animation.id, boneId, 'rotate', frameTime, { ...own, rotation });
}

/**
 * Rotate multiple selected bones together from a single viewport drag:
 * - 'individual' (Blender Individual Origins / Spine multi-bone): every selected bone rotates
 *   around its own pivot by the same angle delta (curls hair/tail/cape chains in one drag).
 * - 'active' (Group pivot): only top-most selected bones rotate so selected descendants follow rigidly.
 */
export function rotateBonesFromDrag(
  doc: SkeletonDoc,
  skin: Skin,
  boneIds: readonly Id[],
  activeBoneId: Id,
  animation: Animation | null,
  time: number,
  start: readonly [number, number],
  end: readonly [number, number],
  pivotMode: PivotMode = 'individual',
): SkeletonDoc {
  const uniqueIds = [...new Set(boneIds)].filter(id => doc.bones.some(b => b.id === id));
  if (uniqueIds.length <= 1) {
    return rotateBoneFromDrag(doc, skin, uniqueIds[0] ?? activeBoneId, animation, time, start, end);
  }
  const refId = uniqueIds.includes(activeBoneId) ? activeBoneId : uniqueIds[0];
  const refIndex = doc.bones.findIndex(b => b.id === refId);
  const pose = poseAt(doc, animation, time, skin);
  const wrapped = dragAngleDelta(doc, pose, refIndex, start, end);

  const isFree = (id: Id): boolean => {
    try { assertBoneFree(doc, skin, id, animation, time, 'rotation'); return true; } catch { return false; }
  };
  const selectedSet = new Set(uniqueIds);
  const boneById = new Map(doc.bones.map(b => [b.id, b]));
  const hasSelectedAncestor = (bone: Bone): boolean => {
    let parentId = bone.parentId;
    while (parentId) {
      if (selectedSet.has(parentId)) return true;
      parentId = boneById.get(parentId)?.parentId ?? null;
    }
    return false;
  };

  const targets = uniqueIds.filter(id => {
    const idx = doc.bones.findIndex(b => b.id === id);
    if (idx < 0 || !pose.activeBones[idx]) return false;
    const bone = doc.bones[idx];
    if (!['normal', 'onlyTranslation'].includes(bone.transformMode)) return false;
    if (pivotMode === 'active' && hasSelectedAncestor(bone)) return false;
    return isFree(id);
  });

  if (targets.length === 0) {
    return rotateBoneFromDrag(doc, skin, refId, animation, time, start, end);
  }

  let next = doc;
  const frameTime = Math.round(time * doc.fps) / doc.fps;
  for (const id of targets) {
    const idx = doc.bones.findIndex(b => b.id === id);
    const own = keyableLocal(pose, idx), rotation = own.rotation + wrapped;
    if (!animation) {
      next = changeBone(next, id, { rotation });
    } else {
      next = setBonePoseKey(next, animation.id, id, 'rotate', frameTime, { ...own, rotation });
    }
  }
  return next;
}
