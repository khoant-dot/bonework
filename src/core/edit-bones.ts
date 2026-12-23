import type { Id } from './ids';
import { createBone, type Bone, type SkeletonDoc } from './model';
import { createSetupPose, inverseTransformPoint, localForWorld, updateWorldTransforms } from './pose';
import { withoutNewLoop } from './constraint-checks';
import { record } from './constraint-values';
import { ikConstraints } from './ik';
import { decodeMeshVertices, encodeMeshVertices } from '../io/spine-json/mesh';

/** Reparent a single subtree in setup mode. Animation keys remain in their local coordinate space. */
export function reparentBone(doc: SkeletonDoc, id: Id, parentId: Id): SkeletonDoc {
  const bone = doc.bones.find(b => b.id === id), parent = doc.bones.find(b => b.id === parentId);
  if (!bone || !parent) throw new Error('Bone or parent no longer exists.');
  if (!bone.parentId) throw new Error('The root bone cannot be reparented.');
  if (bone.parentId === parentId) return doc;
  const byId = new Map(doc.bones.map(b => [b.id, b]));
  const visited = new Set<Id>();
  for (let ancestor: Bone | undefined = parent; ancestor; ancestor = ancestor.parentId ? byId.get(ancestor.parentId) : undefined) {
    if (ancestor.id === id || visited.has(ancestor.id)) throw new Error('A bone cannot be parented to itself or its descendants.');
    visited.add(ancestor.id);
  }
  // A two-bone IK solver requires a direct parent/child chain.
  for (const value of doc.extras.ik ?? []) {
    if (!record(value) || !Array.isArray(value.bones) || value.bones.length !== 2) continue;
    if (value.bones[1] === bone.name && value.bones[0] !== parent.name)
      throw new Error(`Reparenting would break IK constraint '${String(value.name)}'. Change the IK chain first.`);
  }
  const pose = createSetupPose(doc); updateWorldTransforms(doc, pose);
  const local = localForWorld(pose.world[doc.bones.indexOf(bone)], pose.world[doc.bones.indexOf(parent)], bone.transformMode, bone);
  const updated = { ...bone, ...local, parentId };
  const changed = new Map(byId); changed.set(id, updated);
  // Stable topological order: exported Spine data and pose evaluation both require parents first.
  const bones: Bone[] = [], added = new Set<Id>(), visiting = new Set<Id>();
  const add = (item: Bone) => {
    if (added.has(item.id)) return;
    if (visiting.has(item.id)) throw new Error('The bone hierarchy contains a cycle.');
    visiting.add(item.id);
    if (item.parentId) { const p = changed.get(item.parentId); if (!p) throw new Error('Missing parent bone.'); add(p); }
    visiting.delete(item.id); added.add(item.id); bones.push(item);
  };
  for (const item of doc.bones) add(changed.get(item.id)!);
  let skins = doc.skins;
  if (bones.some((b, i) => b.id !== doc.bones[i].id)) {
    const ids = doc.bones.map(b => b.id), newIndex = new Map(bones.map((b, i) => [b.id, i]));
    // Meshes use stable IDs, but preserved path/clipping/bounding-box data stores raw bone indices.
    const remapped = doc.skins.map(skin => {
      const entries = skin.entries.map(entry => {
        const att = entry.attachment;
        if (att.type !== 'preserved' || att.raw.vertices === undefined) return entry;
        const { vertices, vertexCount } = att.raw;
        if (!Array.isArray(vertices) || !vertices.every(v => typeof v === 'number' && Number.isFinite(v))
          || typeof vertexCount !== 'number' || !Number.isInteger(vertexCount) || vertexCount < 0)
          throw new Error(`Cannot safely reorder bones: attachment '${entry.key}' has unsupported vertex data.`);
        const decoded = decodeMeshVertices(vertices, vertexCount * 2, ids);
        if (!decoded.weighted) return entry;
        return { ...entry, attachment: { ...att, raw: { ...att.raw, vertices: encodeMeshVertices(decoded, newIndex) } } };
      });
      return entries.some((entry, i) => entry !== skin.entries[i]) ? { ...skin, entries } : skin;
    });
    if (remapped.some((skin, i) => skin !== doc.skins[i])) skins = remapped;
  }
  return withoutNewLoop(doc, { ...doc, bones, skins });
}

function nextName(doc: SkeletonDoc): string {
  const names = new Set(doc.bones.map(b => b.name));
  if (!names.has('bone')) return 'bone';
  let i = 2;
  while (names.has(`bone${i}`)) i++;
  return `bone${i}`;
}

/** Create a bone from a world-space drag. Its origin may be anywhere relative to its parent. */
export function addBoneFromDrag(doc: SkeletonDoc, parentId: Id, start: readonly [number, number], end: readonly [number, number]): { doc: SkeletonDoc; bone: Bone } {
  const parentIndex = doc.bones.findIndex(b => b.id === parentId);
  if (parentIndex < 0) throw new Error('Select an existing parent bone first.');
  const pose = createSetupPose(doc);
  updateWorldTransforms(doc, pose);
  const parent = pose.world[parentIndex];
  const [x, y] = inverseTransformPoint(parent, start[0], start[1]);
  const [ex, ey] = inverseTransformPoint(parent, end[0], end[1]);
  const dx = ex - x, dy = ey - y;
  const bone = createBone(nextName(doc), parentId, {
    x, y, length: Math.hypot(dx, dy), rotation: Math.atan2(dy, dx) * 180 / Math.PI,
  });
  return { doc: { ...doc, bones: [...doc.bones, bone] }, bone };
}

/** Replace only editable setup properties; keep ID and parent hierarchy stable. */
export function changeBone(doc: SkeletonDoc, id: Id, patch: Partial<Pick<Bone, 'name' | 'x' | 'y' | 'length' | 'rotation' | 'scaleX' | 'scaleY' | 'shearX' | 'shearY' | 'transformMode'>>): SkeletonDoc {
  const index = doc.bones.findIndex(b => b.id === id);
  if (index < 0) throw new Error('Bone no longer exists.');
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (!name) throw new Error('Bone name cannot be empty.');
    if (doc.bones.some(b => b.id !== id && b.name === name)) throw new Error(`Bone name '${name}' is already used.`);
    patch = { ...patch, name };
  }
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'name') continue;
    if (key === 'transformMode') {
      if (!['normal', 'onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection'].includes(String(value)))
        throw new Error('Invalid transform inheritance mode.');
      const chain = value === 'normal' ? undefined : ikConstraints(doc).find(ik => ik.boneIds.length === 2 && ik.boneIds.includes(id));
      if (chain) throw new Error(`"${doc.bones[index].name}" is in the IK constraint "${chain.name}", and IK with two bones needs bones that inherit everything.`);
      continue;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${key} must be a finite number.`);
    if (key === 'length' && value < 0) throw new Error('Bone length cannot be negative.');
  }
  const bones = doc.bones.slice();
  bones[index] = { ...bones[index], ...patch };
  const oldName = doc.bones[index].name, name = bones[index].name;
  if (oldName === name) return { ...doc, bones };
  const renameList = (value: unknown) => Array.isArray(value) ? value.map(item => item === oldName ? name : item) : value;
  // Timelines and vertex influences use stable IDs. Skin/constraint references retain Spine names.
  const skins = doc.skins.map(skin => Array.isArray(skin.preserved.bones)
    ? { ...skin, preserved: { ...skin.preserved, bones: renameList(skin.preserved.bones) } } : skin);
  const extras = { ...doc.extras };
  for (const section of ['ik', 'transform', 'path'] as const) {
    if (extras[section]) extras[section] = extras[section]!.map(value => {
      if (!record(value)) return value;
      const next = { ...value };
      if (Array.isArray(value.bones)) next.bones = renameList(value.bones);
      if (section !== 'path' && value.target === oldName) next.target = name;
      return next;
    });
  }
  return { ...doc, bones, skins, extras };
}
