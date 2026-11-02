import { constraintTimeline, finite, record, sampleConstraintValues, skinAllowsConstraint, withoutSkinConstraint, type Raw } from './constraint-values';
import type { Id } from './ids';
import { wrapDeg } from './math';
import { createSlot, type Animation, type MeshAttachment, type SkeletonDoc, type Skin } from './model';
import { inverseTransformPoint, updateWorldBranch, type Pose } from './pose';
import { meshWorldVertices } from './vertices';
import { decodeMeshVertices } from '../io/spine-json/mesh';
import { deformAt } from './deform';

export interface PathConstraintInfo {
  name: string; boneIds: Id[]; targetSlotId: Id; order: number;
  positionMode: 'fixed' | 'percent'; spacingMode: 'fixed' | 'length' | 'percent';
  rotateMode: 'tangent' | 'chain' | 'chainScale'; rotation: number;
  position: number; spacing: number; rotateMix: number; translateMix: number; supported: boolean;
  skinRequired: boolean;
}

export function pathConstraints(doc: SkeletonDoc): PathConstraintInfo[] {
  const bones = new Map(doc.bones.map(b => [b.name, b]));
  const slots = new Map(doc.slots.map(s => [s.name, s]));
  return (doc.extras.path ?? []).flatMap(raw => {
    if (!record(raw) || typeof raw.name !== 'string' || !Array.isArray(raw.bones) || typeof raw.target !== 'string') return [];
    const target = slots.get(raw.target), controlled = raw.bones.map(name => bones.get(String(name)));
    if (!target || controlled.length === 0 || controlled.some(b => !b)) return [];
    const spacingMode: PathConstraintInfo['spacingMode'] = raw.spacingMode === 'fixed' || raw.spacingMode === 'percent'
      ? raw.spacingMode : 'length';
    const rotateMode: PathConstraintInfo['rotateMode'] = raw.rotateMode === 'chain' || raw.rotateMode === 'chainScale'
      ? raw.rotateMode : 'tangent';
    return [{ name: raw.name, boneIds: controlled.map(b => b!.id), targetSlotId: target.id, order: finite(raw.order, 0),
      positionMode: raw.positionMode === 'fixed' ? 'fixed' as const : 'percent' as const,
      spacingMode, rotateMode,
      rotation: finite(raw.rotation, 0), position: finite(raw.position, 0), spacing: finite(raw.spacing, 0),
      rotateMix: finite(raw.rotateMix, 1), translateMix: finite(raw.translateMix, 1), supported: true,
      skinRequired: raw.skin === true }];
  }).sort((a, b) => a.order - b.order);
}

export function pathValuesAt(info: PathConstraintInfo, anim: Animation | null, time: number) {
  const position = sampleConstraintValues(constraintTimeline(anim, 'path', info.name, 'position'), time,
    { position: info.position }, ['position']);
  const spacing = sampleConstraintValues(constraintTimeline(anim, 'path', info.name, 'spacing'), time,
    { spacing: info.spacing }, ['spacing']);
  const mix = sampleConstraintValues(constraintTimeline(anim, 'path', info.name, 'mix'), time,
    { rotateMix: info.rotateMix, translateMix: info.translateMix }, ['rotateMix', 'translateMix']);
  return { position: finite(position.position, info.position), spacing: finite(spacing.spacing, info.spacing),
    rotateMix: finite(mix.rotateMix, info.rotateMix), translateMix: finite(mix.translateMix, info.translateMix) };
}

interface Sample { x: number; y: number; angle: number; length: number }
function cubic(a: number, b: number, c: number, d: number, t: number) {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
}

function samplesForPath(doc: SkeletonDoc, pose: Pose, skin: Skin, slotId: Id): { samples: Sample[]; closed: boolean } | null {
  const slot = doc.slots.find(s => s.id === slotId);
  const state = slot && pose.slots[doc.slots.indexOf(slot)];
  if (!slot || !state?.attachmentKey) return null;
  const entry = skin.entries.find(e => e.slotId === slotId && e.key === state.attachmentKey)
    ?? doc.skins[0]?.entries.find(e => e.slotId === slotId && e.key === state.attachmentKey);
  const raw = entry?.attachment.type === 'preserved' && entry.attachment.spineType === 'path' ? entry.attachment.raw : null;
  if (!raw || !Array.isArray(raw.vertices) || !Number.isInteger(raw.vertexCount)) return null;
  const closed = raw.closed === true;
  const count = raw.vertexCount as number;
  if (count < 6 || (closed ? count % 3 !== 0 : (count - 3) % 3 !== 0)) return null;
  const numbers = raw.vertices;
  if (numbers.some(value => typeof value !== 'number' || !Number.isFinite(value))) return null;
  let vertices;
  try { vertices = decodeMeshVertices(numbers as number[], count * 2, doc.bones.map(b => b.id)); }
  catch { return null; }
  const boneIndex = doc.bones.findIndex(b => b.id === slot.boneId);
  if (boneIndex < 0) return null;
  const fake: MeshAttachment = { type: 'mesh', name: state.attachmentKey, color: { r: 1, g: 1, b: 1, a: 1 },
    uvs: Array(count * 2).fill(0), triangles: [], vertices, hull: 0 };
  const source = skin.entries.some(item => item.slotId === slotId && item.key === state.attachmentKey)
    ? skin : doc.skins[0];
  const deform = pose.deformContext && source
    ? deformAt(pose.deformContext.animation, source.name, slot.name, state.attachmentKey,
      fake, pose.deformContext.time) : undefined;
  const world = meshWorldVertices(doc, pose, fake, pose.world[boneIndex], deform);
  const points = Array.from({ length: closed ? count + 1 : count - 2 }, (_, i): [number, number] => {
    const index = (i + 1) % count;
    return [world[index * 2], world[index * 2 + 1]];
  });
  const samples: Sample[] = [];
  let distance = 0;
  for (let curve = 0; curve + 3 < points.length; curve += 3) {
    const [p0, p1, p2, p3] = points.slice(curve, curve + 4);
    for (let step = curve === 0 ? 0 : 1; step <= 24; step++) {
      const t = step / 24;
      const x = cubic(p0[0], p1[0], p2[0], p3[0], t);
      const y = cubic(p0[1], p1[1], p2[1], p3[1], t);
      const previous = samples.at(-1);
      if (previous) distance += Math.hypot(x - previous.x, y - previous.y);
      const dx = 3 * (1 - t) ** 2 * (p1[0] - p0[0]) + 6 * (1 - t) * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0]);
      const dy = 3 * (1 - t) ** 2 * (p1[1] - p0[1]) + 6 * (1 - t) * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1]);
      samples.push({ x, y, angle: Math.atan2(dy, dx) * 180 / Math.PI, length: distance });
    }
  }
  return { samples, closed };
}

function atDistance(samples: Sample[], distance: number, closed: boolean): Sample {
  const first = samples[0], last = samples[samples.length - 1];
  if (closed && last.length > 1e-8) distance = ((distance % last.length) + last.length) % last.length;
  if (distance <= 0) {
    const rad = first.angle * Math.PI / 180;
    return { ...first, x: first.x + distance * Math.cos(rad), y: first.y + distance * Math.sin(rad) };
  }
  if (distance >= last.length) {
    const extra = distance - last.length, rad = last.angle * Math.PI / 180;
    return { ...last, x: last.x + extra * Math.cos(rad), y: last.y + extra * Math.sin(rad) };
  }
  let lo = 0, hi = samples.length - 1;
  while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (samples[mid].length < distance) lo = mid; else hi = mid; }
  const a = samples[lo], b = samples[hi], p = (distance - a.length) / Math.max(1e-8, b.length - a.length);
  return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p,
    angle: a.angle + wrapDeg(b.angle - a.angle) * p, length: distance };
}

/** Preview cubic path attachments in fixed/percent position and spacing modes. */
export function applyPathConstraint(doc: SkeletonDoc, pose: Pose, anim: Animation | null, time: number,
  info: PathConstraintInfo, skin: Skin): void {
  if (!info.supported) return;
  if (!skinAllowsConstraint(skin, 'path', info.name, info.skinRequired)) return;
  if (!isSlotActive(doc, pose, doc.slots.findIndex(slot => slot.id === info.targetSlotId))) return;
  const path = samplesForPath(doc, pose, skin, info.targetSlotId);
  if (!path || path.samples.length < 2) return;
  const { samples, closed } = path;
  const settings = pathValuesAt(info, anim, time);
  const total = samples.at(-1)!.length;
  let position = info.positionMode === 'percent' ? settings.position * total : settings.position;
  for (const id of info.boneIds) {
    const index = doc.bones.findIndex(b => b.id === id);
    if (index < 0) continue;
    const bone = doc.bones[index], w = pose.world[index], local = pose.locals[index];
    const current = atDistance(samples, position, closed);
    let spacing = info.spacingMode === 'percent' ? settings.spacing * total
      : info.spacingMode === 'length' ? Math.hypot(w.a, w.c) * bone.length + settings.spacing : settings.spacing;
    if (!Number.isFinite(spacing)) spacing = 0;
    const next = atDistance(samples, position + spacing, closed);
    const desired = info.rotateMode === 'tangent' || Math.abs(spacing) < 1e-8 ? current.angle
      : Math.atan2(next.y - current.y, next.x - current.x) * 180 / Math.PI;
    const parent = bone.parentId ? doc.bones.findIndex(b => b.id === bone.parentId) : -1;
    let tx = current.x, ty = current.y;
    if (parent >= 0) {
      try { [tx, ty] = inverseTransformPoint(pose.world[parent], tx, ty); } catch { continue; }
    }
    local.x += (tx - local.x) * settings.translateMix;
    local.y += (ty - local.y) * settings.translateMix;
    local.rotation += wrapDeg(desired + info.rotation - Math.atan2(w.c, w.a) * 180 / Math.PI) * settings.rotateMix;
    if (info.rotateMode === 'chainScale' && bone.length > 1e-8) {
      const currentLength = Math.hypot(w.a, w.c) * bone.length;
      if (currentLength > 1e-8) local.scaleX *= 1 + (Math.hypot(next.x - current.x, next.y - current.y) / currentLength - 1) * settings.rotateMix;
    }
    updateWorldBranch(doc, pose, index, true);
    position += spacing;
  }
}

export function addPathSlot(doc: SkeletonDoc, boneId: Id, closed = false): SkeletonDoc {
  if (!doc.bones.some(b => b.id === boneId)) throw new Error('Choose a bone for the path.');
  const names = new Set(doc.slots.map(s => s.name));
  let name = 'path', n = 2; while (names.has(name)) name = `path${n++}`;
  const slot = createSlot(name, boneId, { attachmentName: name });
  const raw = closed ? { type: 'path', vertexCount: 6, closed: true, constantSpeed: true,
    vertices: [0, -20, -20, 0, 0, 20, 20, 20, 20, 0, 20, -20], lengths: [54.1902, 108.3804] }
    : { type: 'path', vertexCount: 6, closed: false, constantSpeed: true,
      vertices: [-20, 0, 0, 0, 20, 0, 40, 0, 60, 0, 80, 0], lengths: [60] };
  const skins = doc.skins.map((skin, index) => index === 0 ? { ...skin,
    entries: [...skin.entries, { slotId: slot.id, key: name,
      attachment: { type: 'preserved' as const, spineType: 'path', raw } }] } : skin);
  return { ...doc, slots: [...doc.slots, slot], skins };
}

export function addPathConstraint(doc: SkeletonDoc, boneIds: Id[], targetSlotId: Id): SkeletonDoc {
  const slot = doc.slots.find(s => s.id === targetSlotId), bones = boneIds.map(id => doc.bones.find(b => b.id === id));
  if (!slot || bones.length === 0 || bones.some(b => !b)) throw new Error('Choose constrained bones and a target path slot.');
  let targetBone = doc.bones.find(b => b.id === slot.boneId);
  while (targetBone) {
    if (boneIds.includes(targetBone.id)) throw new Error('The path target must be outside the constrained bone branch.');
    targetBone = doc.bones.find(b => b.id === targetBone!.parentId);
  }
  for (const skin of doc.skins) for (const entry of skin.entries) {
    if (entry.slotId !== slot.id || entry.attachment.type !== 'preserved' || entry.attachment.spineType !== 'path') continue;
    const { vertices, vertexCount } = entry.attachment.raw;
    if (!Array.isArray(vertices) || !Number.isInteger(vertexCount) || vertices.some(value => typeof value !== 'number' || !Number.isFinite(value))) continue;
    let decoded;
    try { decoded = decodeMeshVertices(vertices as number[], Number(vertexCount) * 2, doc.bones.map(bone => bone.id)); }
    catch { continue; }
    if (!decoded.weighted) continue;
    for (const influence of decoded.influences) for (const id of influence.boneIds) {
      let bone = doc.bones.find(item => item.id === id);
      while (bone) {
        if (boneIds.includes(bone.id)) throw new Error('Path influence bones must be outside the constrained bone branch.');
        bone = doc.bones.find(item => item.id === bone!.parentId);
      }
    }
  }
  if (!doc.skins.some(skin => skin.entries.some(e => e.slotId === slot.id && e.attachment.type === 'preserved' && e.attachment.spineType === 'path'))) {
    throw new Error('Target slot needs a path attachment.');
  }
  const names = new Set((doc.extras.path ?? []).filter(record).map(v => v.name));
  let name = 'pathConstraint', n = 2; while (names.has(name)) name = `pathConstraint${n++}`;
  const raw = { name, order: (doc.extras.ik?.length ?? 0) + (doc.extras.transform?.length ?? 0) + (doc.extras.path?.length ?? 0),
    bones: bones.map(b => b!.name), target: slot.name, positionMode: 'fixed', spacingMode: 'fixed',
    rotateMode: 'tangent', position: 0, spacing: 0, rotateMix: 1, translateMix: 1 };
  return { ...doc, extras: { ...doc.extras, path: [...(doc.extras.path ?? []), raw] } };
}

export function changePathConstraint(doc: SkeletonDoc, name: string, patch: Partial<Pick<PathConstraintInfo,
  'position' | 'spacing' | 'rotateMix' | 'translateMix' | 'rotation' | 'positionMode' | 'spacingMode' | 'rotateMode'>>): SkeletonDoc {
  const index = (doc.extras.path ?? []).findIndex(v => record(v) && v.name === name);
  if (index < 0) throw new Error('Path constraint no longer exists.');
  for (const [key, value] of Object.entries(patch)) if (typeof value === 'number' && (!Number.isFinite(value)
    || ((key === 'rotateMix' || key === 'translateMix') && (value < 0 || value > 1)))) throw new Error(`Invalid ${key}.`);
  const list = doc.extras.path!.slice(); list[index] = { ...(list[index] as Raw), ...patch };
  return { ...doc, extras: { ...doc.extras, path: list } };
}

export type PathKeyChannel = 'position' | 'spacing' | 'mix';
export function setPathConstraintKey(doc: SkeletonDoc, animId: Id, name: string, channel: PathKeyChannel,
  time: number, values: Raw): SkeletonDoc {
  const index = doc.animations.findIndex(a => a.id === animId);
  if (index < 0 || !Number.isFinite(time) || time < 0) throw new Error('Invalid path key.');
  const anim = doc.animations[index], root = record(anim.preserved.path) ? anim.preserved.path : {};
  const byName = record(root[name]) ? root[name] as Raw : {};
  const before = constraintTimeline(anim, 'path', name, channel);
  const existing = before.find(k => k.time === time);
  const allowed = channel === 'mix' ? ['rotateMix', 'translateMix'] : [channel];
  const filtered = Object.fromEntries(Object.entries(values).filter(([key]) => allowed.includes(key)));
  if (Object.values(filtered).some(value => typeof value !== 'number' || !Number.isFinite(value)
    || ((channel === 'mix') && (value < 0 || value > 1)))) throw new Error('Invalid path key value.');
  const keys = [...before.filter(k => k.time !== time), { ...(existing ?? {}), ...filtered, time }]
    .sort((a, b) => finite(a.time, 0) - finite(b.time, 0));
  const nextName = Object.fromEntries([...Object.entries(byName).filter(([key]) => key !== channel), [channel, keys]]);
  const path = Object.fromEntries([...Object.entries(root).filter(([key]) => key !== name), [name, nextName]]);
  const animations = doc.animations.slice();
  animations[index] = { ...anim, preserved: { ...anim.preserved, path } };
  return { ...doc, animations };
}

export function removePathConstraintKey(doc: SkeletonDoc, animId: Id, name: string,
  channel: PathKeyChannel, time: number): SkeletonDoc {
  const index = doc.animations.findIndex(a => a.id === animId);
  if (index < 0) return doc;
  const animations = doc.animations.slice(), anim = animations[index];
  const root = record(anim.preserved.path) ? anim.preserved.path : {};
  const byName = record(root[name]) ? root[name] as Raw : {};
  const keys = constraintTimeline(anim, 'path', name, channel).filter(key => key.time !== time);
  const nextName = Object.fromEntries([...Object.entries(byName).filter(([key]) => key !== channel), [channel, keys]]);
  const path = Object.fromEntries([...Object.entries(root).filter(([key]) => key !== name), [name, nextName]]);
  animations[index] = { ...anim, preserved: { ...anim.preserved, path } };
  return { ...doc, animations };
}

export function removePathConstraint(doc: SkeletonDoc, name: string): SkeletonDoc {
  const list = (doc.extras.path ?? []).filter(v => !record(v) || v.name !== name);
  if (list.length === (doc.extras.path ?? []).length) return doc;
  const animations = doc.animations.map(anim => ({ ...anim, preserved: { ...anim.preserved,
    path: Object.fromEntries(Object.entries(record(anim.preserved.path) ? anim.preserved.path : {})
      .filter(([key]) => key !== name)) } }));
  return { ...doc, extras: { ...doc.extras, path: list }, animations,
    skins: withoutSkinConstraint(doc, 'path', name) };
}
import { isSlotActive } from './skin-activation';
