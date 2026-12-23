import type { Id } from './ids';
import type { Animation, SkeletonDoc } from './model';
import { transformPoint } from './pose';
import { wrapOnce, type ConstraintPass } from './constraint-pass';
import { constraintBoneNames, constraintTimeline, finite, record, sampleConstraintValues, withoutSkinConstraint, type Raw } from './constraint-values';
import { wrapDeg } from './math';

const MIX = ['rotateMix', 'translateMix', 'scaleMix', 'shearMix'] as const;
export type TransformMix = typeof MIX[number];

export interface TransformConstraintInfo {
  name: string; boneIds: Id[]; targetId: Id; order: number; local: boolean; relative: boolean;
  rotation: number; x: number; y: number; scaleX: number; scaleY: number; shearY: number;
  rotateMix: number; translateMix: number; scaleMix: number; shearMix: number;
  skinRequired: boolean;
}

export function transformConstraints(doc: SkeletonDoc): TransformConstraintInfo[] {
  const byName = new Map(doc.bones.map(b => [b.name, b]));
  return (doc.extras.transform ?? []).flatMap(raw => {
    if (!record(raw) || typeof raw.name !== 'string' || !Array.isArray(raw.bones) || typeof raw.target !== 'string') return [];
    const target = byName.get(raw.target), bones = raw.bones.map(name => byName.get(String(name)));
    if (!target || bones.length === 0 || bones.some(b => !b)) return [];
    return [{ name: raw.name, boneIds: bones.map(b => b!.id), targetId: target.id,
      order: finite(raw.order, 0), local: raw.local === true, relative: raw.relative === true,
      rotation: finite(raw.rotation, 0), x: finite(raw.x, 0), y: finite(raw.y, 0),
      scaleX: finite(raw.scaleX, 0), scaleY: finite(raw.scaleY, 0), shearY: finite(raw.shearY, 0),
      rotateMix: finite(raw.rotateMix, 1), translateMix: finite(raw.translateMix, 1),
      scaleMix: finite(raw.scaleMix, 1), shearMix: finite(raw.shearMix, 1),
      skinRequired: raw.skin === true }];
  }).sort((a, b) => a.order - b.order);
}

export function transformMixAt(info: TransformConstraintInfo, anim: Animation | null, time: number): Record<TransformMix, number> {
  const values = sampleConstraintValues(constraintTimeline(anim, 'transform', info.name), time, info as unknown as Raw, MIX);
  return { rotateMix: finite(values.rotateMix, info.rotateMix), translateMix: finite(values.translateMix, info.translateMix),
    scaleMix: finite(values.scaleMix, info.scaleMix), shearMix: finite(values.shearMix, info.shearMix) };
}

const angle = (x: number, y: number): number => Math.atan2(y, x);

/** Copy the target onto the bones, by world matrix or by local values, as a mix towards it or (relative) on top. */
export function solveTransform(pass: ConstraintPass, info: TransformConstraintInfo, mix: Record<TransformMix, number>): void {
  const target = pass.indexOf(info.targetId);
  const bones = info.boneIds.map(id => pass.indexOf(id)).filter(index => index >= 0 && index !== target);
  if (target < 0) return;
  pass.update(target);
  for (const index of bones) if (info.local) pass.updateParent(index); else pass.update(index);
  if (info.local) copyLocal(pass, info, mix, target, bones); else copyWorld(pass, info, mix, target, bones);
  pass.release(bones);
}

function copyLocal(pass: ConstraintPass, info: TransformConstraintInfo, mix: Record<TransformMix, number>, target: number, bones: number[]): void {
  const t = { ...pass.local(target) };
  for (const index of bones) {
    const b = { ...pass.local(index) };
    if (info.relative) {
      b.rotation += (t.rotation + info.rotation) * mix.rotateMix;
      b.x += (t.x + info.x) * mix.translateMix;
      b.y += (t.y + info.y) * mix.translateMix;
      b.scaleX *= (t.scaleX - 1 + info.scaleX) * mix.scaleMix + 1;
      b.scaleY *= (t.scaleY - 1 + info.scaleY) * mix.scaleMix + 1;
      b.shearY += (t.shearY + info.shearY) * mix.shearMix;
    } else {
      b.rotation += wrapDeg(t.rotation + info.rotation - b.rotation) * mix.rotateMix;
      b.x += (t.x + info.x - b.x) * mix.translateMix;
      b.y += (t.y + info.y - b.y) * mix.translateMix;
      // The 3.8 runtimes divide by the bone's own scale here, which only shows on a scaled bone. The game does it too.
      if (mix.scaleMix !== 0 && b.scaleX !== 0) b.scaleX = (b.scaleX + (t.scaleX + info.scaleX - b.scaleX) * mix.scaleMix) / b.scaleX;
      if (mix.scaleMix !== 0 && b.scaleY !== 0) b.scaleY = (b.scaleY + (t.scaleY + info.scaleY - b.scaleY) * mix.scaleMix) / b.scaleY;
      b.shearY += wrapDeg(t.shearY + info.shearY - b.shearY) * mix.shearMix;
    }
    pass.place(index, b);
  }
}

function copyWorld(pass: ConstraintPass, info: TransformConstraintInfo, mix: Record<TransformMix, number>, target: number, bones: number[]): void {
  const t = { ...pass.pose.world[target] }, { relative } = info;
  // Under a reflected target the offsets turn the other way.
  const radians = (t.a * t.d - t.b * t.c > 0 ? 1 : -1) * Math.PI / 180;
  const offsetRotation = info.rotation * radians, offsetShear = info.shearY * radians;
  const [tx, ty] = transformPoint(t, info.x, info.y);
  for (const index of bones) {
    const w = pass.pose.world[index];
    if (mix.rotateMix !== 0) {
      const turn = wrapOnce(angle(t.a, t.c) + offsetRotation - (relative ? 0 : angle(w.a, w.c)), Math.PI) * mix.rotateMix;
      const cos = Math.cos(turn), sin = Math.sin(turn), { a, b, c, d } = w;
      w.a = cos * a - sin * c; w.c = sin * a + cos * c;
      w.b = cos * b - sin * d; w.d = sin * b + cos * d;
    }
    if (mix.translateMix !== 0) {
      w.worldX += (relative ? tx : tx - w.worldX) * mix.translateMix;
      w.worldY += (relative ? ty : ty - w.worldY) * mix.translateMix;
    }
    if (mix.scaleMix > 0) {
      const factor = (own: number, goal: number, offset: number): number => relative ? (goal - 1 + offset) * mix.scaleMix + 1
        : own > 1e-5 ? (own + (goal - own + offset) * mix.scaleMix) / own : own;
      const x = factor(Math.hypot(w.a, w.c), Math.hypot(t.a, t.c), info.scaleX);
      const y = factor(Math.hypot(w.b, w.d), Math.hypot(t.b, t.d), info.scaleY);
      w.a *= x; w.c *= x; w.b *= y; w.d *= y;
    }
    if (mix.shearMix > 0) {
      const yAxis = angle(w.b, w.d), between = angle(t.b, t.d) - angle(t.a, t.c), size = Math.hypot(w.b, w.d);
      const turn = relative ? wrapOnce(between, Math.PI) - Math.PI / 2 : wrapOnce(between - (yAxis - angle(w.a, w.c)), Math.PI);
      const to = yAxis + (turn + offsetShear) * mix.shearMix;
      w.b = Math.cos(to) * size; w.d = Math.sin(to) * size;
    }
    pass.moved(index);
  }
}

export function addTransformConstraint(doc: SkeletonDoc, boneIds: Id[], targetId: Id): SkeletonDoc {
  const target = doc.bones.find(b => b.id === targetId), bones = constraintBoneNames(doc, boneIds);
  if (!target || bones.includes(target.name)) throw new Error('Choose different target and constrained bones.');
  const names = new Set((doc.extras.transform ?? []).filter(record).map(v => v.name));
  let name = 'transform', n = 2; while (names.has(name)) name = `transform${n++}`;
  const raw = { name, order: nextConstraintOrder(doc),
    bones, target: target.name, rotateMix: 1, translateMix: 1, scaleMix: 1, shearMix: 1 };
  return { ...doc, extras: { ...doc.extras, transform: [...(doc.extras.transform ?? []), raw] } };
}

/** Change the setup values of a transform constraint, with `targetId` the bone it follows or with `boneIds` the bones that follow. */
export function changeTransformConstraint(doc: SkeletonDoc, name: string, patch: Partial<Record<TransformMix | 'rotation' | 'x' | 'y' | 'scaleX' | 'scaleY' | 'shearY', number>> & { local?: boolean; relative?: boolean; targetId?: Id; boneIds?: Id[] }): SkeletonDoc {
  const index = (doc.extras.transform ?? []).findIndex(v => record(v) && v.name === name);
  if (index < 0) throw new Error('Transform constraint no longer exists.');
  const { targetId, boneIds, ...values } = patch;
  for (const [key, value] of Object.entries(values)) if (typeof value === 'number' && (!Number.isFinite(value)
    || (MIX.includes(key as TransformMix) && (value < 0 || value > 1)))) throw new Error(`Invalid ${key}.`);
  const list = doc.extras.transform!.slice(), raw = list[index] as Raw;
  const target = targetId === undefined ? undefined : doc.bones.find(b => b.id === targetId);
  if (targetId !== undefined && !target) throw new Error('Transform target no longer exists.');
  const bones = boneIds ? constraintBoneNames(doc, boneIds) : raw.bones;
  if ((target || boneIds) && Array.isArray(bones) && bones.includes(target ? target.name : raw.target)) throw new Error('Choose different target and constrained bones.');
  const root = doc.bones.find(bone => bone.parentId === null);
  if ((boneIds || values.local) && (values.local ?? raw.local) === true && root && Array.isArray(bones) && bones.includes(root.name)) {
    throw new Error(`"${root.name}" has no parent, and games stop on a local constraint that moves such a bone. Take it out of the constraint or leave Local off.`);
  }
  list[index] = { ...raw, ...values, ...(target ? { target: target.name } : {}), ...(boneIds ? { bones } : {}) };
  return { ...doc, extras: { ...doc.extras, transform: list } };
}

export function setTransformMixKey(doc: SkeletonDoc, animId: Id, name: string, time: number,
  mix: Record<TransformMix, number>): SkeletonDoc {
  if (!Number.isFinite(time) || time < 0 || MIX.some(key => !Number.isFinite(mix[key]) || mix[key] < 0 || mix[key] > 1)) throw new Error('Invalid transform key.');
  if (!(doc.extras.transform ?? []).some(v => record(v) && v.name === name)) throw new Error('Transform constraint no longer exists.');
  const index = doc.animations.findIndex(a => a.id === animId);
  if (index < 0) throw new Error('Animation no longer exists.');
  const anim = doc.animations[index];
  const root = record(anim.preserved.transform) ? anim.preserved.transform : {};
  const before = constraintTimeline(anim, 'transform', name);
  const existing = before.find(k => k.time === time);
  const keys = [...before.filter(k => k.time !== time), { ...(existing ?? {}), time, ...mix }]
    .sort((a, b) => finite(a.time, 0) - finite(b.time, 0));
  const transform = Object.fromEntries([...Object.entries(root).filter(([key]) => key !== name), [name, keys]]);
  const animations = doc.animations.slice();
  animations[index] = { ...anim, preserved: { ...anim.preserved, transform } };
  return { ...doc, animations };
}

export function removeTransformMixKey(doc: SkeletonDoc, animId: Id, name: string, time: number): SkeletonDoc {
  const index = doc.animations.findIndex(a => a.id === animId);
  if (index < 0) return doc;
  const animations = doc.animations.slice(), anim = animations[index];
  const root = record(anim.preserved.transform) ? anim.preserved.transform : {};
  const keys = constraintTimeline(anim, 'transform', name).filter(key => key.time !== time);
  const transform = Object.fromEntries([...Object.entries(root).filter(([key]) => key !== name), [name, keys]]);
  animations[index] = { ...anim, preserved: { ...anim.preserved, transform } };
  return { ...doc, animations };
}

export function removeTransformConstraint(doc: SkeletonDoc, name: string): SkeletonDoc {
  const list = (doc.extras.transform ?? []).filter(v => !record(v) || v.name !== name);
  if (list.length === (doc.extras.transform ?? []).length) return doc;
  const animations = doc.animations.map(anim => ({ ...anim, preserved: { ...anim.preserved,
    transform: Object.fromEntries(Object.entries(record(anim.preserved.transform) ? anim.preserved.transform : {})
      .filter(([key]) => key !== name)) } }));
  return { ...doc, extras: { ...doc.extras, transform: list }, animations,
    skins: withoutSkinConstraint(doc, 'transform', name) };
}
import { nextConstraintOrder } from './constraint-order';
