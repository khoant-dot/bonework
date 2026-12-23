import { poseAt } from './animation';
import { skinAllowsConstraint } from './constraint-values';
import type { Id } from './ids';
import { ikConstraints, ikStateAt } from './ik';
import type { Animation, Bone, SkeletonDoc, Skin } from './model';
import { pathConstraints, pathValuesAt } from './path-constraint';
import type { BoneWorld } from './pose';
import { transformConstraints, transformMixAt } from './transform-constraint';

export type BonePart = 'rotation' | 'position' | 'scale' | 'scaleX' | 'scaleY';

interface Hold { order: number; kind: string; name: string; mix: number; instead: string }

/** The constraints that have a say in this part of the bone at `time`, in the order they are applied. */
function constraintsOn(doc: SkeletonDoc, skin: Skin | null, boneId: Id, animation: Animation | null, time: number, part: BonePart): Hold[] {
  const isScale = part !== 'rotation' && part !== 'position';
  const nameOf = (id: Id) => doc.bones.find(bone => bone.id === id)?.name ?? '?';
  const move = (id: Id) => `Move its target "${nameOf(id)}" instead`;
  const holds = [
    ...ikConstraints(doc).filter(info => info.boneIds.includes(boneId) && skinAllowsConstraint(skin, 'ik', info.name, info.skinRequired)).map(info => {
      const state = ikStateAt(info, animation, time), scales = state.stretch || state.compress;
      return { order: info.order, kind: 'IK', name: info.name, instead: move(info.targetId),
        mix: part === 'rotation' || (isScale && scales) ? state.mix : 0 };
    }),
    ...transformConstraints(doc).filter(info => info.boneIds.includes(boneId) && skinAllowsConstraint(skin, 'transform', info.name, info.skinRequired)).map(info => {
      const mix = transformMixAt(info, animation, time);
      return { order: info.order, kind: 'transform', name: info.name, instead: move(info.targetId),
        mix: part === 'rotation' ? mix.rotateMix : part === 'position' ? mix.translateMix : mix.scaleMix };
    }),
    ...pathConstraints(doc).filter(info => info.boneIds.includes(boneId) && skinAllowsConstraint(skin, 'path', info.name, info.skinRequired)).map(info => {
      const mix = pathValuesAt(info, animation, time);
      return { order: info.order, kind: 'path', name: info.name, instead: 'Change its position instead',
        mix: part === 'position' ? mix.translateMix : !isScale || info.rotateMode === 'chainScale' ? mix.rotateMix : 0 };
    }),
  ];
  return holds.filter(hold => hold.mix > 0).sort((a, b) => a.order - b.order);
}

const nudge: Record<BonePart, (bone: Bone) => Partial<Bone>> = {
  rotation: bone => ({ rotation: bone.rotation + 1 }),
  position: bone => ({ x: bone.x + 1, y: bone.y + 1 }),
  scale: bone => ({ scaleX: bone.scaleX * 1.1, scaleY: bone.scaleY * 1.1 }),
  scaleX: bone => ({ scaleX: bone.scaleX * 1.1 }),
  scaleY: bone => ({ scaleY: bone.scaleY * 1.1 }),
};

/**
 * Refuse to change a part of a bone of which constraints leave nothing to the bone itself right now: the change would
 * be stored and never show. The message names the constraint and says what to do instead.
 */
export function assertBoneFree(doc: SkeletonDoc, skin: Skin | null, boneId: Id, animation: Animation | null, time: number, part: BonePart): void {
  const hold = constraintsOn(doc, skin, boneId, animation, time, part).at(-1), index = doc.bones.findIndex(bone => bone.id === boneId);
  if (!hold || index < 0) return;
  const bones = doc.bones.slice(), bone = bones[index];
  bones[index] = { ...bone, ...nudge[part](bone) };
  const before = poseAt(doc, animation, time, skin).world[index], after = poseAt({ ...doc, bones }, animation, time, skin).world[index];
  if ((Object.keys(before) as Array<keyof BoneWorld>).some(key => Math.abs(before[key] - after[key]) > 1e-6)) return;
  throw new Error(`"${bone.name}" is held by the ${hold.kind} constraint "${hold.name}" at ${Math.round(hold.mix * 100)}%. ${hold.instead}, or lower the mix.`);
}
