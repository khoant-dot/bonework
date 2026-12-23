import { withNewSlot } from './add-slot';
import { poseDeformAt } from './deform';
import { poseAt } from './animation';
import { findAttachment } from './lookup';
import { skinAttachmentSource } from './skin-preview';
import type { Attachment, MeshAttachment, MeshVertices, SkeletonDoc, Skin, WeightedVertex } from './model';
import { inverseTransformPoint, transformPoint, type Pose } from './pose';
import { meshWorldVertices } from './vertices';
import { decodeMeshVertices, encodeMeshVertices } from '../io/spine-json/mesh';
import { createSlot } from './model';
import type { Id } from './ids';

export function editablePolygon(attachment: import('./model').Attachment | null | undefined): number[] | null {
  if (attachment?.type !== 'preserved' || !['clipping', 'boundingbox'].includes(attachment.spineType)) return null;
  const { vertices, vertexCount } = attachment.raw;
  return typeof vertexCount === 'number' && Number.isInteger(vertexCount) && vertexCount >= 3
    && Array.isArray(vertices) && vertices.length === vertexCount * 2
    && vertices.every(v => typeof v === 'number' && Number.isFinite(v)) ? vertices.slice() as number[] : null;
}

function polygonVertices(doc: SkeletonDoc, attachment: Attachment | null | undefined): MeshVertices | null {
  if (attachment?.type !== 'preserved' || !['clipping', 'boundingbox'].includes(attachment.spineType)) return null;
  const { vertexCount, vertices } = attachment.raw;
  if (typeof vertexCount !== 'number' || !Number.isInteger(vertexCount) || vertexCount < 3 || vertexCount > 65535
    || !Array.isArray(vertices) || vertices.some(value => typeof value !== 'number' || !Number.isFinite(value))) return null;
  try {
    const decoded = decodeMeshVertices(vertices as number[], vertexCount * 2, doc.bones.map(bone => bone.id));
    if (decoded.weighted && decoded.influences.some(item => !item.weights.length || item.boneIds.length !== new Set(item.boneIds).size
      || item.weights.some(weight => !Number.isFinite(weight) || weight < 0)
      || item.weights.reduce((sum, weight) => sum + weight, 0) <= 1e-8)) return null;
    return decoded;
  } catch { return null; }
}

export function polygonInfluences(doc: SkeletonDoc, attachment: Attachment | null | undefined): WeightedVertex[] | null {
  const vertices = polygonVertices(doc, attachment);
  return vertices?.weighted ? vertices.influences : null;
}

function meshOf(vertices: MeshVertices): MeshAttachment {
  return { type: 'mesh', name: 'polygon', color: { r: 1, g: 1, b: 1, a: 1 },
    uvs: [], triangles: [], vertices, hull: 0 };
}

function polygonWorld(doc: SkeletonDoc, pose: Pose, slotId: Id, vertices: MeshVertices): Float64Array {
  const slot = doc.slots.find(item => item.id === slotId);
  const boneIndex = doc.bones.findIndex(item => item.id === slot?.boneId);
  if (boneIndex < 0 || !pose.world[boneIndex]) throw new Error('Polygon slot bone no longer exists.');
  return meshWorldVertices(doc, pose, meshOf(vertices), pose.world[boneIndex]);
}

/** Setup points in the slot bone's local space, including imported weighted polygons. */
export function polygonEditorData(doc: SkeletonDoc, slotId: Id, attachment: Attachment | null | undefined,
  pose: Pose): { xy: number[]; weighted: boolean } | null {
  const vertices = polygonVertices(doc, attachment);
  if (!vertices) return null;
  if (!vertices.weighted) return { xy: vertices.xy.slice(), weighted: false };
  const slot = doc.slots.find(item => item.id === slotId);
  const bone = pose.world[doc.bones.findIndex(item => item.id === slot?.boneId)];
  if (!bone) return null;
  try {
    const world = polygonWorld(doc, pose, slotId, vertices), xy: number[] = [];
    for (let i = 0; i < world.length; i += 2) xy.push(...inverseTransformPoint(bone, world[i], world[i + 1]));
    return xy.every(Number.isFinite) ? { xy, weighted: true } : null;
  } catch { return null; }
}

function polygonEntry(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string) {
  const skinIndex = doc.skins.findIndex(item => item.id === skinId), skin = doc.skins[skinIndex];
  const entryIndex = skin?.entries.findIndex(item => item.slotId === slotId && item.key === key) ?? -1;
  const attachment = skin?.entries[entryIndex]?.attachment;
  const vertices = polygonVertices(doc, attachment);
  if (!skin || attachment?.type !== 'preserved' || !vertices) throw new Error('Choose a valid clipping or bounding-box polygon.');
  return { skinIndex, skin, entryIndex, attachment, vertices };
}

function commitPolygon(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, vertices: MeshVertices): SkeletonDoc {
  const { skinIndex, skin, entryIndex, attachment } = polygonEntry(doc, skinId, slotId, key);
  const entries = skin.entries.slice(), skins = doc.skins.slice();
  const raw = { ...attachment.raw, vertexCount: vertices.weighted ? vertices.influences.length : vertices.xy.length / 2,
    vertices: encodeMeshVertices(vertices, new Map(doc.bones.map((bone, index) => [bone.id, index]))) };
  entries[entryIndex] = { ...entries[entryIndex], attachment: { ...attachment, raw } };
  skins[skinIndex] = { ...skin, entries };
  return { ...doc, skins };
}

function guardPolygonDeform(doc: SkeletonDoc, slotId: Id, key: string): void {
  const slot = doc.slots.find(item => item.id === slotId);
  if (!slot) throw new Error('Polygon slot no longer exists.');
  const member = (parent: unknown, name: string): unknown => parent !== null && typeof parent === 'object'
    && !Array.isArray(parent) ? (parent as Record<string, unknown>)[name] : undefined;
  if (doc.animations.some(animation => ['deform', 'ffd'].some(section => {
    const root = member(animation.preserved, section);
    return root !== null && typeof root === 'object' && !Array.isArray(root)
      && Object.values(root).some(bySkin => {
        const timeline = member(member(bySkin, slot.name), key);
        return Array.isArray(timeline) && timeline.length > 0;
      });
  }))) throw new Error('Remove this polygon\'s deform keys before changing its bone influences.');
}

/** Bind an unweighted polygon to one bone without moving its setup points. */
export function bindPolygonToBone(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, boneId: Id): SkeletonDoc {
  guardPolygonDeform(doc, slotId, key);
  const { skin, vertices } = polygonEntry(doc, skinId, slotId, key);
  if (vertices.weighted) throw new Error('Polygon is already bound.');
  const boneIndex = doc.bones.findIndex(item => item.id === boneId);
  if (boneIndex < 0) throw new Error('Choose an existing bone.');
  const pose = poseAt(doc, null, 0, skin), world = polygonWorld(doc, pose, slotId, vertices);
  const influences = Array.from({ length: world.length / 2 }, (_, index) => {
    const [x, y] = inverseTransformPoint(pose.world[boneIndex], world[index * 2], world[index * 2 + 1]);
    return { boneIds: [boneId], xs: [x], ys: [y], weights: [1] };
  });
  return commitPolygon(doc, skinId, slotId, key, { weighted: true, influences });
}

function copiedInfluence(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, vertex: number) {
  const context = polygonEntry(doc, skinId, slotId, key);
  if (!context.vertices.weighted) throw new Error('Bind the polygon before editing weights.');
  if (!Number.isInteger(vertex) || vertex < 0 || vertex >= context.vertices.influences.length)
    throw new Error('Polygon point no longer exists.');
  const influences = context.vertices.influences.slice(), old = influences[vertex];
  const item = { boneIds: old.boneIds.slice(), xs: old.xs.slice(), ys: old.ys.slice(), weights: old.weights.slice() };
  return { ...context, influences, item };
}

/** Add one bone influence without moving the selected point. */
export function addPolygonInfluence(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  vertex: number, boneId: Id, weight = 0.5): SkeletonDoc {
  guardPolygonDeform(doc, slotId, key);
  if (!Number.isFinite(weight) || weight <= 0 || weight >= 1) throw new Error('Weight must be between 0 and 1.');
  const { skin, influences, item } = copiedInfluence(doc, skinId, slotId, key, vertex);
  if (item.boneIds.includes(boneId)) throw new Error('Bone already influences this point.');
  const boneIndex = doc.bones.findIndex(bone => bone.id === boneId);
  if (boneIndex < 0) throw new Error('Choose an existing bone.');
  const pose = poseAt(doc, null, 0, skin), world = polygonWorld(doc, pose, slotId, { weighted: true, influences });
  const total = item.weights.reduce((sum, value) => sum + value, 0), factor = (1 - weight) / total;
  const target = (1 - factor) / weight;
  const [x, y] = inverseTransformPoint(pose.world[boneIndex], world[vertex * 2] * target, world[vertex * 2 + 1] * target);
  item.weights = item.weights.map(value => value * factor);
  item.boneIds.push(boneId); item.xs.push(x); item.ys.push(y); item.weights.push(weight);
  influences[vertex] = item;
  return commitPolygon(doc, skinId, slotId, key, { weighted: true, influences });
}

/** Change weight and local bind coordinates of a polygon point. */
export function changePolygonInfluence(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  vertex: number, boneId: Id, patch: { weight?: number; x?: number; y?: number }): SkeletonDoc {
  if (Object.values(patch).some(value => value !== undefined && !Number.isFinite(value)))
    throw new Error('Weight values must be finite.');
  const { item, influences } = copiedInfluence(doc, skinId, slotId, key, vertex);
  const index = item.boneIds.indexOf(boneId);
  if (index < 0) throw new Error('Bone no longer influences this point.');
  if (patch.weight !== undefined) {
    if (patch.weight <= 0 || patch.weight > 1 || item.weights.length === 1 && patch.weight !== 1)
      throw new Error('Weight must be in (0, 1]; a single influence needs weight 1.');
    const other = item.weights.reduce((sum, value, i) => sum + (i === index ? 0 : value), 0);
    item.weights = item.weights.map((value, i) => i === index ? patch.weight!
      : other > 0 ? value * (1 - patch.weight!) / other : (1 - patch.weight!) / (item.weights.length - 1));
  }
  if (patch.x !== undefined) item.xs[index] = patch.x;
  if (patch.y !== undefined) item.ys[index] = patch.y;
  influences[vertex] = item;
  return commitPolygon(doc, skinId, slotId, key, { weighted: true, influences });
}

/** Remove one influence while preserving the selected point's setup-world position. */
export function removePolygonInfluence(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  vertex: number, boneId: Id): SkeletonDoc {
  guardPolygonDeform(doc, slotId, key);
  const { skin, item, influences } = copiedInfluence(doc, skinId, slotId, key, vertex);
  const index = item.boneIds.indexOf(boneId);
  if (index < 0) throw new Error('Bone no longer influences this point.');
  if (item.boneIds.length === 1) throw new Error('A polygon point needs at least one influence.');
  const pose = poseAt(doc, null, 0, skin), before = polygonWorld(doc, pose, slotId, { weighted: true, influences });
  item.boneIds.splice(index, 1); item.xs.splice(index, 1); item.ys.splice(index, 1); item.weights.splice(index, 1);
  const total = item.weights.reduce((sum, value) => sum + value, 0);
  if (total <= 1e-8) throw new Error('Remaining influences need positive total weight.');
  item.weights = item.weights.map(value => value / total);
  influences[vertex] = item;
  const after = polygonWorld(doc, pose, slotId, { weighted: true, influences });
  const dx = before[vertex * 2] - after[vertex * 2], dy = before[vertex * 2 + 1] - after[vertex * 2 + 1];
  for (let i = 0; i < item.boneIds.length; i++) {
    const bone = pose.world[doc.bones.findIndex(value => value.id === item.boneIds[i])];
    if (!bone) throw new Error('Influence bone no longer exists.');
    const [wx, wy] = transformPoint(bone, item.xs[i], item.ys[i]);
    [item.xs[i], item.ys[i]] = inverseTransformPoint(bone, wx + dx, wy + dy);
  }
  return commitPolygon(doc, skinId, slotId, key, { weighted: true, influences });
}

/** Drag an unweighted or weighted polygon point to a setup-world position. */
export function movePolygonVertex(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  vertex: number, worldX: number, worldY: number, previewSkin?: Skin): SkeletonDoc {
  if (!Number.isFinite(worldX) || !Number.isFinite(worldY)) throw new Error('Polygon point must be finite.');
  const { skin, vertices } = polygonEntry(doc, skinId, slotId, key);
  const pose = poseAt(doc, null, 0, previewSkin ?? skin);
  if (!vertices.weighted) {
    const slot = doc.slots.find(item => item.id === slotId);
    const bone = pose.world[doc.bones.findIndex(item => item.id === slot?.boneId)];
    if (!bone) throw new Error('Polygon slot bone no longer exists.');
    const [x, y] = inverseTransformPoint(bone, worldX, worldY);
    return editPolygon(doc, skinId, slotId, key, { vertex, x, y });
  }
  const { item, influences } = copiedInfluence(doc, skinId, slotId, key, vertex);
  const total = item.weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 1e-8) throw new Error('Polygon point has no positive influence.');
  // Every influence receives the same world-space displacement, retaining its relative bind offset.
  const before = polygonWorld(doc, pose, slotId, { weighted: true, influences });
  const dx = (worldX - before[vertex * 2]) / total, dy = (worldY - before[vertex * 2 + 1]) / total;
  for (let i = 0; i < item.boneIds.length; i++) {
    const bone = pose.world[doc.bones.findIndex(value => value.id === item.boneIds[i])];
    if (!bone) throw new Error('Influence bone no longer exists.');
    const [wx, wy] = transformPoint(bone, item.xs[i], item.ys[i]);
    [item.xs[i], item.ys[i]] = inverseTransformPoint(bone, wx + dx, wy + dy);
  }
  influences[vertex] = item;
  return commitPolygon(doc, skinId, slotId, key, { weighted: true, influences });
}

export function addPolygonSlot(doc: SkeletonDoc, boneId: Id, type: 'clipping' | 'boundingbox'): SkeletonDoc {
  if (!doc.bones.some(b => b.id === boneId) || !doc.skins[0]) throw new Error('Choose a bone and a default skin.');
  let name: string = type, i = 2; while (doc.slots.some(s => s.name === name)) name = `${type}${i++}`;
  const slot = createSlot(name, boneId, { attachmentName: name });
  const attachment = { type: 'preserved' as const, spineType: type,
    raw: { type, vertexCount: 4, vertices: [-40, -40, 40, -40, 40, 40, -40, 40] } };
  return withNewSlot({ ...doc, skins: doc.skins.map((s, index) => index === 0
    ? { ...s, entries: [...s.entries, { slotId: slot.id, key: name, attachment }] } : s) }, slot);
}

export function editPolygon(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  patch: { vertex?: number; x?: number; y?: number; end?: string }): SkeletonDoc {
  const skinIndex = doc.skins.findIndex(s => s.id === skinId), skin = doc.skins[skinIndex];
  const index = skin?.entries.findIndex(e => e.slotId === slotId && e.key === key) ?? -1;
  const entry = skin?.entries[index], att = entry?.attachment, xy = editablePolygon(att);
  if (att?.type !== 'preserved' || !polygonVertices(doc, att)) throw new Error('Choose a valid polygon.');
  if (patch.vertex !== undefined) {
    if (!xy) throw new Error('Use weighted point editing for this polygon.');
    if (!Number.isInteger(patch.vertex) || patch.vertex < 0 || patch.vertex >= xy.length / 2
      || !Number.isFinite(patch.x) || !Number.isFinite(patch.y)) throw new Error('Invalid polygon point.');
    xy[patch.vertex * 2] = patch.x!; xy[patch.vertex * 2 + 1] = patch.y!;
  }
  if (patch.end !== undefined && patch.end && !doc.slots.some(s => s.name === patch.end)) throw new Error('End slot no longer exists.');
  const raw = { ...att.raw, ...(patch.vertex !== undefined ? { vertices: xy } : {}),
    ...(patch.end !== undefined ? { end: patch.end || undefined } : {}) };
  const entries = skin.entries.slice(); entries[index] = { ...entry, attachment: { ...att, raw } };
  const skins = doc.skins.slice(); skins[skinIndex] = { ...skin, entries }; return { ...doc, skins };
}

/** Change polygon point count only when no animation can reference the old vertex indices. */
export function changePolygonTopology(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  vertex: number, action: 'insert' | 'delete'): SkeletonDoc {
  const skinIndex = doc.skins.findIndex(s => s.id === skinId), skin = doc.skins[skinIndex];
  const entryIndex = skin?.entries.findIndex(e => e.slotId === slotId && e.key === key) ?? -1;
  const entry = skin?.entries[entryIndex], attachment = entry?.attachment, xy = editablePolygon(attachment);
  const slot = doc.slots.find(s => s.id === slotId);
  if (!xy || attachment?.type !== 'preserved' || !skin || !slot) throw new Error('Choose an unweighted polygon.');
  const count = xy.length / 2;
  if (!Number.isInteger(vertex) || vertex < 0 || vertex >= count) throw new Error('Polygon point no longer exists.');
  if (action === 'delete' && count <= 3) throw new Error('A polygon needs at least three points.');
  if (action === 'insert' && count >= 65535) throw new Error('Polygon has too many points.');
  const get = (v: unknown, name: string): unknown => v && typeof v === 'object' && !Array.isArray(v)
    && Object.hasOwn(v, name) ? (v as Record<string, unknown>)[name] : undefined;
  if (doc.animations.some(animation => ['deform', 'ffd'].some(section => {
    const root = get(animation.preserved, section);
    return root && typeof root === 'object' && !Array.isArray(root) && Object.values(root).some(bySkin => {
      const timeline = get(get(bySkin, slot.name), key);
      return Array.isArray(timeline) && timeline.length > 0;
    });
  }))) throw new Error('Remove this polygon’s deform keys before changing its point count.');
  if (action === 'insert') {
    const next = (vertex + 1) % count;
    xy.splice((vertex + 1) * 2, 0, (xy[vertex * 2] + xy[next * 2]) / 2, (xy[vertex * 2 + 1] + xy[next * 2 + 1]) / 2);
  } else xy.splice(vertex * 2, 2);
  const entries = skin.entries.slice(); entries[entryIndex] = { ...entry,
    attachment: { ...attachment, raw: { ...attachment.raw, vertices: xy, vertexCount: xy.length / 2 } } };
  const skins = doc.skins.slice(); skins[skinIndex] = { ...skin, entries }; return { ...doc, skins };
}

/** Resolve imported clipping or bounding-box points in the current pose. */
export function polygonWorldVertices(doc: SkeletonDoc, pose: Pose, skin: Skin, slotIndex: number): Float64Array | null {
  const slot = doc.slots[slotIndex], state = pose.slots[slotIndex];
  if (!slot || !state || state.attachmentKey === null) return null;
  const att = findAttachment(doc, skin, slot.id, state.attachmentKey);
  if (att?.type !== 'preserved' || !['clipping', 'boundingbox'].includes(att.spineType)) return null;
  const { vertexCount, vertices } = att.raw;
  if (typeof vertexCount !== 'number' || !Number.isInteger(vertexCount) || vertexCount < 3 || vertexCount > 65535
    || !Array.isArray(vertices) || vertices.some(v => typeof v !== 'number' || !Number.isFinite(v))) return null;
  const boneIndex = doc.bones.findIndex(b => b.id === slot.boneId);
  if (boneIndex < 0 || !pose.world[boneIndex]) return null;
  try {
    const decoded = decodeMeshVertices(vertices as number[], vertexCount * 2, doc.bones.map(b => b.id));
    if (decoded.weighted && decoded.influences.some(v => v.weights.length === 0 || v.weights.some(w => w < 0))) return null;
    const mesh: MeshAttachment = { type: 'mesh', name: 'polygon', color: { r: 1, g: 1, b: 1, a: 1 },
      uvs: [], triangles: [], vertices: decoded, hull: 0 };
    const source = skinAttachmentSource(doc, skin, slot.id, state.attachmentKey);
    const deform = pose.deformContext && source ? poseDeformAt(pose.deformContext, source.name, slot.name,
      state.attachmentKey, mesh) : undefined;
    const world = meshWorldVertices(doc, pose, mesh, pose.world[boneIndex], deform);
    return Array.from(world).every(Number.isFinite) ? world : null;
  } catch { return null; }
}
