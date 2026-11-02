import type { Id } from './ids';
import { record } from './constraint-values';
import type { Attachment, Bone, MeshVertices, PreservedAttachment, SkeletonDoc, Skin, Slot } from './model';
import { copyData, dropSlots, freshId, mapDeformData, normalizedDrawOrder, slotRemovalDependencies, uniqueCopyName } from './slot-management';
import { decodeMeshVertices, encodeMeshVertices } from '../io/spine-json/mesh';

const CONSTRAINT_LABEL = { ik: 'IK', transform: 'Transform', path: 'Path' } as const;

function boneOf(doc: SkeletonDoc, id: Id): Bone {
  const bone = doc.bones.find(item => item.id === id);
  if (!bone) throw new Error('Bone no longer exists.');
  return bone;
}

/** The bone and all of its descendants, in skeleton order (parents first). */
export function boneSubtreeIds(doc: SkeletonDoc, id: Id): Id[] {
  boneOf(doc, id);
  const members = new Set<Id>([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const bone of doc.bones) if (bone.parentId && members.has(bone.parentId) && !members.has(bone.id)) { members.add(bone.id); grew = true; }
  }
  return doc.bones.filter(bone => members.has(bone.id)).map(bone => bone.id);
}

/** Preserved path/clipping/bounding-box vertices store raw bone *indices*, so they cannot be audited blindly. */
function decodePreserved(att: PreservedAttachment, key: string, ids: readonly Id[]): MeshVertices | null {
  const { vertices, vertexCount } = att.raw;
  if (vertices === undefined) return null;
  if (!Array.isArray(vertices) || !vertices.every(v => typeof v === 'number' && Number.isFinite(v))
    || typeof vertexCount !== 'number' || !Number.isInteger(vertexCount) || vertexCount < 0)
    throw new Error(`Attachment "${key}" has unsupported vertex data, so its bone weights cannot be checked.`);
  return decodeMeshVertices(vertices, vertexCount * 2, ids);
}

function weightedBoneIds(att: Attachment, key: string, ids: readonly Id[]): Id[] {
  if (att.type === 'region') return [];
  const vertices = att.type === 'mesh' ? att.vertices : decodePreserved(att, key, ids);
  return vertices?.weighted ? vertices.influences.flatMap(vertex => vertex.boneIds) : [];
}

function mapInfluences(vertices: MeshVertices, map: (id: Id) => Id): MeshVertices {
  return vertices.weighted
    ? { weighted: true, influences: vertices.influences.map(v => ({ ...v, boneIds: v.boneIds.map(map) })) } : vertices;
}

/** Re-encode a preserved attachment's vertices for a new bone order (and, optionally, new bone IDs). */
function reencodePreserved(att: PreservedAttachment, key: string, oldIds: readonly Id[], newIndex: ReadonlyMap<Id, number>,
  map: (id: Id) => Id = id => id): PreservedAttachment {
  const decoded = decodePreserved(att, key, oldIds);
  if (!decoded?.weighted) return att;
  return { ...att, raw: { ...att.raw, vertices: encodeMeshVertices(mapInfluences(decoded, map), newIndex) } };
}

/** Everything that stops a branch from being deleted cleanly. Empty means safe to delete. */
export function boneRemovalDependencies(doc: SkeletonDoc, id: Id): string[] {
  const bone = boneOf(doc, id);
  if (!bone.parentId) return ['The root bone cannot be deleted.'];
  const ids = boneSubtreeIds(doc, id), gone = new Set(ids);
  const names = new Set(doc.bones.filter(item => gone.has(item.id)).map(item => item.name));
  const result: string[] = [];
  for (const section of ['ik', 'transform', 'path'] as const) {
    for (const value of doc.extras[section] ?? []) {
      if (!record(value)) continue;
      const used = [...(Array.isArray(value.bones) ? value.bones : []),
        ...(section !== 'path' && typeof value.target === 'string' ? [value.target] : [])].find(name => names.has(String(name)));
      if (used !== undefined) result.push(`${CONSTRAINT_LABEL[section]} constraint "${String(value.name)}" uses bone "${String(used)}".`);
    }
  }
  const slotIds = doc.slots.filter(slot => gone.has(slot.boneId)).map(slot => slot.id), doomed = new Set(slotIds);
  result.push(...slotRemovalDependencies(doc, slotIds));
  const allIds = doc.bones.map(item => item.id), nameOf = new Map(doc.bones.map(item => [item.id, item.name]));
  for (const skin of doc.skins) for (const entry of skin.entries) {
    if (doomed.has(entry.slotId)) continue;
    const used = weightedBoneIds(entry.attachment, entry.key, allIds).find(boneId => gone.has(boneId));
    if (used !== undefined) result.push(`Attachment "${entry.key}" in skin "${skin.name}" is weighted to bone "${nameOf.get(used) ?? '?'}".`);
  }
  return result;
}

/**
 * Delete a bone with its descendants and the slots on them (attachments, timelines, draw-order and deform keys go too).
 * Refused while a constraint, a slot link, or surviving vertex weights still depend on the branch.
 */
export function removeBoneSubtree(doc: SkeletonDoc, id: Id): SkeletonDoc {
  const bone = boneOf(doc, id);
  if (!bone.parentId) throw new Error('The root bone cannot be deleted.');
  const dependencies = boneRemovalDependencies(doc, id);
  if (dependencies.length) throw new Error(`${dependencies[0]} Change that link before deleting.`);
  const gone = new Set(boneSubtreeIds(doc, id));
  const names = new Set(doc.bones.filter(item => gone.has(item.id)).map(item => item.name));
  const dropped = dropSlots(doc, doc.slots.filter(slot => gone.has(slot.boneId)).map(slot => slot.id));
  const bones = dropped.bones.filter(item => !gone.has(item.id));
  const oldIds = dropped.bones.map(item => item.id), newIndex = new Map(bones.map((item, i) => [item.id, i]));
  const skins = dropped.skins.map(skin => {
    const entries = skin.entries.map(entry => entry.attachment.type === 'preserved'
      ? { ...entry, attachment: reencodePreserved(entry.attachment, entry.key, oldIds, newIndex) } : entry);
    const listed = skin.preserved.bones;
    const preserved = Array.isArray(listed) ? { ...skin.preserved, bones: listed.filter(name => !names.has(String(name))) } : skin.preserved;
    return { ...skin, entries, preserved };
  });
  const animations = dropped.animations.map(anim => Object.keys(anim.bones).some(boneId => gone.has(boneId))
    ? { ...anim, bones: Object.fromEntries(Object.entries(anim.bones).filter(([boneId]) => !gone.has(boneId))) } : anim);
  return { ...dropped, bones, skins, animations };
}

/**
 * Copy a bone with its descendants. The copies get new names, and so do the slots on them: attachments, bone and slot
 * timelines, draw-order and deform keys are copied; weights follow the copied bones. Constraints are not duplicated.
 */
export function duplicateBoneSubtree(doc: SkeletonDoc, id: Id): { doc: SkeletonDoc; bone: Bone } {
  const source = boneOf(doc, id);
  if (!source.parentId) throw new Error('The root bone cannot be duplicated.');
  const ids = boneSubtreeIds(doc, id), members = new Set(ids);
  const boneIds = new Map<Id, Id>(), takenBoneIds = new Set(doc.bones.map(b => b.id)), takenBoneNames = new Set(doc.bones.map(b => b.name));
  const boneNames = new Map<string, string>();
  const copies: Bone[] = ids.map(oldId => {
    const original = boneOf(doc, oldId), newId = freshId('b', takenBoneIds);
    takenBoneIds.add(newId); boneIds.set(oldId, newId);
    const name = uniqueCopyName(takenBoneNames, original.name, 'bone');
    takenBoneNames.add(name); boneNames.set(original.name, name);
    return { ...copyData(original), id: newId, name,
      parentId: oldId === id ? original.parentId : boneIds.get(original.parentId!) ?? original.parentId };
  });
  const bones = [...doc.bones, ...copies];
  const oldBoneIds = doc.bones.map(b => b.id), newIndex = new Map(bones.map((b, i) => [b.id, i]));
  const mapBone = (boneId: Id) => boneIds.get(boneId) ?? boneId;

  const slotIds = new Map<Id, Id>(), slotNames = new Map<string, string>();
  const takenSlotIds = new Set(doc.slots.map(s => s.id)), takenSlotNames = new Set(doc.slots.map(s => s.name));
  const slotCopies = new Map<Id, Slot>();
  for (const slot of doc.slots) {
    if (!members.has(slot.boneId)) continue;
    const newId = freshId('s', takenSlotIds), name = uniqueCopyName(takenSlotNames, slot.name, 'slot');
    takenSlotIds.add(newId); takenSlotNames.add(name); slotIds.set(slot.id, newId); slotNames.set(slot.name, name);
    slotCopies.set(slot.id, { ...copyData(slot), id: newId, name, boneId: mapBone(slot.boneId) });
  }
  // Each copy sits directly above its original, in setup order and in every draw-order key.
  const slots = doc.slots.flatMap(slot => slotCopies.has(slot.id) ? [slot, slotCopies.get(slot.id)!] : [slot]);
  const setup = slots.map(slot => slot.id);
  const withCopies = (order: Id[]) => order.flatMap(slotId => slotIds.has(slotId) ? [slotId, slotIds.get(slotId)!] : [slotId]);

  const skins: Skin[] = doc.skins.map(skin => {
    const added = skin.entries.filter(entry => slotIds.has(entry.slotId)).map(entry => {
      let attachment = copyData(entry.attachment);
      if (attachment.type === 'mesh') attachment = { ...attachment, vertices: mapInfluences(attachment.vertices, mapBone) };
      else if (attachment.type === 'preserved') {
        attachment = reencodePreserved(attachment, entry.key, oldBoneIds, newIndex, mapBone);
        if (attachment.spineType === 'clipping' && typeof attachment.raw.end === 'string' && slotNames.has(attachment.raw.end))
          attachment = { ...attachment, raw: { ...attachment.raw, end: slotNames.get(attachment.raw.end)! } };
      }
      return { ...entry, slotId: slotIds.get(entry.slotId)!, attachment };
    });
    const listed = skin.preserved.bones;
    const preserved = Array.isArray(listed) ? { ...skin.preserved, bones: [...listed, ...listed.flatMap(name =>
      boneNames.has(String(name)) ? [boneNames.get(String(name))!] : [])] } : skin.preserved;
    return { ...skin, entries: [...skin.entries, ...added], preserved };
  });

  const animations = mapDeformData(doc.animations.map(anim => {
    const boneTimelines = { ...anim.bones }, slotTimelines = { ...anim.slots };
    for (const [oldId, newId] of boneIds) if (anim.bones[oldId]) boneTimelines[newId] = copyData(anim.bones[oldId]);
    for (const [oldId, newId] of slotIds) if (anim.slots[oldId]) slotTimelines[newId] = copyData(anim.slots[oldId]);
    const next = { ...anim, bones: boneTimelines, slots: slotTimelines };
    const drawOrder = normalizedDrawOrder(anim.drawOrder, setup, withCopies);
    if (drawOrder) next.drawOrder = drawOrder;
    return next;
  }), (_, map) => {
    const added = [...slotNames].filter(([from]) => Object.hasOwn(map, from)).map(([from, to]) => [to, copyData(map[from])] as const);
    return added.length ? { ...map, ...Object.fromEntries(added) } : map;
  });

  return { doc: { ...doc, bones, slots, skins, animations }, bone: copies.find(copy => copy.id === boneIds.get(id))! };
}
