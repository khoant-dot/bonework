import { curvePercent } from './curve';
import { parseCurveJson } from '../io/spine-json/curves';
import type { Id } from './ids';
import type { Animation, MeshAttachment, SkeletonDoc } from './model';
import { deformTimelineMesh } from './deform-attachment';

type Raw = Record<string, unknown>;
const record = (value: unknown): value is Raw => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value: unknown, key: string): unknown => record(value) && Object.hasOwn(value, key) ? value[key] : undefined;
const keyTime = (key: Raw): number => key.time === undefined ? 0 : typeof key.time === 'number' ? key.time : NaN;
const count = (mesh: MeshAttachment): number => mesh.vertices.weighted
  ? mesh.vertices.influences.reduce((n, v) => n + v.boneIds.length * 2, 0) : mesh.vertices.xy.length;

function keys(anim: Animation | null, skin: string, slot: string, attachment: string): Raw[] {
  const raw = own(own(own(own(anim?.preserved, 'deform'), skin), slot), attachment);
  return Array.isArray(raw) ? raw.filter(record).slice().sort((a, b) => keyTime(a) - keyTime(b)) : [];
}

function values(key: Raw, length: number): number[] {
  const out = Array<number>(length).fill(0);
  if (!Array.isArray(key.vertices)) return out;
  const offset = typeof key.offset === 'number' && Number.isInteger(key.offset) ? key.offset : 0;
  key.vertices.forEach((value, i) => {
    if (offset + i >= 0 && offset + i < length && typeof value === 'number' && Number.isFinite(value)) out[offset + i] = value;
  });
  return out;
}

/** Spine deform vertices are per-coordinate offsets; absent keys leave the setup mesh unchanged. */
export function deformAt(anim: Animation | null, skin: string, slot: string, attachment: string,
  mesh: MeshAttachment, time: number): number[] {
  const length = count(mesh);
  const list = keys(anim, skin, slot, attachment);
  let left = -1;
  for (let i = 0; i < list.length; i++) {
    const at = keyTime(list[i]);
    if (Number.isFinite(at) && at <= time) left = i;
  }
  if (left < 0) return Array<number>(length).fill(0);
  const a = values(list[left], length);
  if (left === list.length - 1) return a;
  const t0 = keyTime(list[left]), t1 = keyTime(list[left + 1]);
  if (!(t1 > t0)) return a;
  let p = (time - t0) / (t1 - t0);
  try { p = curvePercent(parseCurveJson(list[left], 'deform'), p); } catch { /* Keep malformed imported curves readable. */ }
  const b = values(list[left + 1], length);
  return a.map((value, i) => value + (b[i] - value) * p);
}

export interface DeformStackLayer {
  animation: Animation;
  time: number;
  alpha: number;
  blend: 'replace' | 'add';
}

export type DeformContext =
  | { animation: Animation; time: number }
  | { mode: 'crossfade' | 'layer'; from: Animation; fromTime: number; to: Animation; toTime: number; alpha: number }
  | { mode: 'stack'; base: { animation: Animation; time: number }; layers: readonly DeformStackLayer[] };

export function hasDeformKeyAt(anim: Animation | null, skin: string, slot: string, attachment: string, time: number): boolean {
  return keys(anim, skin, slot, attachment).some(key => {
    const at = keyTime(key);
    return Number.isFinite(at) && at <= time;
  });
}

/** Resolve mesh/polygon/path deform offsets for a single animation or a mixed pose context. */
export function poseDeformAt(context: DeformContext | undefined, skin: string, slot: string, attachment: string,
  mesh: MeshAttachment): number[] | undefined {
  if (!context) return undefined;
  if ('animation' in context) return deformAt(context.animation, skin, slot, attachment, mesh, context.time);
  if (context.mode === 'stack') {
    const out = deformAt(context.base.animation, skin, slot, attachment, mesh, context.base.time).slice();
    for (const layer of context.layers) {
      const alpha = Math.max(0, Math.min(1, layer.alpha));
      if (alpha <= 0 || !hasDeformKeyAt(layer.animation, skin, slot, attachment, layer.time)) continue;
      const overlay = deformAt(layer.animation, skin, slot, attachment, mesh, layer.time);
      if (layer.blend === 'add') {
        for (let i = 0; i < out.length; i++) out[i] += overlay[i] * alpha;
      } else if (alpha >= 1) {
        for (let i = 0; i < out.length; i++) out[i] = overlay[i];
      } else {
        for (let i = 0; i < out.length; i++) out[i] += (overlay[i] - out[i]) * alpha;
      }
    }
    return out;
  }
  const alpha = Math.max(0, Math.min(1, context.alpha));
  if (alpha <= 0) return deformAt(context.from, skin, slot, attachment, mesh, context.fromTime);
  if (context.mode === 'crossfade') {
    if (alpha >= 1) return deformAt(context.to, skin, slot, attachment, mesh, context.toTime);
    const a = deformAt(context.from, skin, slot, attachment, mesh, context.fromTime);
    const b = deformAt(context.to, skin, slot, attachment, mesh, context.toTime);
    return a.map((value, i) => value + (b[i] - value) * alpha);
  }
  const base = deformAt(context.from, skin, slot, attachment, mesh, context.fromTime);
  if (!hasDeformKeyAt(context.to, skin, slot, attachment, context.toTime)) return base;
  const overlay = deformAt(context.to, skin, slot, attachment, mesh, context.toTime);
  if (alpha >= 1) return overlay;
  return base.map((value, i) => value + (overlay[i] - value) * alpha);
}

export function deformKeys(anim: Animation | null, skin: string, slot: string, attachment: string): readonly { time: number }[] {
  return keys(anim, skin, slot, attachment).filter(key => Number.isFinite(keyTime(key)))
    .map(key => ({ ...key, time: keyTime(key) }));
}

/** Store a complete offset frame, preserving other skins, slots, attachments and animation sections. */
export function setDeformKey(doc: SkeletonDoc, animId: Id, skinId: Id, slotId: Id, attachment: string,
  time: number, offsets?: number[]): SkeletonDoc {
  const animIndex = doc.animations.findIndex(a => a.id === animId);
  const skin = doc.skins.find(s => s.id === skinId);
  const slot = doc.slots.find(s => s.id === slotId);
  const mesh = deformTimelineMesh(doc, skin, slotId, attachment);
  if (animIndex < 0 || !skin || !slot || !mesh) throw new Error('Deform attachment or animation no longer exists.');
  const oldFfd = own(own(own(own(doc.animations[animIndex].preserved, 'ffd'), skin.name), slot.name), attachment);
  if (Array.isArray(oldFfd) && oldFfd.length) throw new Error('Legacy FFD keys cannot yet be edited; preserve them or convert the source before editing.');
  if (!Number.isFinite(time) || time < 0) throw new Error('Invalid deform key time.');
  const vertices = offsets ?? deformAt(doc.animations[animIndex], skin.name, slot.name, attachment, mesh, time);
  if (vertices.length !== count(mesh) || vertices.some(v => !Number.isFinite(v))) throw new Error('Invalid deform coordinates.');
  const animation = doc.animations[animIndex];
  const root = record(animation.preserved.deform) ? animation.preserved.deform : {};
  const bySkin = record(own(root, skin.name)) ? own(root, skin.name) as Raw : {};
  const bySlot = record(own(bySkin, slot.name)) ? own(bySkin, slot.name) as Raw : {};
  const before = keys(animation, skin.name, slot.name, attachment);
  const existing = before.find(k => keyTime(k) === time);
  const nextKeys = [...before.filter(k => keyTime(k) !== time),
    { time, vertices: vertices.slice(), ...(existing && Object.hasOwn(existing, 'curve') ? { curve: existing.curve } : {}) }]
    .sort((a, b) => keyTime(a) - keyTime(b));
  const nextSlot = Object.fromEntries([...Object.entries(bySlot).filter(([key]) => key !== attachment), [attachment, nextKeys]]);
  const nextSkin = Object.fromEntries([...Object.entries(bySkin).filter(([key]) => key !== slot.name), [slot.name, nextSlot]]);
  const nextRoot = Object.fromEntries([...Object.entries(root).filter(([key]) => key !== skin.name), [skin.name, nextSkin]]);
  const animations = doc.animations.slice();
  animations[animIndex] = { ...animation, preserved: { ...animation.preserved, deform: nextRoot } };
  return { ...doc, animations };
}

export function setUnweightedDeformVertexKey(doc: SkeletonDoc, animId: Id, skinId: Id, slotId: Id,
  attachment: string, time: number, vertex: number, x: number, y: number): SkeletonDoc {
  const skin = doc.skins.find(s => s.id === skinId);
  const slot = doc.slots.find(s => s.id === slotId);
  const mesh = deformTimelineMesh(doc, skin, slotId, attachment);
  const anim = doc.animations.find(a => a.id === animId);
  if (!skin || !slot || !anim || !mesh || mesh.vertices.weighted) throw new Error('Choose an unweighted deform attachment.');
  if (!Number.isInteger(vertex) || vertex < 0 || vertex >= mesh.vertices.xy.length / 2 || !Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error('Invalid deform vertex.');
  }
  const offsets = deformAt(anim, skin.name, slot.name, attachment, mesh, time);
  offsets[vertex * 2] = x - mesh.vertices.xy[vertex * 2];
  offsets[vertex * 2 + 1] = y - mesh.vertices.xy[vertex * 2 + 1];
  return setDeformKey(doc, animId, skinId, slotId, attachment, time, offsets);
}

export function removeDeformKey(doc: SkeletonDoc, animId: Id, skinId: Id, slotId: Id,
  attachment: string, time: number): SkeletonDoc {
  const anim = doc.animations.find(a => a.id === animId);
  const skin = doc.skins.find(s => s.id === skinId), slot = doc.slots.find(s => s.id === slotId);
  if (!anim || !skin || !slot) return doc;
  const list = keys(anim, skin.name, slot.name, attachment).filter(k => keyTime(k) !== time);
  const root = record(anim.preserved.deform) ? anim.preserved.deform : {};
  const bySkin = record(own(root, skin.name)) ? own(root, skin.name) as Raw : {};
  const bySlot = record(own(bySkin, slot.name)) ? own(bySkin, slot.name) as Raw : {};
  const nextSlot = Object.fromEntries([...Object.entries(bySlot).filter(([key]) => key !== attachment), [attachment, list]]);
  const nextSkin = Object.fromEntries([...Object.entries(bySkin).filter(([key]) => key !== slot.name), [slot.name, nextSlot]]);
  const next = Object.fromEntries([...Object.entries(root).filter(([key]) => key !== skin.name), [skin.name, nextSkin]]);
  return { ...doc, animations: doc.animations.map(a => a.id === animId
    ? { ...a, preserved: { ...a.preserved, deform: next } } : a) };
}
