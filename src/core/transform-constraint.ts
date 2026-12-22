import type { Id } from './ids';
import type { Animation, SkeletonDoc, Skin } from './model';
import { syncLocalFromWorld, transformPoint, updateWorldBranch, type Pose } from './pose';
import { constraintTimeline, finite, record, sampleConstraintValues, skinAllowsConstraint, withoutSkinConstraint, type Raw } from './constraint-values';
import { wrapDeg } from './math';

const MIX = ['rotateMix', 'translateMix', 'scaleMix', 'shearMix'] as const;
export type TransformMix = typeof MIX[number];

export interface TransformConstraintInfo {
  name: string; boneIds: Id[]; targetId: Id; order: number; local: boolean; relative: boolean;
  rotation: number; x: number; y: number; scaleX: number; scaleY: number; shearY: number;
  rotateMix: number; translateMix: number; scaleMix: number; shearMix: number; supported: boolean;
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
      scaleMix: finite(raw.scaleMix, 1), shearMix: finite(raw.shearMix, 1), supported: true,
      skinRequired: raw.skin === true }];
  }).sort((a, b) => a.order - b.order);
}

export function transformMixAt(info: TransformConstraintInfo, anim: Animation | null, time: number): Record<TransformMix, number> {
  const values = sampleConstraintValues(constraintTimeline(anim, 'transform', info.name), time, info as unknown as Raw, MIX);
  return { rotateMix: finite(values.rotateMix, info.rotateMix), translateMix: finite(values.translateMix, info.translateMix),
    scaleMix: finite(values.scaleMix, info.scaleMix), shearMix: finite(values.shearMix, info.shearMix) };
}

function angle(x: number, y: number): number { return Math.atan2(y, x) * 180 / Math.PI; }
function length(x: number, y: number): number { return Math.hypot(x, y); }

/** Preview the four mix channels, including world/local and absolute/relative modes. */
export function applyTransformConstraint(doc: SkeletonDoc, pose: Pose, anim: Animation | null,
  time: number, info: TransformConstraintInfo, skin: Skin | null = null, mixOverride?: Record<TransformMix, number>): void {
  if (!info.supported) return;
  if (!skinAllowsConstraint(skin, 'transform', info.name, info.skinRequired)) return;
  const targetIndex = doc.bones.findIndex(b => b.id === info.targetId);
  if (targetIndex < 0 || !pose.activeBones[targetIndex]) return;
  const mix = mixOverride ?? transformMixAt(info, anim, time);
  for (const id of info.boneIds) {
    const index = doc.bones.findIndex(b => b.id === id);
    if (index < 0 || index === targetIndex) continue;
    const targetWorld = { ...pose.world[targetIndex] };
    if (info.local) {
      const b = pose.locals[index], t = pose.locals[targetIndex];
      b.rotation += (info.relative ? t.rotation + info.rotation : wrapDeg(t.rotation + info.rotation - b.rotation)) * mix.rotateMix;
      b.x += (info.relative ? t.x + info.x : t.x + info.x - b.x) * mix.translateMix;
      b.y += (info.relative ? t.y + info.y : t.y + info.y - b.y) * mix.translateMix;
      b.scaleX = info.relative ? b.scaleX * (1 + (t.scaleX - 1 + info.scaleX) * mix.scaleMix)
        : b.scaleX + (t.scaleX + info.scaleX - b.scaleX) * mix.scaleMix;
      b.scaleY = info.relative ? b.scaleY * (1 + (t.scaleY - 1 + info.scaleY) * mix.scaleMix)
        : b.scaleY + (t.scaleY + info.scaleY - b.scaleY) * mix.scaleMix;
      b.shearY += (info.relative ? t.shearY + info.shearY : wrapDeg(t.shearY + info.shearY - b.shearY)) * mix.shearMix;
      updateWorldBranch(doc, pose, index, true);
      continue;
    }
    const w = pose.world[index];
    if (mix.rotateMix !== 0) {
      const delta = info.relative ? angle(targetWorld.a, targetWorld.c) + info.rotation
        : wrapDeg(angle(targetWorld.a, targetWorld.c) + info.rotation - angle(w.a, w.c));
      const rad = delta * mix.rotateMix * Math.PI / 180;
      const cos = Math.cos(rad), sin = Math.sin(rad);
      const { a, b, c, d } = w;
      w.a = cos * a - sin * c; w.c = sin * a + cos * c;
      w.b = cos * b - sin * d; w.d = sin * b + cos * d;
    }
    if (mix.translateMix !== 0) {
      const [tx, ty] = transformPoint(targetWorld, info.x, info.y);
      w.worldX += (info.relative ? tx : tx - w.worldX) * mix.translateMix;
      w.worldY += (info.relative ? ty : ty - w.worldY) * mix.translateMix;
    }
    if (mix.scaleMix !== 0) {
      const bx = length(w.a, w.c), by = length(w.b, w.d);
      const tx = length(targetWorld.a, targetWorld.c), ty = length(targetWorld.b, targetWorld.d);
      const sx = info.relative ? 1 + (tx - 1 + info.scaleX) * mix.scaleMix
        : bx > 1e-8 ? 1 + (tx - bx + info.scaleX) * mix.scaleMix / bx : 1;
      const sy = info.relative ? 1 + (ty - 1 + info.scaleY) * mix.scaleMix
        : by > 1e-8 ? 1 + (ty - by + info.scaleY) * mix.scaleMix / by : 1;
      w.a *= sx; w.c *= sx; w.b *= sy; w.d *= sy;
    }
    if (mix.shearMix !== 0) {
      const current = wrapDeg(angle(w.b, w.d) - angle(w.a, w.c));
      const target = wrapDeg(angle(targetWorld.b, targetWorld.d) - angle(targetWorld.a, targetWorld.c));
      const delta = info.relative ? target - 90 + info.shearY : wrapDeg(target - current + info.shearY);
      const rad = (angle(w.b, w.d) + delta * mix.shearMix) * Math.PI / 180;
      const size = length(w.b, w.d); w.b = Math.cos(rad) * size; w.d = Math.sin(rad) * size;
    }
    syncLocalFromWorld(doc, pose, index);
    updateWorldBranch(doc, pose, index, false);
  }
}

export function addTransformConstraint(doc: SkeletonDoc, boneIds: Id[], targetId: Id): SkeletonDoc {
  const target = doc.bones.find(b => b.id === targetId), bones = boneIds.map(id => doc.bones.find(b => b.id === id));
  if (!target || bones.length === 0 || bones.some(b => !b || b.id === targetId)) throw new Error('Choose different target and constrained bones.');
  const names = new Set((doc.extras.transform ?? []).filter(record).map(v => v.name));
  let name = 'transform', n = 2; while (names.has(name)) name = `transform${n++}`;
  const raw = { name, order: nextConstraintOrder(doc),
    bones: bones.map(b => b!.name), target: target.name, rotateMix: 1, translateMix: 1, scaleMix: 1, shearMix: 1 };
  return { ...doc, extras: { ...doc.extras, transform: [...(doc.extras.transform ?? []), raw] } };
}

/** Change the setup values of a transform constraint, or with `targetId` the bone it follows. */
export function changeTransformConstraint(doc: SkeletonDoc, name: string, patch: Partial<Record<TransformMix | 'rotation' | 'x' | 'y' | 'scaleX' | 'scaleY' | 'shearY', number>> & { local?: boolean; relative?: boolean; targetId?: Id }): SkeletonDoc {
  const index = (doc.extras.transform ?? []).findIndex(v => record(v) && v.name === name);
  if (index < 0) throw new Error('Transform constraint no longer exists.');
  const { targetId, ...values } = patch;
  for (const [key, value] of Object.entries(values)) if (typeof value === 'number' && (!Number.isFinite(value)
    || (MIX.includes(key as TransformMix) && (value < 0 || value > 1)))) throw new Error(`Invalid ${key}.`);
  const list = doc.extras.transform!.slice(), raw = list[index] as Raw;
  const target = targetId === undefined ? undefined : doc.bones.find(b => b.id === targetId);
  if (targetId !== undefined && !target) throw new Error('Transform target no longer exists.');
  if (target && Array.isArray(raw.bones) && raw.bones.includes(target.name)) throw new Error('Choose different target and constrained bones.');
  list[index] = { ...raw, ...values, ...(target ? { target: target.name } : {}) };
  return { ...doc, extras: { ...doc.extras, transform: list } };
}

export function setTransformMixKey(doc: SkeletonDoc, animId: Id, name: string, time: number,
  mix: Record<TransformMix, number>): SkeletonDoc {
  if (!Number.isFinite(time) || time < 0 || MIX.some(key => !Number.isFinite(mix[key]) || mix[key] < 0 || mix[key] > 1)) throw new Error('Invalid transform key.');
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
