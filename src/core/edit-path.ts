import type { Id } from './ids';
import { poseAt } from './animation';
import type { Attachment, MeshAttachment, MeshVertices, SkeletonDoc, Skin, WeightedVertex } from './model';
import { createSetupPose, inverseTransformPoint, transformPoint, updateWorldTransforms, type Pose } from './pose';
import { meshWorldVertices } from './vertices';
import { decodeMeshVertices, encodeMeshVertices } from '../io/spine-json/mesh';

/** Editable setup paths are unweighted and have complete cubic vertex data. */
export function editablePath(attachment: Attachment | null | undefined): { xy: number[]; closed: boolean } | null {
  if (attachment?.type !== 'preserved' || attachment.spineType !== 'path') return null;
  const { vertexCount, vertices, closed } = attachment.raw;
  if (typeof vertexCount !== 'number' || !Number.isInteger(vertexCount) || vertexCount < 6
    || (closed === true ? vertexCount % 3 !== 0 : (vertexCount - 3) % 3 !== 0)
    || !Array.isArray(vertices) || vertices.length !== vertexCount * 2
    || vertices.some(value => typeof value !== 'number' || !Number.isFinite(value))) return null;
  return { xy: vertices as number[], closed: closed === true };
}

function decodePath(doc: SkeletonDoc, attachment: Attachment | null | undefined): { vertices: MeshVertices; closed: boolean } | null {
  if (attachment?.type !== 'preserved' || attachment.spineType !== 'path') return null;
  const { vertexCount, vertices, closed } = attachment.raw;
  if (typeof vertexCount !== 'number' || !Number.isInteger(vertexCount) || vertexCount < 6
    || (closed === true ? vertexCount % 3 !== 0 : (vertexCount - 3) % 3 !== 0)
    || !Array.isArray(vertices) || vertices.some(value => typeof value !== 'number' || !Number.isFinite(value))) return null;
  try {
    const result = decodeMeshVertices(vertices as number[], vertexCount * 2, doc.bones.map(bone => bone.id));
    if (result.weighted && result.influences.some(item => item.weights.some(weight => weight < 0)
      || item.weights.reduce((sum, weight) => sum + weight, 0) <= 1e-8)) return null;
    return { vertices: result, closed: closed === true };
  } catch { return null; }
}

export function pathInfluences(doc: SkeletonDoc, attachment: Attachment | null | undefined): WeightedVertex[] | null {
  const vertices = decodePath(doc, attachment)?.vertices;
  return vertices?.weighted ? vertices.influences : null;
}

function pathEntry(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string) {
  const skinIndex = doc.skins.findIndex(skin => skin.id === skinId);
  const skin = doc.skins[skinIndex];
  const entryIndex = skin?.entries.findIndex(entry => entry.slotId === slotId && entry.key === key) ?? -1;
  const attachment = skin?.entries[entryIndex]?.attachment;
  const path = decodePath(doc, attachment);
  if (!skin || !path || attachment?.type !== 'preserved') throw new Error('Choose a path with valid control points and weights.');
  return { skinIndex, skin, entryIndex, attachment, path };
}

function commitPathVertices(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, vertices: MeshVertices): SkeletonDoc {
  const { skinIndex, skin, entryIndex, attachment, path } = pathEntry(doc, skinId, slotId, key);
  const pose = createSetupPose(doc); updateWorldTransforms(doc, pose);
  const lengths = setupLengths(pathWorld(doc, slotId, vertices, pose), path.closed);
  if (lengths.some(length => !Number.isFinite(length)) || !lengths.length || lengths.at(-1)! < 1e-8)
    throw new Error('Path length must be greater than zero.');
  const entries = skin.entries.slice(), skins = doc.skins.slice();
  entries[entryIndex] = { ...entries[entryIndex], attachment: { ...attachment, raw: { ...attachment.raw,
    vertexCount: vertices.weighted ? vertices.influences.length : vertices.xy.length / 2,
    vertices: encodeMeshVertices(vertices, new Map(doc.bones.map((bone, i) => [bone.id, i]))), lengths } } };
  skins[skinIndex] = { ...skin, entries };
  return { ...doc, skins };
}

function guardPathDeform(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string): void {
  const skin = doc.skins.find(item => item.id === skinId), slot = doc.slots.find(item => item.id === slotId);
  if (!skin || !slot) throw new Error('Path skin or slot no longer exists.');
  const get = (value: unknown, name: string): unknown => value !== null && typeof value === 'object'
    && !Array.isArray(value) && Object.hasOwn(value, name) ? (value as Record<string, unknown>)[name] : undefined;
  if (doc.animations.some(anim => ['deform', 'ffd'].some(section => {
    const timeline = get(get(get(get(anim.preserved, section), skin.name), slot.name), key);
    return Array.isArray(timeline) && timeline.length > 0;
  }))) throw new Error('Remove this path\'s deform keys before changing its bone influences.');
}

function guardPathBone(doc: SkeletonDoc, slotId: Id, boneId: Id): void {
  const slot = doc.slots.find(item => item.id === slotId);
  if (!slot || !doc.bones.some(item => item.id === boneId)) throw new Error('Choose an existing path and bone.');
  for (const raw of doc.extras.path ?? []) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const constraint = raw as Record<string, unknown>;
    if (constraint.target !== slot.name || !Array.isArray(constraint.bones)) continue;
    let bone = doc.bones.find(item => item.id === boneId);
    while (bone) {
      if (constraint.bones.includes(bone.name)) throw new Error('A path cannot be bound to a bone in its constrained branch.');
      bone = doc.bones.find(item => item.id === bone!.parentId);
    }
  }
}

function pathWorld(doc: SkeletonDoc, slotId: Id, vertices: MeshVertices, pose: Pose): Float64Array {
  const slot = doc.slots.find(item => item.id === slotId);
  const boneIndex = doc.bones.findIndex(bone => bone.id === slot?.boneId);
  if (boneIndex < 0) throw new Error('Path slot bone no longer exists.');
  const fake: MeshAttachment = { type: 'mesh', name: 'path', color: { r: 1, g: 1, b: 1, a: 1 },
    uvs: [], triangles: [], vertices, hull: 0 };
  return meshWorldVertices(doc, pose, fake, pose.world[boneIndex]);
}

/** Point coordinates shown by the editor are in the slot bone's local space. */
export function pathEditorData(doc: SkeletonDoc, slotId: Id, attachment: Attachment | null | undefined,
  pose: Pose): { xy: number[]; closed: boolean; weighted: boolean } | null {
  const path = decodePath(doc, attachment);
  if (!path) return null;
  if (!path.vertices.weighted) return { xy: path.vertices.xy.slice(), closed: path.closed, weighted: false };
  const slot = doc.slots.find(item => item.id === slotId);
  const boneIndex = doc.bones.findIndex(bone => bone.id === slot?.boneId);
  if (boneIndex < 0) return null;
  try {
    const world = pathWorld(doc, slotId, path.vertices, pose), xy: number[] = [];
    for (let i = 0; i + 1 < world.length; i += 2) xy.push(...inverseTransformPoint(pose.world[boneIndex], world[i], world[i + 1]));
    return { xy, closed: path.closed, weighted: true };
  } catch { return null; }
}

/** Recompute cumulative setup lengths for export after moving a path point. */
function setupLengths(world: ArrayLike<number>, closed: boolean): number[] {
  const count = world.length / 2;
  const points = Array.from({ length: closed ? count + 1 : count - 2 }, (_, i) => {
    const index = (i + 1) % count;
    return [world[index * 2], world[index * 2 + 1]] as [number, number];
  });
  const lengths: number[] = [];
  let total = 0;
  for (let i = 0; i + 3 < points.length; i += 3) {
    const [a, b, c, d] = points.slice(i, i + 4);
    let previous = a;
    for (let step = 1; step <= 64; step++) {
      const t = step / 64, u = 1 - t;
      const next: [number, number] = [0, 1].map(axis => u ** 3 * a[axis] + 3 * u * u * t * b[axis]
        + 3 * u * t * t * c[axis] + t ** 3 * d[axis]) as [number, number];
      total += Math.hypot(next[0] - previous[0], next[1] - previous[1]); previous = next;
    }
    lengths.push(total);
  }
  return lengths;
}

type Point = [number, number];
const middle = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const extend = (origin: Point, handle: Point): Point => [2 * handle[0] - origin[0], 2 * handle[1] - origin[1]];

/** Split a cubic at its midpoint, retaining the exact curve on both sides. */
function splitCubic(points: Point[], start: number): Point[] {
  const [p0, p1, p2, p3] = points.slice(start, start + 4);
  const a = middle(p0, p1), b = middle(p1, p2), c = middle(p2, p3);
  const d = middle(a, b), e = middle(b, c);
  return [...points.slice(0, start), p0, a, d, middle(d, e), e, c, p3, ...points.slice(start + 4)];
}

/** Edit unweighted setup path knot count. Existing deform coordinate indices must stay valid. */
export function changePathTopology(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  vertex: number, action: 'insert' | 'delete'): SkeletonDoc {
  const { attachment, path } = pathEntry(doc, skinId, slotId, key);
  if (path.vertices.weighted) throw new Error('Unbind this path before changing its knot count.');
  guardPathDeform(doc, skinId, slotId, key);
  const xy = path.vertices.xy, count = xy.length / 2;
  if (!Number.isInteger(vertex) || vertex < 1 || vertex >= count || vertex % 3 !== 1)
    throw new Error('Choose a path knot.');
  if (action === 'insert' && count + 3 > 65535) throw new Error('Path has too many points.');
  if (action === 'delete' && count <= 6) throw new Error('A path needs at least one open or two closed curves.');
  const rawPoints: Point[] = Array.from({ length: count }, (_, i) => [xy[i * 2], xy[i * 2 + 1]]);
  // The first and last open vertices are extension handles; closed paths wrap the last handle to the first knot.
  const ordered = path.closed
    ? [...rawPoints.slice(1), rawPoints[0], rawPoints[1]]
    : rawPoints.slice(1, -1);
  const knot = (vertex - 1) / 3;
  let changed: Point[];
  if (action === 'insert') {
    if (!path.closed && vertex === count - 2) throw new Error('Choose a knot before the end of the open path.');
    changed = splitCubic(ordered, knot * 3);
  } else if (!path.closed) {
    if (vertex === 1 || vertex === count - 2) throw new Error('Open path endpoints cannot be deleted.');
    const next = ordered.slice(), i = knot * 3;
    next[i - 2] = extend(next[i - 3], next[i - 2]);
    next[i + 2] = extend(next[i + 3], next[i + 2]);
    changed = next.filter((_, position) => position < i - 1 || position > i + 1);
  } else {
    const ring = ordered.slice(0, -1), i = knot * 3;
    ring[(i - 2 + count) % count] = extend(ring[(i - 3 + count) % count], ring[(i - 2 + count) % count]);
    ring[(i + 2) % count] = extend(ring[(i + 3) % count], ring[(i + 2) % count]);
    const remove = new Set([(i - 1 + count) % count, i, (i + 1) % count]);
    const kept = ring.filter((_, i) => !remove.has(i));
    changed = knot === 0 ? [...kept.slice(1), kept[0]] : kept;
    changed.push(changed[0]);
  }
  const nextCount = count + (action === 'insert' ? 3 : -3);
  const result = path.closed
    ? [changed[nextCount - 1], ...changed.slice(0, nextCount - 1)]
    : [rawPoints[0], ...changed, rawPoints[count - 1]];
  if (result.length !== nextCount || result.some(point => point.some(value => !Number.isFinite(value))))
    throw new Error('Path topology could not be updated.');
  // commitPathVertices recomputes cumulative lengths from the new setup shape.
  return commitPathVertices(doc, skinId, slotId, key, { weighted: false, xy: result.flat() });
}

export function movePathVertex(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  vertex: number, x: number, y: number, previewSkin?: Skin): SkeletonDoc {
  const skinIndex = doc.skins.findIndex(skin => skin.id === skinId);
  const skin = doc.skins[skinIndex];
  const entryIndex = skin?.entries.findIndex(entry => entry.slotId === slotId && entry.key === key) ?? -1;
  const attachment = skin?.entries[entryIndex]?.attachment;
  const path = decodePath(doc, attachment);
  if (!path || attachment?.type !== 'preserved') throw new Error('Choose a path with valid control points and weights.');
  const count = path.vertices.weighted ? path.vertices.influences.length : path.vertices.xy.length / 2;
  if (!Number.isInteger(vertex) || vertex < (path.closed ? 0 : 1) || vertex >= (path.closed ? count : count - 1)
    || !Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Invalid path point.');
  let vertices: MeshVertices;
  if (!path.vertices.weighted) {
    const xy = path.vertices.xy.slice(); xy[vertex * 2] = x; xy[vertex * 2 + 1] = y;
    vertices = { weighted: false, xy };
  } else {
    const pose = poseAt(doc, null, 0, previewSkin ?? skin);
    const slot = doc.slots.find(item => item.id === slotId);
    const slotBone = doc.bones.findIndex(bone => bone.id === slot?.boneId);
    if (slotBone < 0) throw new Error('Path slot bone no longer exists.');
    const world = pathWorld(doc, slotId, path.vertices, pose);
    const [targetX, targetY] = transformPoint(pose.world[slotBone], x, y);
    const old = path.vertices.influences[vertex];
    const total = old.weights.reduce((sum, weight) => sum + weight, 0);
    const dx = (targetX - world[vertex * 2]) / total, dy = (targetY - world[vertex * 2 + 1]) / total;
    const updated = { ...old, xs: old.xs.slice(), ys: old.ys.slice(), boneIds: old.boneIds.slice(), weights: old.weights.slice() };
    for (let i = 0; i < old.boneIds.length; i++) {
      const bone = doc.bones.findIndex(item => item.id === old.boneIds[i]);
      if (bone < 0) throw new Error('Path influence bone no longer exists.');
      const [wx, wy] = transformPoint(pose.world[bone], old.xs[i], old.ys[i]);
      [updated.xs[i], updated.ys[i]] = inverseTransformPoint(pose.world[bone], wx + dx, wy + dy);
    }
    const influences = path.vertices.influences.slice(); influences[vertex] = updated;
    vertices = { weighted: true, influences };
  }
  const setupPose = createSetupPose(doc); updateWorldTransforms(doc, setupPose);
  const lengths = setupLengths(pathWorld(doc, slotId, vertices, setupPose), path.closed);
  if (lengths.some(length => !Number.isFinite(length)) || lengths.at(-1)! < 1e-8) throw new Error('Path length must be greater than zero.');
  const skins = doc.skins.slice(), entries = skin.entries.slice();
  entries[entryIndex] = { ...entries[entryIndex], attachment: { ...attachment,
    raw: { ...attachment.raw, vertices: encodeMeshVertices(vertices, new Map(doc.bones.map((bone, i) => [bone.id, i]))), lengths } } };
  skins[skinIndex] = { ...skin, entries };
  return { ...doc, skins };
}

/** Bind all points to a bone while retaining their current setup-world positions. */
export function bindPathToBone(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, boneId: Id): SkeletonDoc {
  guardPathDeform(doc, skinId, slotId, key); guardPathBone(doc, slotId, boneId);
  const { skin, path } = pathEntry(doc, skinId, slotId, key);
  if (path.vertices.weighted) throw new Error('Path is already bound.');
  const bone = doc.bones.findIndex(item => item.id === boneId), pose = poseAt(doc, null, 0, skin);
  const world = pathWorld(doc, slotId, path.vertices, pose);
  const influences = Array.from({ length: world.length / 2 }, (_, i) => {
    const [x, y] = inverseTransformPoint(pose.world[bone], world[i * 2], world[i * 2 + 1]);
    return { boneIds: [boneId], xs: [x], ys: [y], weights: [1] };
  });
  return commitPathVertices(doc, skinId, slotId, key, { weighted: true, influences });
}

function copyInfluence(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, vertex: number) {
  const context = pathEntry(doc, skinId, slotId, key);
  if (!context.path.vertices.weighted) throw new Error('Bind the path before editing weights.');
  const influences = context.path.vertices.influences.slice();
  if (!Number.isInteger(vertex) || vertex < 0 || vertex >= influences.length) throw new Error('Path point no longer exists.');
  const old = influences[vertex];
  const item = { boneIds: old.boneIds.slice(), xs: old.xs.slice(), ys: old.ys.slice(), weights: old.weights.slice() };
  return { ...context, influences, item };
}

/** Add a bone to one point, preserving the point's current position. */
export function addPathInfluence(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  vertex: number, boneId: Id, weight = 0.5): SkeletonDoc {
  guardPathDeform(doc, skinId, slotId, key); guardPathBone(doc, slotId, boneId);
  if (!Number.isFinite(weight) || weight <= 0 || weight >= 1) throw new Error('Influence weight must be between 0 and 1.');
  const context = copyInfluence(doc, skinId, slotId, key, vertex), { item, influences, skin } = context;
  if (item.boneIds.includes(boneId)) throw new Error('Bone already influences this point.');
  const pose = poseAt(doc, null, 0, skin), bone = doc.bones.findIndex(item => item.id === boneId);
  const world = pathWorld(doc, slotId, { weighted: true, influences }, pose);
  const total = item.weights.reduce((sum, value) => sum + value, 0);
  const factor = (1 - weight) / total;
  const correction = (1 - factor) / weight;
  const [x, y] = inverseTransformPoint(pose.world[bone], world[vertex * 2] * correction, world[vertex * 2 + 1] * correction);
  item.weights = item.weights.map(value => value * factor);
  item.boneIds.push(boneId); item.xs.push(x); item.ys.push(y); item.weights.push(weight);
  influences[vertex] = item;
  return commitPathVertices(doc, skinId, slotId, key, { weighted: true, influences });
}

/** Change one influence, normalizing other weights when the weight is edited. */
export function changePathInfluence(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  vertex: number, boneId: Id, patch: { weight?: number; x?: number; y?: number }): SkeletonDoc {
  if (Object.values(patch).some(value => value !== undefined && !Number.isFinite(value))) throw new Error('Weight values must be finite.');
  const { item, influences } = copyInfluence(doc, skinId, slotId, key, vertex);
  const index = item.boneIds.indexOf(boneId);
  if (index < 0) throw new Error('Bone no longer influences this point.');
  if (patch.weight !== undefined) {
    if (patch.weight <= 0 || patch.weight > 1 || (item.weights.length === 1 && patch.weight !== 1))
      throw new Error('Weight must be in (0, 1]; a single influence must have weight 1.');
    const other = item.weights.reduce((sum, value, i) => sum + (i === index ? 0 : value), 0);
    item.weights = item.weights.map((value, i) => i === index ? patch.weight!
      : other > 0 ? value * (1 - patch.weight!) / other : (1 - patch.weight!) / (item.weights.length - 1));
  }
  if (patch.x !== undefined) item.xs[index] = patch.x;
  if (patch.y !== undefined) item.ys[index] = patch.y;
  influences[vertex] = item;
  return commitPathVertices(doc, skinId, slotId, key, { weighted: true, influences });
}

/** Remove an influence while retaining the current point position. */
export function removePathInfluence(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  vertex: number, boneId: Id): SkeletonDoc {
  guardPathDeform(doc, skinId, slotId, key);
  const { item, influences, skin } = copyInfluence(doc, skinId, slotId, key, vertex);
  const index = item.boneIds.indexOf(boneId);
  if (index < 0) throw new Error('Bone no longer influences this point.');
  if (item.boneIds.length === 1) throw new Error('A point needs at least one influence.');
  const pose = poseAt(doc, null, 0, skin), before = pathWorld(doc, slotId, { weighted: true, influences }, pose);
  item.boneIds.splice(index, 1); item.xs.splice(index, 1); item.ys.splice(index, 1); item.weights.splice(index, 1);
  const total = item.weights.reduce((sum, value) => sum + value, 0);
  if (total <= 1e-8) throw new Error('Remaining influences must have positive total weight.');
  item.weights = item.weights.map(value => value / total); influences[vertex] = item;
  const after = pathWorld(doc, slotId, { weighted: true, influences }, pose);
  const dx = before[vertex * 2] - after[vertex * 2], dy = before[vertex * 2 + 1] - after[vertex * 2 + 1];
  for (let i = 0; i < item.boneIds.length; i++) {
    const bone = doc.bones.findIndex(value => value.id === item.boneIds[i]);
    const [wx, wy] = transformPoint(pose.world[bone], item.xs[i], item.ys[i]);
    [item.xs[i], item.ys[i]] = inverseTransformPoint(pose.world[bone], wx + dx, wy + dy);
  }
  return commitPathVertices(doc, skinId, slotId, key, { weighted: true, influences });
}

export interface PathPaintOptions { boneId: Id; radius: number; strength: number; mode: 'add' | 'erase' | 'replace' }

/** Apply one brush stroke as one document edit. Amounts are per point, in [0, 1]. */
export function paintPathWeights(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, boneId: Id,
  mode: 'add' | 'erase', changes: readonly { vertex: number; amount: number }[]): SkeletonDoc {
  if (!doc.bones.some(bone => bone.id === boneId)) throw new Error('Choose a bone to paint.');
  let result = doc;
  const unique = new Set<number>();
  for (const { vertex, amount } of changes) {
    if (!Number.isInteger(vertex) || !Number.isFinite(amount) || amount < 0 || amount > 1 || unique.has(vertex))
      throw new Error('Invalid brush stroke.');
    unique.add(vertex);
    const { item } = copyInfluence(result, skinId, slotId, key, vertex);
    const index = item.boneIds.indexOf(boneId), total = item.weights.reduce((sum, value) => sum + value, 0);
    const before = index < 0 ? 0 : item.weights[index] / total;
    const after = Math.max(0, Math.min(1, before + (mode === 'add' ? amount : -amount)));
    if (Math.abs(after - before) < 1e-8 || item.boneIds.length === 1 && index >= 0) continue;
    if (index < 0) {
      if (after <= 0) continue;
      result = addPathInfluence(result, skinId, slotId, key, vertex, boneId, Math.min(after, 1 - 1e-6));
      if (after === 1) result = changePathInfluence(result, skinId, slotId, key, vertex, boneId, { weight: 1 });
    } else if (after <= 1e-8) result = removePathInfluence(result, skinId, slotId, key, vertex, boneId);
    else result = changePathInfluence(result, skinId, slotId, key, vertex, boneId, { weight: after });
  }
  return result;
}
