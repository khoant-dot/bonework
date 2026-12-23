import { poseAt } from './animation';
import { assertBoneFree } from './constraint-hold';
import { setBonePoseKey, type BoneChannel } from './edit-animation';
import { changeBone } from './edit-bones';
import type { Id } from './ids';
import type { Animation, SkeletonDoc, Skin } from './model';
import { inverseTransformPoint, keyableLocal, type LocalTransform } from './pose';

const onFrame = (doc: SkeletonDoc, time: number): number => Math.round(time * doc.fps) / doc.fps;

/**
 * Key what the bones have at `time`, or `patch` where it is given. What constraints add to a bone stays out of the key:
 * they are applied on top of it again, so a key with their part in it would pull the bone further with every key.
 */
export function keyBones(doc: SkeletonDoc, skin: Skin | null, animation: Animation, boneIds: readonly Id[], channel: BoneChannel, time: number,
  patch: Partial<LocalTransform> = {}): SkeletonDoc {
  const pose = poseAt(doc, animation, time, skin);
  let next = doc;
  for (const id of boneIds) {
    const index = doc.bones.findIndex(bone => bone.id === id);
    if (index < 0 || (boneIds.length > 1 && !pose.activeBones[index])) continue;
    next = setBonePoseKey(next, animation.id, id, channel, onFrame(doc, time), { ...keyableLocal(pose, index), ...patch });
  }
  return next;
}

/** Drop the origin of a bone at a world point, in the setup pose or as a key. */
export function moveBoneTo(doc: SkeletonDoc, skin: Skin | null, boneId: Id, animation: Animation | null, time: number, wx: number, wy: number): SkeletonDoc {
  const index = doc.bones.findIndex(bone => bone.id === boneId);
  if (index < 0) return doc;
  const pose = poseAt(doc, animation, time, skin), { parentId } = doc.bones[index];
  const [px, py] = parentId ? inverseTransformPoint(pose.world[doc.bones.findIndex(bone => bone.id === parentId)], wx, wy) : [wx, wy];
  assertBoneFree(doc, skin, boneId, animation, time, 'position');
  // From where a constraint shows the bone, it goes along with the pointer.
  const own = keyableLocal(pose, index), shown = pose.locals[index];
  const x = px + (own.x - shown.x), y = py + (own.y - shown.y);
  return animation ? setBonePoseKey(doc, animation.id, boneId, 'translate', onFrame(doc, time), { ...own, x, y }) : changeBone(doc, boneId, { x, y });
}
