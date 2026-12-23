import { withNewSlot } from './add-slot';
import { wrapOnce, type ConstraintPass } from './constraint-pass';
import { constraintBoneNames, constraintTimeline, finite, record, sampleConstraintValues, withoutSkinConstraint, type Raw } from './constraint-values';
import type { Id } from './ids';
import { createSlot, type Animation, type MeshAttachment, type SkeletonDoc, type Skin } from './model';
import { meshWorldVertices } from './vertices';
import { decodeMeshVertices } from '../io/spine-json/mesh';
import { poseDeformAt } from './deform';
import { getIndex, ownSkinEntry } from './lookup';
import type { Pose } from './pose';
import { isSlotActive } from './skin-activation';
import { skinAttachmentSource } from './skin-preview';

export interface PathConstraintInfo {
  name: string; boneIds: Id[]; targetSlotId: Id; order: number;
  positionMode: 'fixed' | 'percent'; spacingMode: 'fixed' | 'length' | 'percent';
  rotateMode: 'tangent' | 'chain' | 'chainScale'; rotation: number;
  position: number; spacing: number; rotateMix: number; translateMix: number;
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
      rotateMix: finite(raw.rotateMix, 1), translateMix: finite(raw.translateMix, 1),
      skinRequired: raw.skin === true }];
  }).sort((a, b) => a.order - b.order);
}

export interface PathPoseValues { position: number; spacing: number; rotateMix: number; translateMix: number }

export function pathValuesAt(info: PathConstraintInfo, anim: Animation | null, time: number): PathPoseValues {
  const position = sampleConstraintValues(constraintTimeline(anim, 'path', info.name, 'position'), time,
    { position: info.position }, ['position']);
  const spacing = sampleConstraintValues(constraintTimeline(anim, 'path', info.name, 'spacing'), time,
    { spacing: info.spacing }, ['spacing']);
  const mix = sampleConstraintValues(constraintTimeline(anim, 'path', info.name, 'mix'), time,
    { rotateMix: info.rotateMix, translateMix: info.translateMix }, ['rotateMix', 'translateMix']);
  return { position: finite(position.position, info.position), spacing: finite(spacing.spacing, info.spacing),
    rotateMix: finite(mix.rotateMix, info.rotateMix), translateMix: finite(mix.translateMix, info.translateMix) };
}

type Point = readonly [number, number];
interface PathPoint { x: number; y: number; angle: number }
/** A path attachment as posed: anchors and handles of its cubic curves in world space, anchor first. */
interface PathShape { points: Point[]; closed: boolean; constantSpeed: boolean; setupLengths: number[] }
const TINY = 1e-5;

/** The path attachment that a slot shows in a pose, decoded. */
function shownPath(doc: SkeletonDoc, pose: Pose, skin: Skin, slotIndex: number) {
  const slot = doc.slots[slotIndex], slotId = slot?.id, key = pose.slots[slotIndex]?.attachmentKey;
  if (!slot || !key) return null;
  const source = skinAttachmentSource(doc, skin, slotId, key);
  const entry = source && ownSkinEntry(source, slotId, key);
  const raw = entry?.attachment.type === 'preserved' && entry.attachment.spineType === 'path' ? entry.attachment.raw : null;
  if (!raw || !Array.isArray(raw.vertices) || !Number.isInteger(raw.vertexCount)) return null;
  const closed = raw.closed === true, count = raw.vertexCount as number;
  if (count < 6 || count % 3 !== 0) return null;
  const numbers = raw.vertices;
  if (numbers.some(value => typeof value !== 'number' || !Number.isFinite(value))) return null;
  let vertices;
  try { vertices = decodeMeshVertices(numbers as number[], count * 2, doc.bones.map(b => b.id)); }
  catch { return null; }
  const boneIndex = getIndex(doc).boneIndex.get(slot.boneId);
  if (boneIndex === undefined) return null;
  const mesh: MeshAttachment = { type: 'mesh', name: key, color: { r: 1, g: 1, b: 1, a: 1 },
    uvs: Array(count * 2).fill(0), triangles: [], vertices, hull: 0 };
  return { slot, key, skinName: source!.name, boneIndex, mesh, raw, count, closed };
}

/** Anchors and handles of a shown path in world space, anchor first. */
function pathPoints(doc: SkeletonDoc, pose: Pose, { slot, key, skinName, boneIndex, mesh, count, closed }: NonNullable<ReturnType<typeof shownPath>>): Point[] {
  const deform = pose.deformContext ? poseDeformAt(pose.deformContext, skinName, slot.name, key, mesh) : undefined;
  const world = meshWorldVertices(doc, pose, mesh, pose.world[boneIndex], deform);
  // The first vertex is the handle before the first anchor. A closed path ends with it and the first anchor again.
  return Array.from({ length: closed ? count + 1 : count - 2 }, (_, i): Point => {
    const index = (i + 1) % count;
    return [world[index * 2], world[index * 2 + 1]];
  });
}

function pathShape(pass: ConstraintPass, skin: Skin, slotId: Id): PathShape | null {
  const { doc, pose } = pass, path = shownPath(doc, pose, skin, doc.slots.findIndex(s => s.id === slotId));
  if (!path) return null;
  // The path has to lie where the constraints so far have put its bones.
  const { vertices } = path.mesh;
  if (vertices.weighted) for (const influence of vertices.influences) for (const id of influence.boneIds) pass.update(pass.indexOf(id));
  else pass.update(path.boneIndex);
  return { points: pathPoints(doc, pose, path), closed: path.closed, constantSpeed: path.raw.constantSpeed !== false,
    setupLengths: Array.isArray(path.raw.lengths) ? path.raw.lengths.map(length => finite(length, 0)) : [] };
}

/** A path as it lies in a finished pose: anchors and handles of its cubic curves in world space, anchor first. */
export interface PosedPath { slotId: Id; points: Point[]; closed: boolean }

export function posedPaths(doc: SkeletonDoc, pose: Pose, skin: Skin): PosedPath[] {
  return doc.slots.flatMap((slot, index) => {
    const path = isSlotActive(doc, pose, index) ? shownPath(doc, pose, skin, index) : null;
    return path ? [{ slotId: slot.id, points: pathPoints(doc, pose, path), closed: path.closed }] : [];
  });
}

const between = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const direction = (a: Point, b: Point): number => Math.atan2(b[1] - a[1], b[0] - a[0]);

/** The point of a cubic curve at `t`, with the direction of the curve there. */
function pointOnCurve(points: readonly Point[], curve: number, t: number): PathPoint {
  const [p0, p1, p2, p3] = points.slice(curve * 3, curve * 3 + 4);
  if (!(t >= TINY)) return { x: p0[0], y: p0[1], angle: direction(p0, p1) };
  const q = between(between(p0, p1, t), between(p1, p2, t), t), r = between(between(p1, p2, t), between(p2, p3, t), t);
  const [x, y] = between(q, r, t);
  return { x, y, angle: t < 0.001 ? direction(p0, p1) : Math.atan2(y - q[1], x - q[0]) };
}

/** Running length of a curve measured over `steps` straight pieces, the way (and as coarsely as) the runtimes measure it. */
function measureCurve(points: readonly Point[], curve: number, steps: number): number[] {
  const lengths: number[] = [];
  let previous: { x: number; y: number } = pointOnCurve(points, curve, 0), total = 0;
  for (let step = 1; step <= steps; step++) {
    const point = pointOnCurve(points, curve, step / steps);
    total += Math.hypot(point.x - previous.x, point.y - previous.y);
    lengths.push(total);
    previous = point;
  }
  return lengths;
}

/** Walk along the path: a point after each of the `spaces`, the first of which is 0. Percent spaces become lengths in place. */
function walkPath({ points, closed, constantSpeed, setupLengths }: PathShape, spaces: number[], start: number,
  percentPosition: boolean, percentSpacing: boolean): PathPoint[] | null {
  const curves = (points.length - 1) / 3, ends: number[] = [];
  if (constantSpeed) for (let curve = 0; curve < curves; curve++) ends.push((ends.at(-1) ?? 0) + measureCurve(points, curve, 4)[3]);
  else ends.push(...setupLengths.slice(0, curves));
  const total = ends.at(-1) ?? 0;
  if (ends.length !== curves || !(total > 1e-8)) return null;
  // A fixed position is a length on the path as it was set up; it stretches with the path.
  let distance = percentPosition ? start * total : constantSpeed && setupLengths[curves - 1] > 1e-8 ? start * total / setupLengths[curves - 1] : start;
  if (percentSpacing) for (let i = 1; i < spaces.length; i++) spaces[i] *= total;
  let curve = 0, piece = 0, measured = -1, pieces: number[] = [];
  return spaces.map(space => {
    distance += space;
    let at = distance;
    if (closed) { at = ((at % total) + total) % total; curve = 0; }
    else if (at < 0 || at > total) {
      // Off either end the path goes on straight.
      const [from, to, base, extra] = at < 0 ? [points[0], points[1], points[0], at] : [points.at(-2)!, points.at(-1)!, points.at(-1)!, at - total];
      const angle = direction(from, to);
      return { x: base[0] + extra * Math.cos(angle), y: base[1] + extra * Math.sin(angle), angle };
    }
    while (curve < curves - 1 && at > ends[curve]) curve++;
    const before = curve ? ends[curve - 1] : 0, part = (at - before) / (ends[curve] - before);
    if (!constantSpeed) return pointOnCurve(points, curve, part);
    if (curve !== measured) { pieces = measureCurve(points, curve, 10); measured = curve; piece = 0; }
    const along = part * pieces[9];
    while (piece < 9 && along > pieces[piece]) piece++;
    const pieceStart = piece ? pieces[piece - 1] : 0;
    return pointOnCurve(points, curve, (piece + (along - pieceStart) / (pieces[piece] - pieceStart)) / 10);
  });
}

/** Put the bones on the path one after the other and turn them along it. */
export function solvePath(pass: ConstraintPass, info: PathConstraintInfo, skin: Skin, settings: PathPoseValues): void {
  const { doc, pose } = pass, { rotateMix, translateMix } = settings;
  const bones = info.boneIds.map(id => pass.indexOf(id)).filter(index => index >= 0);
  const shape = pathShape(pass, skin, info.targetSlotId);
  bones.forEach(index => pass.update(index));
  if (shape && (rotateMix > 0 || translateMix > 0)) moveAlongPath();
  pass.release(bones);

  function moveAlongPath(): void {
    const tangents = info.rotateMode === 'tangent', stretch = info.rotateMode === 'chainScale', percentSpacing = info.spacingMode === 'percent';
    const lengths = bones.map(index => Math.hypot(pose.world[index].a, pose.world[index].c) * doc.bones[index].length);
    // A bone without length takes no room, except in percent spacing, where the lengths play no part.
    const spaces = [0, ...bones.map((index, i) => {
      const setupLength = doc.bones[index].length;
      if (percentSpacing && !stretch) return settings.spacing;
      if (setupLength < TINY) return 0;
      return percentSpacing ? settings.spacing : ((info.spacingMode === 'length' ? setupLength : 0) + settings.spacing) * lengths[i] / setupLength;
    })].slice(0, tangents ? bones.length : bones.length + 1);
    const points = walkPath(shape!, spaces, settings.position, info.positionMode === 'percent', percentSpacing);
    if (!points) return;
    const targetBone = pose.world[pass.indexOf(doc.slots.find(slot => slot.id === info.targetSlotId)!.boneId)];
    // Without an offset, chain bones join at their tips instead of all sitting on the path.
    const joinTips = info.rotateMode === 'chain' && info.rotation === 0;
    const offset = info.rotation * (targetBone.a * targetBone.d - targetBone.b * targetBone.c > 0 ? 1 : -1) * Math.PI / 180;
    let { x, y } = points[0];
    bones.forEach((index, i) => {
      const w = pose.world[index], next = points[i + 1] ?? points[i], dx = next.x - x, dy = next.y - y;
      w.worldX += (x - w.worldX) * translateMix;
      w.worldY += (y - w.worldY) * translateMix;
      if (stretch && lengths[i] >= TINY) {
        const factor = (Math.hypot(dx, dy) / lengths[i] - 1) * rotateMix + 1;
        w.a *= factor; w.c *= factor;
      }
      ({ x, y } = next);
      if (rotateMix > 0) {
        const { a, b, c, d } = w;
        let turn = (tangents ? points[i].angle : spaces[i + 1] < TINY ? next.angle : Math.atan2(dy, dx)) - Math.atan2(c, a);
        if (joinTips) {
          const cos = Math.cos(turn), sin = Math.sin(turn), { length } = doc.bones[index];
          x += (length * (cos * a - sin * c) - dx) * rotateMix;
          y += (length * (sin * a + cos * c) - dy) * rotateMix;
        } else turn += offset;
        turn = wrapOnce(turn, Math.PI) * rotateMix;
        const cos = Math.cos(turn), sin = Math.sin(turn);
        w.a = cos * a - sin * c; w.c = sin * a + cos * c;
        w.b = cos * b - sin * d; w.d = sin * b + cos * d;
      }
      pass.moved(index);
    });
  }
}

/** Add a slot with a path attachment. `shape` holds the points in the space of the bone, each anchor between its handles. */
export function addPathSlot(doc: SkeletonDoc, boneId: Id, closed = false, shape?: { vertices: number[]; lengths: number[] }): SkeletonDoc {
  if (!doc.bones.some(b => b.id === boneId)) throw new Error('Choose a bone for the path.');
  const names = new Set(doc.slots.map(s => s.name));
  let name = 'path', n = 2; while (names.has(name)) name = `path${n++}`;
  const slot = createSlot(name, boneId, { attachmentName: name });
  const raw = shape ? { type: 'path', vertexCount: shape.vertices.length / 2, closed, constantSpeed: true, ...shape }
    : closed ? { type: 'path', vertexCount: 6, closed: true, constantSpeed: true,
    vertices: [0, -20, -20, 0, 0, 20, 20, 20, 20, 0, 20, -20], lengths: [54.1902, 108.3804] }
    : { type: 'path', vertexCount: 6, closed: false, constantSpeed: true,
      vertices: [-20, 0, 0, 0, 20, 0, 40, 0, 60, 0, 80, 0], lengths: [60, 60] };
  const skins = doc.skins.map((skin, index) => index === 0 ? { ...skin,
    entries: [...skin.entries, { slotId: slot.id, key: name,
      attachment: { type: 'preserved' as const, spineType: 'path', raw } }] } : skin);
  return withNewSlot({ ...doc, skins }, slot);
}

/** The bones that hold the paths of a slot in the given skins: the bone of the slot and those that weigh on the points. */
export function pathHolders(doc: SkeletonDoc, slotId: Id, skins: readonly Skin[] = doc.skins): Id[] {
  const holders = new Set<Id>(), order = doc.bones.map(bone => bone.id), slot = doc.slots.find(s => s.id === slotId);
  if (slot) holders.add(slot.boneId);
  for (const skin of skins) for (const entry of skin.entries) {
    if (entry.slotId !== slotId || entry.attachment.type !== 'preserved' || entry.attachment.spineType !== 'path') continue;
    const { vertices, vertexCount } = entry.attachment.raw;
    if (!Array.isArray(vertices) || !Number.isInteger(vertexCount) || vertices.some(value => typeof value !== 'number' || !Number.isFinite(value))) continue;
    try {
      const decoded = decodeMeshVertices(vertices as number[], Number(vertexCount) * 2, order);
      if (decoded.weighted) for (const { boneIds } of decoded.influences) boneIds.forEach(id => holders.add(id));
    } catch { /* Points that cannot be read hang on nothing. */ }
  }
  return [...holders];
}

/** Bones and slot of a path constraint as it stores them. The path must not hang on the bones that it moves. */
function pathBinding(doc: SkeletonDoc, boneIds: readonly Id[], targetSlotId: Id): { bones: string[]; target: string } {
  const slot = doc.slots.find(s => s.id === targetSlotId);
  if (!slot || !boneIds.length) throw new Error('Choose constrained bones and a target path slot.');
  const bones = constraintBoneNames(doc, boneIds);
  for (const holder of pathHolders(doc, slot.id)) {
    for (let bone = doc.bones.find(b => b.id === holder); bone; bone = doc.bones.find(b => b.id === bone!.parentId)) {
      if (boneIds.includes(bone.id)) throw new Error(holder === slot.boneId ? 'The path target must be outside the constrained bone branch.'
        : 'Path influence bones must be outside the constrained bone branch.');
    }
  }
  if (!doc.skins.some(skin => skin.entries.some(e => e.slotId === slot.id && e.attachment.type === 'preserved' && e.attachment.spineType === 'path'))) {
    throw new Error('Target slot needs a path attachment.');
  }
  return { bones, target: slot.name };
}

export function addPathConstraint(doc: SkeletonDoc, boneIds: Id[], targetSlotId: Id): SkeletonDoc {
  const binding = pathBinding(doc, boneIds, targetSlotId);
  const names = new Set((doc.extras.path ?? []).filter(record).map(v => v.name));
  let name = 'pathConstraint', n = 2; while (names.has(name)) name = `pathConstraint${n++}`;
  const raw = { name, order: nextConstraintOrder(doc),
    // The modes that the Spine format assumes: the position runs from 0 to 1 and the bones follow each other by length.
    ...binding, positionMode: 'percent', spacingMode: 'length',
    rotateMode: 'tangent', position: 0, spacing: 0, rotateMix: 1, translateMix: 1 };
  return { ...doc, extras: { ...doc.extras, path: [...(doc.extras.path ?? []), raw] } };
}

/** Change the setup values of a path constraint, the bones it moves or the slot whose path they follow. */
export function changePathConstraint(doc: SkeletonDoc, name: string, patch: Partial<Pick<PathConstraintInfo,
  'position' | 'spacing' | 'rotateMix' | 'translateMix' | 'rotation' | 'positionMode' | 'spacingMode' | 'rotateMode' | 'boneIds' | 'targetSlotId'>>): SkeletonDoc {
  const index = (doc.extras.path ?? []).findIndex(v => record(v) && v.name === name);
  if (index < 0) throw new Error('Path constraint no longer exists.');
  const { boneIds, targetSlotId, ...values } = patch, info = pathConstraints(doc).find(item => item.name === name);
  if ((boneIds || targetSlotId !== undefined) && !info) throw new Error('This path constraint cannot be edited.');
  const binding = boneIds || targetSlotId !== undefined ? pathBinding(doc, boneIds ?? info!.boneIds, targetSlotId ?? info!.targetSlotId) : {};
  for (const [key, value] of Object.entries(values)) if (typeof value === 'number' && (!Number.isFinite(value)
    || ((key === 'rotateMix' || key === 'translateMix') && (value < 0 || value > 1)))) throw new Error(`Invalid ${key}.`);
  const list = doc.extras.path!.slice(); list[index] = { ...(list[index] as Raw), ...values, ...binding };
  return { ...doc, extras: { ...doc.extras, path: list } };
}

export type PathKeyChannel = 'position' | 'spacing' | 'mix';
export function setPathConstraintKey(doc: SkeletonDoc, animId: Id, name: string, channel: PathKeyChannel,
  time: number, values: Partial<PathPoseValues>): SkeletonDoc {
  const index = doc.animations.findIndex(a => a.id === animId);
  if (index < 0 || !Number.isFinite(time) || time < 0) throw new Error('Invalid path key.');
  if (!(doc.extras.path ?? []).some(v => record(v) && v.name === name)) throw new Error('Path constraint no longer exists.');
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
import { nextConstraintOrder } from './constraint-order';
