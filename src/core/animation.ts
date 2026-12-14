import { lerpColor, type RGBA } from './color';
import { curvePercent } from './curve';
import { getIndex, type DocIndex } from './lookup';
import { applyIkConstraint, ikConstraints } from './ik';
import { applyTransformConstraint, transformConstraints } from './transform-constraint';
import { applyPathConstraint, pathConstraints } from './path-constraint';
import { wrapDeg } from './math';
import { isSlotActive } from './skin-activation';
import { sampleTwoColor } from './two-color';
import type { Animation, Bone, BoneTimelines, ColorKey, Curve, DrawOrderKey, RotateKey, SkeletonDoc, Skin, SlotTimelines, Vec2Key } from './model';
import { createSetupPose, updateWorldTransforms, type LocalTransform, type Pose, type SlotState } from './pose';

// Keys are sorted by time (the reader guarantees it). The key on the left of `time` is the last key with
// key.time <= time; its curve shapes the segment up to the next key. Before the first key a timeline has no
// value and leaves the setup alone; after the last key it holds the last key's value (spec section 4.1).

/** Index of the last key with `time` at or before `time`; -1 before the first key or when there are no keys. */
function leftKey(keys: readonly { time: number }[], time: number): number {
  let lo = 0;
  let hi = keys.length;   // invariant: keys[0..lo) are <= time, keys[hi..) are > time
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (keys[mid].time <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** Eased progress from key `i` to key `i + 1`, which must exist. keys[i + 1].time > time >= keys[i].time, so no zero division. */
function percentAt(keys: readonly { time: number; curve: Curve }[], i: number, time: number): number {
  const k0 = keys[i];
  return curvePercent(k0.curve, (time - k0.time) / (keys[i + 1].time - k0.time));
}

/** The animated angle, before the setup rotation is added; null before the first key. Takes the shortest way round. */
export function sampleRotate(keys: readonly RotateKey[], time: number): number | null {
  const i = leftKey(keys, time);
  if (i < 0) return null;
  const k0 = keys[i];
  if (i === keys.length - 1) return k0.angle;
  return k0.angle + wrapDeg(keys[i + 1].angle - k0.angle) * percentAt(keys, i, time);
}

/** The animated x, y of a translate / scale / shear timeline; null before the first key. Never mutated by callers. */
export function sampleVec2(keys: readonly Vec2Key[], time: number): { x: number; y: number } | null {
  const i = leftKey(keys, time);
  if (i < 0) return null;
  const k0 = keys[i];
  if (i === keys.length - 1) return k0;
  const k1 = keys[i + 1];
  const p = percentAt(keys, i, time);
  return { x: k0.x + (k1.x - k0.x) * p, y: k0.y + (k1.y - k0.y) * p };
}

/** The animated color as an object the pose can own: a copy of the key's color, or a new interpolated one. */
export function sampleColor(keys: readonly ColorKey[], time: number): RGBA | null {
  const i = leftKey(keys, time);
  if (i < 0) return null;
  const c0 = keys[i].color;
  if (i === keys.length - 1) return { r: c0.r, g: c0.g, b: c0.b, a: c0.a };
  return lerpColor(c0, keys[i + 1].color, percentAt(keys, i, time));
}

function applyBone(setup: Bone, local: LocalTransform, tl: BoneTimelines, time: number): void {
  if (tl.rotate) {
    const angle = sampleRotate(tl.rotate, time);
    if (angle !== null) local.rotation = setup.rotation + angle;
  }
  if (tl.translate) {
    const v = sampleVec2(tl.translate, time);
    if (v !== null) { local.x = setup.x + v.x; local.y = setup.y + v.y; }
  }
  if (tl.scale) {
    const v = sampleVec2(tl.scale, time);
    if (v !== null) { local.scaleX = setup.scaleX * v.x; local.scaleY = setup.scaleY * v.y; }
  }
  if (tl.shear) {
    const v = sampleVec2(tl.shear, time);
    if (v !== null) { local.shearX = setup.shearX + v.x; local.shearY = setup.shearY + v.y; }
  }
}

function applySlot(state: SlotState, tl: SlotTimelines, time: number): void {
  if (tl.color) {
    const color = sampleColor(tl.color, time);
    if (color !== null) state.color = color;
  }
  const twoColor = sampleTwoColor(tl, time);
  if (twoColor !== null) {
    state.color = twoColor.light;
    if (state.darkColor !== null) state.darkColor = twoColor.dark;
  }
  if (tl.attachment) {   // stepped: the left key holds until the next one
    const i = leftKey(tl.attachment, time);
    if (i >= 0) state.attachmentKey = tl.attachment[i].name;
  }
}

/**
 * Plays `anim` at `time` on top of `pose`, the way a runtime plays one track at full strength. `pose` must be a
 * fresh setup pose (`createSetupPose`): a timeline only writes the properties it has a value for at `time`, so
 * before its first key (or on a draw order key of `null`) the pose keeps whatever it held. World transforms
 * are not updated here. Timelines for bones or slots that are not in the doc are skipped.
 */
export function applyAnimation(doc: SkeletonDoc, pose: Pose, anim: Animation, time: number): void {
  const ix = getIndex(doc);
  for (const [boneId, tl] of Object.entries(anim.bones)) {
    const i = ix.boneIndex.get(boneId);
    if (i !== undefined && pose.activeBones[i]) applyBone(doc.bones[i], pose.locals[i], tl, time);
  }
  for (const [slotId, tl] of Object.entries(anim.slots)) {
    const i = ix.slotIndex.get(slotId);
    if (i !== undefined && isSlotActive(doc, pose, i)) applySlot(pose.slots[i], tl, time);
  }
  if (anim.drawOrder) applyDrawOrder(ix, pose, anim.drawOrder, time);
}

/** Sample a stepped attachment timeline; undefined before the first key, or string|null at/after it. */
export function sampleAttachment(keys: readonly { time: number; name: string | null }[], time: number): string | null | undefined {
  const i = leftKey(keys, time);
  return i >= 0 ? keys[i].name : undefined;
}

export function applyDrawOrder(ix: DocIndex, pose: Pose, keys: readonly DrawOrderKey[], time: number): boolean {
  const i = leftKey(keys, time);
  if (i < 0) return false;
  const order = keys[i].order;
  if (order === null) {
    pose.drawOrder = pose.slots.map((_, s) => s);
    return true;
  }
  // Stay a permutation of the slots whatever the key says: skip unknown and repeated ids, then append the slots it left out.
  const seen = new Set<number>();
  const result: number[] = [];
  for (const id of order) {
    const s = ix.slotIndex.get(id);
    if (s !== undefined && !seen.has(s)) { seen.add(s); result.push(s); }
  }
  for (let s = 0; s < pose.slots.length; s++) if (!seen.has(s)) result.push(s);
  pose.drawOrder = result;
  return true;
}

/** The largest `time` found anywhere inside `value`: any depth of arrays and objects, numeric `time` properties only. */
function nestedMaxTime(value: unknown): number {
  let max = 0;
  if (Array.isArray(value)) {
    for (const item of value) max = Math.max(max, nestedMaxTime(item));
  } else if (typeof value === 'object' && value !== null) {
    for (const [name, item] of Object.entries(value)) {
      const t = name === 'time' && typeof item === 'number' && Number.isFinite(item) ? item : nestedMaxTime(item);
      if (t > max) max = t;
    }
  }
  return max;
}

/**
 * The time of the latest key of any timeline, 0 when there are none. This includes the timelines Bonework keeps
 * verbatim: every numeric `time` anywhere inside `anim.preserved` and inside each slot timeline's `preserved`.
 */
export function animationDuration(anim: Animation): number {
  let max = 0;
  const take = (keys: readonly { time: number }[] | undefined): void => {
    if (keys) for (const k of keys) if (k.time > max) max = k.time;
  };
  for (const tl of Object.values(anim.bones)) { take(tl.rotate); take(tl.translate); take(tl.scale); take(tl.shear); }
  for (const tl of Object.values(anim.slots)) {
    take(tl.attachment); take(tl.color);
    max = Math.max(max, nestedMaxTime(tl.preserved));
  }
  take(anim.drawOrder);
  return Math.max(max, nestedMaxTime(anim.preserved));
}

/** A new pose: the setup pose, `anim` applied at `time` when there is one, then world transforms. The doc is not modified. */
export function poseAt(doc: SkeletonDoc, anim: Animation | null, time: number, skin: Skin | null = null): Pose {
  const activeSkin = skin ?? doc.skins[0] ?? null;
  const pose = createSetupPose(doc, activeSkin);
  if (anim !== null) { applyAnimation(doc, pose, anim, time); pose.deformContext = { animation: anim, time }; }
  updateWorldTransforms(doc, pose);
  const constraints = [
    ...ikConstraints(doc).map(info => ({ order: info.order, apply: () => applyIkConstraint(doc, pose, anim, time, info, activeSkin) })),
    ...transformConstraints(doc).map(info => ({ order: info.order, apply: () => applyTransformConstraint(doc, pose, anim, time, info, activeSkin) })),
    ...pathConstraints(doc).map(info => ({ order: info.order, apply: () => { if (activeSkin) applyPathConstraint(doc, pose, anim, time, info, activeSkin); } })),
  ];
  constraints.sort((a, b) => a.order - b.order).forEach(c => c.apply());
  return pose;
}
