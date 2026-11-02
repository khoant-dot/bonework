import type { Id } from './ids';
import type { RGBA } from './color';
import { createAnimation, LINEAR, type Animation, type Bone, type BoneTimelines, type Curve, type RotateKey, type SkeletonDoc, type Vec2Key } from './model';
import type { LocalTransform } from './pose';

export type BoneChannel = keyof BoneTimelines;

export type GraphField = 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY' | 'shearX' | 'shearY';

/** The value shown in the graph is the posed local property, not the raw Spine offset/multiplier. */
export function boneGraphValue(bone: Bone, channel: BoneChannel, field: GraphField, raw: number): number {
  if (channel === 'scale') return raw * (field === 'scaleX' ? bone.scaleX : bone.scaleY);
  const setup = (bone as unknown as Record<string, number>)[field] ?? 0;
  return setup + raw;
}

export function setBoneGraphKeyValue(doc: SkeletonDoc, animationId: Id, boneId: Id,
  channel: BoneChannel, time: number, field: GraphField, value: number): SkeletonDoc {
  if (!Number.isFinite(value)) throw new Error('Graph value must be finite.');
  const allowed: Record<BoneChannel, GraphField[]> = {
    translate: ['x', 'y'], rotate: ['rotation'], scale: ['scaleX', 'scaleY'], shear: ['shearX', 'shearY'],
  };
  if (!allowed[channel].includes(field)) throw new Error('Graph field does not belong to this timeline.');
  const bone = doc.bones.find(b => b.id === boneId);
  const index = doc.animations.findIndex(a => a.id === animationId);
  if (!bone || index < 0) throw new Error('Bone or animation no longer exists.');
  const anim = doc.animations[index];
  const timeline = anim.bones[boneId]?.[channel];
  if (!timeline) throw new Error('Graph key no longer exists.');
  const setup = bone[field];
  if (channel === 'scale' && setup === 0) throw new Error('Cannot graph a scale multiplier when setup scale is zero.');
  const raw = channel === 'scale' ? value / setup : value - setup;
  const keys = timeline.map(key => key.time === time
    ? { ...key, [channel === 'rotate' ? 'angle' : field === 'scaleX' || field === 'shearX' ? 'x'
      : field === 'scaleY' || field === 'shearY' ? 'y' : field]: raw } : key);
  if (!timeline.some(key => key.time === time)) throw new Error('Graph key no longer exists.');
  const animations = doc.animations.slice();
  animations[index] = { ...anim, bones: { ...anim.bones, [boneId]: { ...anim.bones[boneId], [channel]: keys } } };
  return { ...doc, animations };
}

function findAnimation(doc: SkeletonDoc, id: Id): { animation: Animation; index: number } {
  const index = doc.animations.findIndex(a => a.id === id);
  if (index < 0) throw new Error('Animation no longer exists.');
  return { animation: doc.animations[index], index };
}

function findBone(doc: SkeletonDoc, id: Id) {
  const bone = doc.bones.find(b => b.id === id);
  if (!bone) throw new Error('Bone no longer exists.');
  return bone;
}

function replaceAnimation(doc: SkeletonDoc, index: number, animation: Animation): SkeletonDoc {
  const animations = doc.animations.slice();
  animations[index] = animation;
  return { ...doc, animations };
}

export function addAnimation(doc: SkeletonDoc): { doc: SkeletonDoc; animation: Animation } {
  const names = new Set(doc.animations.map(a => a.name));
  let name = 'animation', suffix = 2;
  while (names.has(name)) name = `animation${suffix++}`;
  const animation = createAnimation(name);
  return { doc: { ...doc, animations: [...doc.animations, animation] }, animation };
}

/** Replace the key at this time, or insert it in time order. The old curve belongs to the outgoing segment. */
function upsert<T extends { time: number; curve: RotateKey['curve'] }>(keys: readonly T[] | undefined, key: T): T[] {
  const result = [...(keys ?? [])];
  const index = result.findIndex(k => Math.abs(k.time - key.time) < 1e-8);
  if (index >= 0) result[index] = { ...key, curve: result[index].curve };
  else result.push(key);
  return result.sort((a, b) => a.time - b.time);
}

function scaleRatio(value: number, setup: number): number {
  if (setup === 0) {
    if (value !== 0) throw new Error('A zero setup scale cannot animate to a nonzero value.');
    return 1;
  }
  return value / setup;
}

/** Store the displayed local pose as a Spine-compatible, setup-relative key for one channel. */
export function setBonePoseKey(doc: SkeletonDoc, animationId: Id, boneId: Id, channel: BoneChannel, time: number, local: LocalTransform): SkeletonDoc {
  if (!Number.isFinite(time) || time < 0) throw new Error('Key time must be nonnegative.');
  const bone = findBone(doc, boneId);
  const { animation, index } = findAnimation(doc, animationId);
  const values = Object.values(local);
  if (values.some(value => !Number.isFinite(value))) throw new Error('Pose values must be finite.');
  const old = animation.bones[boneId] ?? {};
  let updated: BoneTimelines;
  if (channel === 'rotate') {
    updated = { ...old, rotate: upsert(old.rotate, { time, angle: local.rotation - bone.rotation, curve: LINEAR }) };
  } else {
    let x: number, y: number;
    if (channel === 'translate') { x = local.x - bone.x; y = local.y - bone.y; }
    else if (channel === 'scale') { x = scaleRatio(local.scaleX, bone.scaleX); y = scaleRatio(local.scaleY, bone.scaleY); }
    else { x = local.shearX - bone.shearX; y = local.shearY - bone.shearY; }
    const key: Vec2Key = { time, x, y, curve: LINEAR };
    updated = { ...old, [channel]: upsert(old[channel], key) };
  }
  return replaceAnimation(doc, index, { ...animation, bones: { ...animation.bones, [boneId]: updated } });
}

export function removeBonePoseKey(doc: SkeletonDoc, animationId: Id, boneId: Id, channel: BoneChannel, time: number): SkeletonDoc {
  const { animation, index } = findAnimation(doc, animationId);
  const timelines = animation.bones[boneId];
  const keys = timelines?.[channel];
  if (!keys?.some(key => Math.abs(key.time - time) < 1e-8)) return doc;
  const remaining = keys.filter(key => Math.abs(key.time - time) >= 1e-8);
  const updated = { ...timelines };
  if (remaining.length) (updated as Record<string, unknown>)[channel] = remaining;
  else delete (updated as Record<string, unknown>)[channel];
  const bones = { ...animation.bones };
  if (Object.keys(updated).length) bones[boneId] = updated;
  else delete bones[boneId];
  return replaceAnimation(doc, index, { ...animation, bones });
}

/** Retime one key without changing its value or outgoing curve. A destination key is never overwritten. */
export function moveBonePoseKey(doc: SkeletonDoc, animationId: Id, boneId: Id, channel: BoneChannel, fromTime: number, toTime: number): SkeletonDoc {
  if (!Number.isFinite(toTime) || toTime < 0) throw new Error('Key time must be nonnegative.');
  const { animation, index } = findAnimation(doc, animationId);
  const timelines = animation.bones?.[boneId];
  const keys = timelines?.[channel];
  if (!keys) throw new Error('Key no longer exists.');
  const sourceIndex = keys.findIndex(key => Math.abs(key.time - fromTime) < 1e-8);
  if (sourceIndex < 0) throw new Error('Key no longer exists.');
  if (Math.abs(fromTime - toTime) < 1e-8) return doc;
  if (keys.some((key, i) => i !== sourceIndex && Math.abs(key.time - toTime) < 1e-8)) {
    throw new Error('A key already exists at that frame.');
  }
  const moved = keys.map((key, i) => i === sourceIndex ? { ...key, time: toTime } : key).sort((a, b) => a.time - b.time);
  const updated = { ...timelines, [channel]: moved };
  return replaceAnimation(doc, index, { ...animation, bones: { ...animation.bones, [boneId]: updated } });
}

/** A slot attachment key switches immediately at its time; null hides the slot. */
export function setSlotAttachmentKey(doc: SkeletonDoc, animationId: Id, slotId: Id, time: number, name: string | null): SkeletonDoc {
  if (!Number.isFinite(time) || time < 0) throw new Error('Key time must be nonnegative.');
  if (!doc.slots.some(slot => slot.id === slotId)) throw new Error('Slot no longer exists.');
  if (name !== null && !doc.skins.some(skin => skin.entries.some(entry => entry.slotId === slotId && entry.key === name))) {
    throw new Error(`Attachment '${name}' does not exist in this slot.`);
  }
  const { animation, index } = findAnimation(doc, animationId);
  const timelines = animation.slots[slotId] ?? {};
  const keys = [...(timelines.attachment ?? [])];
  const at = keys.findIndex(key => Math.abs(key.time - time) < 1e-8);
  if (at >= 0) keys[at] = { time, name };
  else keys.push({ time, name });
  keys.sort((a, b) => a.time - b.time);
  return replaceAnimation(doc, index, { ...animation, slots: { ...animation.slots,
    [slotId]: { ...timelines, attachment: keys } } });
}

export function removeSlotAttachmentKey(doc: SkeletonDoc, animationId: Id, slotId: Id, time: number): SkeletonDoc {
  const { animation, index } = findAnimation(doc, animationId);
  const timelines = animation.slots[slotId];
  const keys = timelines?.attachment;
  if (!keys?.some(key => Math.abs(key.time - time) < 1e-8)) return doc;
  const remaining = keys.filter(key => Math.abs(key.time - time) >= 1e-8);
  const updated = { ...timelines };
  if (remaining.length) updated.attachment = remaining;
  else delete updated.attachment;
  const slots = { ...animation.slots };
  if (Object.keys(updated).length) slots[slotId] = updated;
  else delete slots[slotId];
  return replaceAnimation(doc, index, { ...animation, slots });
}

export function moveSlotAttachmentKey(doc: SkeletonDoc, animationId: Id, slotId: Id, fromTime: number, toTime: number): SkeletonDoc {
  if (!Number.isFinite(toTime) || toTime < 0) throw new Error('Key time must be nonnegative.');
  const { animation, index } = findAnimation(doc, animationId);
  const timelines = animation.slots[slotId];
  const keys = timelines?.attachment;
  if (!keys) throw new Error('Key no longer exists.');
  const source = keys.findIndex(key => Math.abs(key.time - fromTime) < 1e-8);
  if (source < 0) throw new Error('Key no longer exists.');
  if (Math.abs(fromTime - toTime) < 1e-8) return doc;
  if (keys.some((key, i) => i !== source && Math.abs(key.time - toTime) < 1e-8)) throw new Error('A key already exists at that frame.');
  const moved = keys.map((key, i) => i === source ? { ...key, time: toTime } : key).sort((a, b) => a.time - b.time);
  return replaceAnimation(doc, index, { ...animation, slots: { ...animation.slots,
    [slotId]: { ...timelines, attachment: moved } } });
}

/** Set the easing from this bone key to the next key in the same channel. */
export function setBoneKeyCurve(doc: SkeletonDoc, animationId: Id, boneId: Id, channel: BoneChannel, time: number, curve: Curve): SkeletonDoc {
  if (curve.type === 'bezier') {
    const { cx1, cy1, cx2, cy2 } = curve;
    if (![cx1, cy1, cx2, cy2].every(Number.isFinite) || cx1 < 0 || cx2 > 1 || cx1 > cx2) {
      throw new Error('Bézier X handles must be ordered between 0 and 1; all values must be finite.');
    }
  }
  const { animation, index } = findAnimation(doc, animationId);
  const timelines = animation.bones?.[boneId];
  const keys = timelines?.[channel];
  if (!keys) throw new Error('Key no longer exists.');
  const at = keys.findIndex(key => Math.abs(key.time - time) < 1e-8);
  if (at < 0) throw new Error('Key no longer exists.');
  const updatedKeys = keys.map((key, i) => i === at ? { ...key, curve } : key);
  return replaceAnimation(doc, index, { ...animation, bones: { ...animation.bones,
    [boneId]: { ...timelines, [channel]: updatedKeys } } });
}

function validTime(time: number): void {
  if (!Number.isFinite(time) || time < 0) throw new Error('Key time must be nonnegative.');
}

/** Tint and opacity share a slot color timeline in Spine 3.8. */
export function setSlotColorKey(doc: SkeletonDoc, animationId: Id, slotId: Id, time: number, color: RGBA): SkeletonDoc {
  validTime(time);
  if (!doc.slots.some(slot => slot.id === slotId)) throw new Error('Slot no longer exists.');
  if (Object.values(color).some(v => !Number.isFinite(v) || v < 0 || v > 1)) throw new Error('Slot color channels must be between 0 and 1.');
  const { animation, index } = findAnimation(doc, animationId);
  const timelines = animation.slots[slotId] ?? {};
  const keys = upsert(timelines.color, { time, color: { ...color }, curve: LINEAR });
  return replaceAnimation(doc, index, { ...animation, slots: { ...animation.slots,
    [slotId]: { ...timelines, color: keys } } });
}

export function removeSlotColorKey(doc: SkeletonDoc, animationId: Id, slotId: Id, time: number): SkeletonDoc {
  const { animation, index } = findAnimation(doc, animationId);
  const timelines = animation.slots[slotId];
  const keys = timelines?.color;
  if (!keys?.some(key => Math.abs(key.time - time) < 1e-8)) return doc;
  const updated = { ...timelines };
  const remaining = keys.filter(key => Math.abs(key.time - time) >= 1e-8);
  if (remaining.length) updated.color = remaining;
  else delete updated.color;
  const slots = { ...animation.slots };
  if (Object.keys(updated).length) slots[slotId] = updated;
  else delete slots[slotId];
  return replaceAnimation(doc, index, { ...animation, slots });
}

export function moveSlotColorKey(doc: SkeletonDoc, animationId: Id, slotId: Id, fromTime: number, toTime: number): SkeletonDoc {
  validTime(toTime);
  const { animation, index } = findAnimation(doc, animationId);
  const timelines = animation.slots[slotId];
  const keys = timelines?.color;
  if (!keys) throw new Error('Key no longer exists.');
  const at = keys.findIndex(key => Math.abs(key.time - fromTime) < 1e-8);
  if (at < 0) throw new Error('Key no longer exists.');
  if (Math.abs(fromTime - toTime) < 1e-8) return doc;
  if (keys.some((key, i) => i !== at && Math.abs(key.time - toTime) < 1e-8)) throw new Error('A key already exists at that frame.');
  const moved = keys.map((key, i) => i === at ? { ...key, time: toTime } : key).sort((a, b) => a.time - b.time);
  return replaceAnimation(doc, index, { ...animation, slots: { ...animation.slots,
    [slotId]: { ...timelines, color: moved } } });
}

export function setSlotColorKeyCurve(doc: SkeletonDoc, animationId: Id, slotId: Id, time: number, curve: Curve): SkeletonDoc {
  if (curve.type === 'bezier') {
    const { cx1, cy1, cx2, cy2 } = curve;
    if (![cx1, cy1, cx2, cy2].every(Number.isFinite) || cx1 < 0 || cx2 > 1 || cx1 > cx2) {
      throw new Error('Bézier X handles must be ordered between 0 and 1; all values must be finite.');
    }
  }
  const { animation, index } = findAnimation(doc, animationId);
  const timelines = animation.slots[slotId];
  const keys = timelines?.color;
  if (!keys) throw new Error('Key no longer exists.');
  const at = keys.findIndex(key => Math.abs(key.time - time) < 1e-8);
  if (at < 0) throw new Error('Key no longer exists.');
  const updated = keys.map((key, i) => i === at ? { ...key, curve } : key);
  return replaceAnimation(doc, index, { ...animation, slots: { ...animation.slots,
    [slotId]: { ...timelines, color: updated } } });
}

/** Order lists every slot back to front; the setup permutation is encoded as a reset key. */
export function setDrawOrderKey(doc: SkeletonDoc, animationId: Id, time: number, order: readonly Id[]): SkeletonDoc {
  validTime(time);
  const setup = doc.slots.map(slot => slot.id);
  if (order.length !== setup.length || new Set(order).size !== setup.length || order.some(id => !setup.includes(id))) {
    throw new Error('Draw order must contain every slot exactly once.');
  }
  const { animation, index } = findAnimation(doc, animationId);
  const normalized = order.every((id, i) => id === setup[i]) ? null : [...order];
  const keys = [...(animation.drawOrder ?? [])];
  const at = keys.findIndex(key => Math.abs(key.time - time) < 1e-8);
  if (at >= 0) keys[at] = { time, order: normalized };
  else keys.push({ time, order: normalized });
  keys.sort((a, b) => a.time - b.time);
  return replaceAnimation(doc, index, { ...animation, drawOrder: keys });
}

export function removeDrawOrderKey(doc: SkeletonDoc, animationId: Id, time: number): SkeletonDoc {
  const { animation, index } = findAnimation(doc, animationId);
  const keys = animation.drawOrder;
  if (!keys?.some(key => Math.abs(key.time - time) < 1e-8)) return doc;
  const remaining = keys.filter(key => Math.abs(key.time - time) >= 1e-8);
  const next = { ...animation };
  if (remaining.length) next.drawOrder = remaining;
  else delete next.drawOrder;
  return replaceAnimation(doc, index, next);
}

export function moveDrawOrderKey(doc: SkeletonDoc, animationId: Id, fromTime: number, toTime: number): SkeletonDoc {
  validTime(toTime);
  const { animation, index } = findAnimation(doc, animationId);
  const keys = animation.drawOrder;
  if (!keys) throw new Error('Key no longer exists.');
  const at = keys.findIndex(key => Math.abs(key.time - fromTime) < 1e-8);
  if (at < 0) throw new Error('Key no longer exists.');
  if (Math.abs(fromTime - toTime) < 1e-8) return doc;
  if (keys.some((key, i) => i !== at && Math.abs(key.time - toTime) < 1e-8)) throw new Error('A key already exists at that frame.');
  const moved = keys.map((key, i) => i === at ? { ...key, time: toTime } : key).sort((a, b) => a.time - b.time);
  return replaceAnimation(doc, index, { ...animation, drawOrder: moved });
}
