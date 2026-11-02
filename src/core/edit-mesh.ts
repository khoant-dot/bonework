import type { Id } from './ids';
import { deformKeys } from './deform';
import { type MeshAttachment, type RegionAttachment, type SkeletonDoc } from './model';
import { REGION_TRIANGLES, REGION_UVS, regionWorldVertices, meshWorldVertices } from './vertices';
import { poseAt } from './animation';
import { inverseTransformPoint } from './pose';

function entryOf(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string) {
  const skinIndex = doc.skins.findIndex(skin => skin.id === skinId);
  if (skinIndex < 0) throw new Error('Skin no longer exists.');
  const entryIndex = doc.skins[skinIndex].entries.findIndex(entry => entry.slotId === slotId && entry.key === key);
  if (entryIndex < 0) throw new Error('Attachment no longer exists.');
  return { skinIndex, entryIndex, attachment: doc.skins[skinIndex].entries[entryIndex].attachment };
}

function replaceAttachment(doc: SkeletonDoc, skinIndex: number, entryIndex: number, attachment: MeshAttachment): SkeletonDoc {
  const skins = doc.skins.slice();
  const entries = skins[skinIndex].entries.slice();
  entries[entryIndex] = { ...entries[entryIndex], attachment };
  skins[skinIndex] = { ...skins[skinIndex], entries };
  return { ...doc, skins };
}

function toMesh(region: RegionAttachment): MeshAttachment {
  const identity = { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 };
  return {
    type: 'mesh', name: region.name, ...(region.path === undefined ? {} : { path: region.path }),
    color: { ...region.color }, uvs: [...REGION_UVS], triangles: [...REGION_TRIANGLES],
    vertices: { weighted: false, xy: [...regionWorldVertices(region, identity)] },
    hull: 4, width: region.width, height: region.height,
  };
}

/** Preserve the rendered shape, color and image when changing a region to an unweighted quad mesh. */
export function convertRegionToMesh(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string): SkeletonDoc {
  const { skinIndex, entryIndex, attachment } = entryOf(doc, skinId, slotId, key);
  if (attachment.type !== 'region') throw new Error('Select a region attachment to convert.');
  return replaceAttachment(doc, skinIndex, entryIndex, toMesh(attachment));
}

const cross = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
  (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

function triangulate(xy: readonly number[]): number[] {
  const n = xy.length / 2;
  if (n < 3) throw new Error('A mesh needs at least three vertices.');
  const point = (i: number): [number, number] => [xy[i * 2], xy[i * 2 + 1]];
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [x, y] = point(i), [nx, ny] = point((i + 1) % n);
    area += x * ny - nx * y;
  }
  if (Math.abs(area) < 1e-8) throw new Error('Mesh outline has zero area.');
  const sign = Math.sign(area);
  const indices = Array.from({ length: n }, (_, i) => i);
  const triangles: number[] = [];
  while (indices.length > 3) {
    let ear = -1;
    for (let p = 0; p < indices.length; p++) {
      const a = indices[(p + indices.length - 1) % indices.length];
      const b = indices[p], c = indices[(p + 1) % indices.length];
      const [ax, ay] = point(a), [bx, by] = point(b), [cx, cy] = point(c);
      if (sign * cross(ax, ay, bx, by, cx, cy) <= 1e-8) continue;
      const inside = indices.some(i => {
        if (i === a || i === b || i === c) return false;
        const [px, py] = point(i);
        return sign * cross(ax, ay, bx, by, px, py) >= -1e-8
          && sign * cross(bx, by, cx, cy, px, py) >= -1e-8
          && sign * cross(cx, cy, ax, ay, px, py) >= -1e-8;
      });
      if (!inside) { ear = p; triangles.push(a, b, c); break; }
    }
    if (ear < 0) throw new Error('Mesh outline overlaps or is degenerate.');
    indices.splice(ear, 1);
  }
  triangles.push(...indices);
  return triangles;
}

function editable(mesh: MeshAttachment): { xy: number[]; uvs: number[] } {
  if (mesh.vertices.weighted) throw new Error('Weighted mesh vertices are read-only in this editor.');
  const xy = mesh.vertices.xy;
  if (xy.length !== mesh.uvs.length || mesh.hull !== xy.length / 2 || mesh.triangles.length !== 3 * (mesh.hull - 2)) {
    throw new Error('Only simple unweighted mesh outlines can change topology.');
  }
  return { xy, uvs: mesh.uvs };
}

function changeMesh(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, transform: (mesh: MeshAttachment) => MeshAttachment): SkeletonDoc {
  const { skinIndex, entryIndex, attachment } = entryOf(doc, skinId, slotId, key);
  if (attachment.type !== 'mesh') throw new Error('Select a mesh attachment first.');
  return replaceAttachment(doc, skinIndex, entryIndex, transform(attachment));
}

function guardDeformTopology(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string): void {
  const skin = doc.skins.find(s => s.id === skinId), slot = doc.slots.find(s => s.id === slotId);
  if (!skin || !slot) return;
  if (doc.animations.some(anim => deformKeys(anim, skin.name, slot.name, key).length > 0)) {
    throw new Error('Remove this mesh\'s deform keys before adding or deleting vertices.');
  }
}

/** Bind every unweighted vertex to one bone without changing its setup-world position. */
export function bindMeshToBone(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, boneId: Id): SkeletonDoc {
  guardDeformTopology(doc, skinId, slotId, key);
  const boneIndex = doc.bones.findIndex(b => b.id === boneId);
  const slot = doc.slots.find(s => s.id === slotId);
  if (boneIndex < 0 || !slot) throw new Error('Choose an existing bone and slot.');
  const slotBoneIndex = doc.bones.findIndex(b => b.id === slot.boneId);
  const pose = poseAt(doc, null, 0);
  return changeMesh(doc, skinId, slotId, key, mesh => {
    if (mesh.vertices.weighted) throw new Error('Mesh is already weighted.');
    const world = meshWorldVertices(doc, pose, mesh, pose.world[slotBoneIndex]);
    const influences = Array.from({ length: world.length / 2 }, (_, i) => {
      const [x, y] = inverseTransformPoint(pose.world[boneIndex], world[i * 2], world[i * 2 + 1]);
      return { boneIds: [boneId], xs: [x], ys: [y], weights: [1] };
    });
    return { ...mesh, vertices: { weighted: true, influences } };
  });
}

function changeWeightedVertex(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, vertex: number,
  transform: (item: { boneIds: Id[]; xs: number[]; ys: number[]; weights: number[] }) =>
    { boneIds: Id[]; xs: number[]; ys: number[]; weights: number[] }): SkeletonDoc {
  return changeMesh(doc, skinId, slotId, key, mesh => {
    if (!mesh.vertices.weighted) throw new Error('Bind this mesh before editing weights.');
    if (!Number.isInteger(vertex) || vertex < 0 || vertex >= mesh.vertices.influences.length) throw new Error('Vertex no longer exists.');
    const influences = mesh.vertices.influences.slice();
    const old = influences[vertex];
    influences[vertex] = transform({ boneIds: old.boneIds.slice(), xs: old.xs.slice(), ys: old.ys.slice(), weights: old.weights.slice() });
    return { ...mesh, vertices: { weighted: true, influences } };
  });
}

export function addVertexInfluence(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, vertex: number,
  boneId: Id, weight = 0.5): SkeletonDoc {
  guardDeformTopology(doc, skinId, slotId, key);
  const boneIndex = doc.bones.findIndex(b => b.id === boneId);
  if (boneIndex < 0 || !Number.isFinite(weight) || weight <= 0 || weight >= 1) throw new Error('Choose a bone and weight between 0 and 1.');
  const pose = poseAt(doc, null, 0);
  const slot = doc.slots.find(s => s.id === slotId);
  const entry = doc.skins.find(s => s.id === skinId)?.entries.find(e => e.slotId === slotId && e.key === key);
  if (!slot || entry?.attachment.type !== 'mesh' || !entry.attachment.vertices.weighted) throw new Error('Choose a weighted mesh.');
  const slotBoneIndex = doc.bones.findIndex(b => b.id === slot.boneId);
  const world = meshWorldVertices(doc, pose, entry.attachment, pose.world[slotBoneIndex]);
  if (!Number.isInteger(vertex) || vertex < 0 || vertex * 2 >= world.length) throw new Error('Vertex no longer exists.');
  const [x, y] = inverseTransformPoint(pose.world[boneIndex], world[vertex * 2], world[vertex * 2 + 1]);
  return changeWeightedVertex(doc, skinId, slotId, key, vertex, item => {
    if (item.boneIds.includes(boneId)) throw new Error('Bone already influences this vertex.');
    return { boneIds: [...item.boneIds, boneId], xs: [...item.xs, x], ys: [...item.ys, y],
      weights: [...item.weights.map(w => w * (1 - weight)), weight] };
  });
}

export function changeVertexInfluence(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, vertex: number,
  boneId: Id, patch: { weight?: number; x?: number; y?: number }): SkeletonDoc {
  if (Object.values(patch).some(value => value !== undefined && !Number.isFinite(value))) throw new Error('Weight coordinates must be finite.');
  return changeWeightedVertex(doc, skinId, slotId, key, vertex, item => {
    const i = item.boneIds.indexOf(boneId);
    if (i < 0) throw new Error('Bone no longer influences this vertex.');
    if (patch.weight !== undefined) {
      if (patch.weight <= 0 || patch.weight > 1) throw new Error('Weight must be in (0, 1].');
      if (item.weights.length === 1 && patch.weight !== 1) throw new Error('The only influence must have weight 1.');
      const otherTotal = item.weights.reduce((sum, w, j) => sum + (j === i ? 0 : w), 0);
      item.weights = item.weights.map((w, j) => j === i ? patch.weight!
        : otherTotal > 0 ? w * (1 - patch.weight!) / otherTotal : (1 - patch.weight!) / (item.weights.length - 1));
    }
    if (patch.x !== undefined) item.xs[i] = patch.x;
    if (patch.y !== undefined) item.ys[i] = patch.y;
    return item;
  });
}

export function removeVertexInfluence(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  vertex: number, boneId: Id): SkeletonDoc {
  guardDeformTopology(doc, skinId, slotId, key);
  return changeWeightedVertex(doc, skinId, slotId, key, vertex, item => {
    const i = item.boneIds.indexOf(boneId);
    if (i < 0) throw new Error('Bone no longer influences this vertex.');
    if (item.boneIds.length === 1) throw new Error('A vertex needs at least one influence.');
    item.boneIds.splice(i, 1); item.xs.splice(i, 1); item.ys.splice(i, 1); item.weights.splice(i, 1);
    const sum = item.weights.reduce((a, b) => a + b, 0);
    item.weights = item.weights.map(w => w / sum);
    return item;
  });
}

/** Move a vertex in the slot bone's local space. Weighted meshes remain read-only. */
export function moveMeshVertex(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, vertex: number, x: number, y: number): SkeletonDoc {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Vertex coordinates must be finite.');
  return changeMesh(doc, skinId, slotId, key, mesh => {
    if (mesh.vertices.weighted) throw new Error('Weighted mesh vertices are read-only in this editor.');
    const xy = mesh.vertices.xy.slice();
    if (!Number.isInteger(vertex) || vertex < 0 || vertex >= xy.length / 2) throw new Error('Vertex no longer exists.');
    xy[vertex * 2] = x; xy[vertex * 2 + 1] = y;
    const simple = mesh.hull === xy.length / 2 && mesh.triangles.length === 3 * (mesh.hull - 2);
    return { ...mesh, vertices: { weighted: false, xy }, triangles: simple ? triangulate(xy) : mesh.triangles };
  });
}

/** Insert a midpoint on one hull edge, inheriting the edge's UV interpolation. */
export function insertMeshVertex(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, after: number): SkeletonDoc {
  guardDeformTopology(doc, skinId, slotId, key);
  return changeMesh(doc, skinId, slotId, key, mesh => {
    const { xy, uvs } = editable(mesh);
    const n = xy.length / 2;
    if (!Number.isInteger(after) || after < 0 || after >= n) throw new Error('Vertex no longer exists.');
    const next = (after + 1) % n;
    const at = (after + 1) * 2;
    const vertex = [(xy[after * 2] + xy[next * 2]) / 2, (xy[after * 2 + 1] + xy[next * 2 + 1]) / 2];
    const uv = [(uvs[after * 2] + uvs[next * 2]) / 2, (uvs[after * 2 + 1] + uvs[next * 2 + 1]) / 2];
    const result = [...xy.slice(0, at), ...vertex, ...xy.slice(at)];
    return { ...mesh, vertices: { weighted: false, xy: result }, uvs: [...uvs.slice(0, at), ...uv, ...uvs.slice(at)],
      hull: n + 1, triangles: triangulate(result) };
  });
}

export function deleteMeshVertex(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, vertex: number): SkeletonDoc {
  guardDeformTopology(doc, skinId, slotId, key);
  return changeMesh(doc, skinId, slotId, key, mesh => {
    const { xy, uvs } = editable(mesh);
    const n = xy.length / 2;
    if (n <= 3) throw new Error('A mesh needs at least three vertices.');
    if (!Number.isInteger(vertex) || vertex < 0 || vertex >= n) throw new Error('Vertex no longer exists.');
    const at = vertex * 2;
    const result = [...xy.slice(0, at), ...xy.slice(at + 2)];
    return { ...mesh, vertices: { weighted: false, xy: result }, uvs: [...uvs.slice(0, at), ...uvs.slice(at + 2)],
      hull: n - 1, triangles: triangulate(result) };
  });
}
