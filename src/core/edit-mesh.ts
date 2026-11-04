import type { Id } from './ids';
import { deformKeys } from './deform';
import { type MeshAttachment, type RegionAttachment, type SkeletonDoc } from './model';
import { REGION_TRIANGLES, REGION_UVS, regionWorldVertices, meshWorldVertices } from './vertices';
import { poseAt } from './animation';
import { inverseTransformPoint, transformPoint } from './pose';
import { blendWeights, influenceAt, setupOf, setupPositions, vertexCount, weightsOf } from './mesh-weight-math';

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

export function changeMesh(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, transform: (mesh: MeshAttachment) => MeshAttachment): SkeletonDoc {
  const { skinIndex, entryIndex, attachment } = entryOf(doc, skinId, slotId, key);
  if (attachment.type !== 'mesh') throw new Error('Select a mesh attachment first.');
  return replaceAttachment(doc, skinIndex, entryIndex, transform(attachment));
}

export function guardDeformTopology(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string): void {
  const skin = doc.skins.find(s => s.id === skinId), slot = doc.slots.find(s => s.id === slotId);
  if (!skin || !slot) return;
  if (doc.animations.some(anim => deformKeys(anim, skin.name, slot.name, key).length > 0)) {
    throw new Error('Remove this mesh\'s deform keys before adding or deleting vertices or changing its weights.');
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

const isSimple = (mesh: MeshAttachment) => !mesh.vertices.weighted
  && mesh.hull === vertexCount(mesh) && mesh.triangles.length === 3 * (mesh.hull - 2);

/** Move a vertex to (x, y) in the slot bone's setup space. A weighted vertex keeps its weights. */
export function moveMeshVertex(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, vertex: number, x: number, y: number): SkeletonDoc {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Vertex coordinates must be finite.');
  return changeMesh(doc, skinId, slotId, key, mesh => {
    if (!Number.isInteger(vertex) || vertex < 0 || vertex >= vertexCount(mesh)) throw new Error('Vertex no longer exists.');
    if (!mesh.vertices.weighted) {
      const xy = mesh.vertices.xy.slice();
      xy[vertex * 2] = x; xy[vertex * 2 + 1] = y;
      return { ...mesh, vertices: { weighted: false, xy }, triangles: isSimple(mesh) ? triangulate(xy) : mesh.triangles };
    }
    const { pose, slotBone } = setupOf(doc, slotId);
    const influences = mesh.vertices.influences.slice();
    influences[vertex] = influenceAt(doc, pose, ...transformPoint(slotBone, x, y), weightsOf(influences[vertex]));
    return { ...mesh, vertices: { weighted: true, influences } };
  });
}

/** Positions, UVs and weights of a mesh as parallel per-vertex lists, for topology edits. */
function explode(doc: SkeletonDoc, slotId: Id, mesh: MeshAttachment) {
  const { pose, slotBone } = setupOf(doc, slotId);
  const { local } = setupPositions(doc, pose, slotBone, mesh);
  const weights = mesh.vertices.weighted ? mesh.vertices.influences.map(weightsOf) : null;
  return { pose, slotBone, local, weights };
}

/** Rebuild a mesh from per-vertex lists; weighted meshes stay weighted at the same setup positions. */
function assemble(doc: SkeletonDoc, mesh: MeshAttachment, parts: ReturnType<typeof explode>, local: number[], uvs: number[],
  weights: ReturnType<typeof weightsOf>[] | null, triangles: number[], hull: number): MeshAttachment {
  const { edges: _edges, ...rest } = mesh;
  const vertices: MeshAttachment['vertices'] = weights
    ? { weighted: true, influences: weights.map((w, i) => influenceAt(doc, parts.pose,
      ...transformPoint(parts.slotBone, local[i * 2], local[i * 2 + 1]), w)) }
    : { weighted: false, xy: local };
  return { ...rest, vertices, uvs, triangles, hull };
}

/**
 * Insert a midpoint on the hull edge from `after` to the next hull vertex. A simple outline is triangulated again;
 * otherwise the triangle on that edge is split in two. Weighted meshes blend the two ends' weights.
 */
export function insertMeshVertex(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, after: number): SkeletonDoc {
  guardDeformTopology(doc, skinId, slotId, key);
  return changeMesh(doc, skinId, slotId, key, mesh => {
    if (isSimple(mesh)) {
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
    }
    if (!Number.isInteger(after) || after < 0 || after >= mesh.hull) throw new Error('Select a hull (outline) vertex to insert after.');
    const parts = explode(doc, slotId, mesh), next = (after + 1) % mesh.hull, at = after + 1;
    const shift = (i: number) => i >= at ? i + 1 : i;
    const a = shift(after), b = shift(next);
    const triangles = mesh.triangles.map(shift), found = [];
    for (let t = 0; t < triangles.length; t += 3) {
      const tri = triangles.slice(t, t + 3);
      if (tri.includes(a) && tri.includes(b)) found.push(t);
    }
    if (found.length !== 1) throw new Error('This outline edge is not part of exactly one triangle.');
    const tri = triangles.slice(found[0], found[0] + 3);
    triangles.splice(found[0], 3, ...tri.map(i => i === b ? at : i), ...tri.map(i => i === a ? at : i));
    const insert = <T>(list: T[], value: T[]) => [...list.slice(0, at * value.length), ...value, ...list.slice(at * value.length)];
    const midpoint = (list: readonly number[]) => [(list[after * 2] + list[next * 2]) / 2, (list[after * 2 + 1] + list[next * 2 + 1]) / 2];
    const weights = parts.weights && insert(parts.weights,
      [blendWeights([{ weights: parts.weights[after], amount: 0.5 }, { weights: parts.weights[next], amount: 0.5 }])]);
    return assemble(doc, mesh, parts, insert(parts.local, midpoint(parts.local)), insert(mesh.uvs, midpoint(mesh.uvs)),
      weights, triangles, mesh.hull + 1);
  });
}

/**
 * Add an interior vertex at (x, y) in the slot bone's setup space by splitting the triangle under it in three.
 * Its UV, and its weights on a weighted mesh, are interpolated from that triangle's corners.
 */
export function addMeshVertex(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, x: number, y: number): SkeletonDoc {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Vertex coordinates must be finite.');
  guardDeformTopology(doc, skinId, slotId, key);
  return changeMesh(doc, skinId, slotId, key, mesh => {
    const parts = explode(doc, slotId, mesh), p = parts.local, n = p.length / 2;
    for (let t = 0; t + 2 < mesh.triangles.length; t += 3) {
      const [i, j, k] = mesh.triangles.slice(t, t + 3);
      const area = cross(p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1], p[k * 2], p[k * 2 + 1]);
      if (Math.abs(area) < 1e-12) continue;
      const u = cross(x, y, p[j * 2], p[j * 2 + 1], p[k * 2], p[k * 2 + 1]) / area;
      const v = cross(p[i * 2], p[i * 2 + 1], x, y, p[k * 2], p[k * 2 + 1]) / area, w = 1 - u - v;
      if (u < -1e-9 || v < -1e-9 || w < -1e-9) continue;
      if (Math.min(u, v, w) < 1e-4) throw new Error('That point is on a mesh edge. Click inside a triangle.');
      const blend = (list: readonly number[]) => [0, 1].map(c => list[i * 2 + c] * u + list[j * 2 + c] * v + list[k * 2 + c] * w);
      const triangles = mesh.triangles.slice();
      triangles.splice(t, 3, i, j, n, j, k, n, k, i, n);
      const weights = parts.weights && [...parts.weights, blendWeights([{ weights: parts.weights[i], amount: u },
        { weights: parts.weights[j], amount: v }, { weights: parts.weights[k], amount: w }])];
      return assemble(doc, mesh, parts, [...p, x, y], [...mesh.uvs, ...blend(mesh.uvs)], weights, triangles, mesh.hull);
    }
    throw new Error('Click inside the mesh to add a vertex.');
  });
}

/**
 * Delete a vertex and fill the hole its triangles leave. Hull vertices keep the outline closed; at least three
 * hull vertices remain. Works on weighted meshes and meshes with interior vertices.
 */
export function deleteMeshVertex(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, vertex: number): SkeletonDoc {
  guardDeformTopology(doc, skinId, slotId, key);
  return changeMesh(doc, skinId, slotId, key, mesh => {
    if (isSimple(mesh)) {
      const { xy, uvs } = editable(mesh);
      const n = xy.length / 2;
      if (n <= 3) throw new Error('A mesh needs at least three vertices.');
      if (!Number.isInteger(vertex) || vertex < 0 || vertex >= n) throw new Error('Vertex no longer exists.');
      const at = vertex * 2;
      const result = [...xy.slice(0, at), ...xy.slice(at + 2)];
      return { ...mesh, vertices: { weighted: false, xy: result }, uvs: [...uvs.slice(0, at), ...uvs.slice(at + 2)],
        hull: n - 1, triangles: triangulate(result) };
    }
    const n = vertexCount(mesh);
    if (!Number.isInteger(vertex) || vertex < 0 || vertex >= n) throw new Error('Vertex no longer exists.');
    if (vertex < mesh.hull && mesh.hull <= 3) throw new Error('A mesh outline needs at least three vertices.');
    const parts = explode(doc, slotId, mesh), p = parts.local;
    // Each triangle around the vertex, rotated to start at it, gives the edge opposite it; they chain into the hole's outline.
    const next = new Map<number, number>(), kept: number[] = [];
    for (let t = 0; t + 2 < mesh.triangles.length; t += 3) {
      const tri = mesh.triangles.slice(t, t + 3), at = tri.indexOf(vertex);
      if (at < 0) { kept.push(...tri); continue; }
      const from = tri[(at + 1) % 3], to = tri[(at + 2) % 3];
      if (next.has(from)) throw new Error('This vertex\'s triangles overlap, so it cannot be deleted.');
      next.set(from, to);
    }
    const targets = new Set(next.values()), starts = [...next.keys()].filter(from => !targets.has(from));
    if (starts.length > 1 || vertex < mesh.hull !== (starts.length === 1)) throw new Error('This vertex\'s triangles do not form a fan, so it cannot be deleted.');
    const ring = [starts[0] ?? next.keys().next().value!];
    while (ring.length <= next.size) {
      const after = next.get(ring[ring.length - 1]);
      if (after === undefined || after === ring[0]) break;
      ring.push(after);
    }
    if (ring.length !== (starts.length ? next.size + 1 : next.size)) throw new Error('This vertex\'s triangles do not form a fan, so it cannot be deleted.');
    if (ring.length >= 3) {
      const fill = triangulate(ring.flatMap(i => [p[i * 2], p[i * 2 + 1]]));
      kept.push(...fill.map(i => ring[i]));
    }
    const drop = <T>(list: T[], size: number) => [...list.slice(0, vertex * size), ...list.slice((vertex + 1) * size)];
    if (!kept.length) throw new Error('A mesh needs at least one triangle.');
    return assemble(doc, mesh, parts, drop(p, 2), drop(mesh.uvs, 2), parts.weights && drop(parts.weights, 1),
      kept.map(i => i > vertex ? i - 1 : i), vertex < mesh.hull ? mesh.hull - 1 : mesh.hull);
  });
}
