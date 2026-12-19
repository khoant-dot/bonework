import type { Id } from './ids';
import { deformKeys } from './deform';
import { record } from './constraint-values';
import { resolveRenderableAttachment } from './linked-mesh';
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

export function triangulate(xy: readonly number[]): number[] {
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
  return delaunayOptimize(xy, triangles, n);
}

/**
 * Constrained Lawson edge-flipping: improves interior triangle angles while keeping all hull edges
 * and any explicitly locked manual edges untouched. Preserves winding sign and never creates inverted faces.
 */
export function delaunayOptimize(
  xy: readonly number[],
  triangles: readonly number[],
  hull: number,
  lockedEdges?: readonly number[],
): number[] {
  const tris = triangles.slice();
  const triCount = tris.length / 3;
  if (triCount < 2) return tris;
  const edgeKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  const locked = new Set<string>();
  for (let i = 0; i < hull; i++) locked.add(edgeKey(i, (i + 1) % hull));
  if (lockedEdges) {
    for (let i = 0; i + 1 < lockedEdges.length; i += 2) {
      locked.add(edgeKey(lockedEdges[i] / 2, lockedEdges[i + 1] / 2));
    }
  }
  const minAngleScore = (a: number, b: number, c: number): number => {
    const ax = xy[a * 2], ay = xy[a * 2 + 1];
    const bx = xy[b * 2], by = xy[b * 2 + 1];
    const cx = xy[c * 2], cy = xy[c * 2 + 1];
    const ab = Math.hypot(bx - ax, by - ay);
    const bc = Math.hypot(cx - bx, cy - by);
    const ca = Math.hypot(ax - cx, ay - cy);
    const area2 = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    if (area2 < 1e-9 || ab < 1e-9 || bc < 1e-9 || ca < 1e-9) return 0;
    // Sin of minimum angle = area2 / max(product of two adjacent sides)
    return area2 / Math.max(ab * bc, bc * ca, ca * ab);
  };

  const maxPasses = Math.max(64, triCount * 4);
  for (let pass = 0; pass < maxPasses; pass++) {
    let flipped = false;
    const edgeToTri = new Map<string, { t: number; a: number; b: number; opp: number }>();
    const touched = new Set<number>();
    for (let t = 0; t < triCount; t++) {
      if (touched.has(t)) continue;
      const i0 = tris[t * 3], i1 = tris[t * 3 + 1], i2 = tris[t * 3 + 2];
      const edges: [number, number, number][] = [[i0, i1, i2], [i1, i2, i0], [i2, i0, i1]];
      for (const [u, v, opp] of edges) {
        const key = edgeKey(u, v);
        if (locked.has(key)) continue;
        const other = edgeToTri.get(key);
        if (!other) {
          edgeToTri.set(key, { t, a: u, b: v, opp });
          continue;
        }
        if (touched.has(other.t)) continue;
        // Triangle 1: (other.a, other.b, other.opp); Triangle 2: (u, v, opp) with u===other.b, v===other.a
        const a = other.a, b = other.b, c = other.opp, d = opp;
        const area1 = cross(xy[a * 2], xy[a * 2 + 1], xy[b * 2], xy[b * 2 + 1], xy[c * 2], xy[c * 2 + 1]);
        const area2 = cross(xy[b * 2], xy[b * 2 + 1], xy[a * 2], xy[a * 2 + 1], xy[d * 2], xy[d * 2 + 1]);
        const sign = Math.sign(area1);
        if (sign === 0 || Math.sign(area2) !== sign) continue;
        // Proposed flipped triangles preserving same winding sign: (a, d, c) and (b, c, d)
        const nArea1 = cross(xy[a * 2], xy[a * 2 + 1], xy[d * 2], xy[d * 2 + 1], xy[c * 2], xy[c * 2 + 1]);
        const nArea2 = cross(xy[b * 2], xy[b * 2 + 1], xy[c * 2], xy[c * 2 + 1], xy[d * 2], xy[d * 2 + 1]);
        if (nArea1 * sign <= 1e-8 || nArea2 * sign <= 1e-8) continue;
        const before = Math.min(minAngleScore(a, b, c), minAngleScore(b, a, d));
        const after = Math.min(minAngleScore(a, d, c), minAngleScore(b, c, d));
        if (after > before + 1e-6) {
          tris[other.t * 3] = a; tris[other.t * 3 + 1] = d; tris[other.t * 3 + 2] = c;
          tris[t * 3] = b; tris[t * 3 + 1] = c; tris[t * 3 + 2] = d;
          touched.add(other.t);
          touched.add(t);
          flipped = true;
          break;
        }
      }
    }
    if (!flipped) break;
  }
  return tris;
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
  const own = (value: unknown, name: string): unknown => record(value) && Object.hasOwn(value, name) ? value[name] : undefined;
  if (doc.animations.some(anim => {
    const keys = own(own(own(anim.preserved.ffd, skin.name), slot.name), key);
    return Array.isArray(keys) && keys.length > 0;
  })) throw new Error('Legacy FFD keys must be converted or removed before changing mesh topology or bindings.');
  const source = skin.entries.find(e => e.slotId === slotId && e.key === key)?.attachment;
  if (source?.type !== 'mesh') return;
  for (const linkedSkin of doc.skins) for (const entry of linkedSkin.entries) {
    if (entry.slotId !== slotId || entry.attachment.type !== 'preserved' || entry.attachment.spineType !== 'linkedmesh') continue;
    const resolved = resolveRenderableAttachment(doc, linkedSkin, slotId, entry.key);
    if (resolved?.attachment.type !== 'mesh' || resolved.attachment.vertices !== source.vertices) continue;
    if (doc.animations.some(anim => ['deform', 'ffd'].some(section => {
      const keys = own(own(own(anim.preserved[section], linkedSkin.name), slot.name), entry.key);
      return Array.isArray(keys) && keys.length > 0;
    }))) throw new Error(`Linked mesh '${entry.key}' has deform or FFD keys. Remove them before changing its source topology or bindings.`);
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
    item.weights = item.weights.map(w => sum > 0 ? w / sum : 1 / item.weights.length);
    return item;
  });
}

const isSimple = (mesh: MeshAttachment) => !mesh.vertices.weighted
  && !mesh.edges?.length && mesh.hull === vertexCount(mesh) && mesh.triangles.length === 3 * (mesh.hull - 2);

function checkMovedTriangles(before: readonly number[], after: readonly number[], triangles: readonly number[], vertex: number): void {
  for (let t = 0; t < triangles.length; t += 3) {
    const ids = triangles.slice(t, t + 3); if (!ids.includes(vertex)) continue;
    const area = (xy: readonly number[]) => { const [a, b, c] = ids.map(i => i * 2); return cross(xy[a], xy[a + 1], xy[b], xy[b + 1], xy[c], xy[c + 1]); };
    const a = area(before), b = area(after);
    if (!Number.isFinite(b) || Math.abs(b) <= Math.max(1e-14, Math.abs(a) * 1e-10) || Math.sign(a) !== Math.sign(b)) {
      throw new Error('This move would fold or collapse a mesh triangle. Keep the vertex inside its surrounding edges.');
    }
  }
}

/** Move a vertex to (x, y) in the slot bone's setup space. A weighted vertex keeps its weights. */
export function moveMeshVertex(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, vertex: number, x: number, y: number): SkeletonDoc {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Vertex coordinates must be finite.');
  return changeMesh(doc, skinId, slotId, key, mesh => {
    if (!Number.isInteger(vertex) || vertex < 0 || vertex >= vertexCount(mesh)) throw new Error('Vertex no longer exists.');
    if (!mesh.vertices.weighted) {
      const xy = mesh.vertices.xy.slice();
      xy[vertex * 2] = x; xy[vertex * 2 + 1] = y;
      if (!isSimple(mesh)) checkMovedTriangles(mesh.vertices.xy, xy, mesh.triangles, vertex);
      return { ...mesh, vertices: { weighted: false, xy }, triangles: isSimple(mesh) ? triangulate(xy) : mesh.triangles };
    }
    const { pose, slotBone } = setupOf(doc, slotId);
    const before = setupPositions(doc, pose, slotBone, mesh).local, after = before.slice();
    after[vertex * 2] = x; after[vertex * 2 + 1] = y;
    checkMovedTriangles(before, after, mesh.triangles, vertex);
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
    ? { weighted: true, influences: weights.map((w, i) => {
      const oldIndex = parts.weights?.indexOf(w) ?? -1;
      if (mesh.vertices.weighted && oldIndex >= 0 && local[i * 2] === parts.local[oldIndex * 2]
        && local[i * 2 + 1] === parts.local[oldIndex * 2 + 1]) return mesh.vertices.influences[oldIndex];
      return influenceAt(doc, parts.pose, ...transformPoint(parts.slotBone, local[i * 2], local[i * 2 + 1]), w);
    }) }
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
    const edges:number[]=[];
    for(let i=0;i<(mesh.edges?.length??0);i+=2) {
      const c=mesh.edges![i]/2,d=mesh.edges![i+1]/2;
      if((c===after&&d===next)||(c===next&&d===after)) edges.push(shift(c)*2,at*2,at*2,shift(d)*2);
      else edges.push(shift(c)*2,shift(d)*2);
    }
    return {...assemble(doc, mesh, parts, insert(parts.local, midpoint(parts.local)), insert(mesh.uvs, midpoint(mesh.uvs)),
      weights, triangles, mesh.hull + 1), ...(mesh.edges ? {edges} : {})};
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
      const blend = (list: readonly number[]) => [0, 1].map(c => list[i * 2 + c] * u + list[j * 2 + c] * v + list[k * 2 + c] * w);
      if (Math.max(u,v,w)>1-1e-8) return mesh;
      if (Math.min(u, v, w) < 1e-8) {
        const [a,b]=u<1e-8?[j,k]:v<1e-8?[k,i]:[i,j];
        const hullEdge=a<mesh.hull&&b<mesh.hull&&((a+1)%mesh.hull===b||(b+1)%mesh.hull===a);
        const at=hullEdge?(Math.abs(a-b)===1?Math.max(a,b):mesh.hull):n;
        const shift=(v:number)=>v>=at?v+1:v, triangles:number[]=[];
        for(let q=0;q<mesh.triangles.length;q+=3) {
          const tri=mesh.triangles.slice(q,q+3);
          if(tri.includes(a)&&tri.includes(b)) triangles.push(...tri.map(v=>v===a?at:shift(v)),...tri.map(v=>v===b?at:shift(v)));
          else triangles.push(...tri.map(shift));
        }
        const insert=<T>(list:T[], values:T[])=>[...list.slice(0,at*values.length),...values,...list.slice(at*values.length)];
        const weights=parts.weights&&insert(parts.weights,[blendWeights([{weights:parts.weights[i],amount:u},{weights:parts.weights[j],amount:v},{weights:parts.weights[k],amount:w}])]);
        const edges:number[]=[];
        for(let q=0;q<(mesh.edges?.length??0);q+=2) {const c=mesh.edges![q]/2,d=mesh.edges![q+1]/2;
          if((c===a&&d===b)||(c===b&&d===a)) edges.push(shift(c)*2,at*2,at*2,shift(d)*2);else edges.push(shift(c)*2,shift(d)*2);}
        return {...assemble(doc,mesh,parts,insert(p,[x,y]),insert(mesh.uvs,blend(mesh.uvs)),weights,triangles,mesh.hull+(hullEdge?1:0)),edges};
      }
      const triangles = mesh.triangles.slice();
      triangles.splice(t, 3, i, j, n, j, k, n, k, i, n);
      const weights = parts.weights && [...parts.weights, blendWeights([{ weights: parts.weights[i], amount: u },
        { weights: parts.weights[j], amount: v }, { weights: parts.weights[k], amount: w }])];
      return {...assemble(doc, mesh, parts, [...p, x, y], [...mesh.uvs, ...blend(mesh.uvs)], weights, triangles, mesh.hull), ...(mesh.edges ? {edges:mesh.edges.slice()} : {})};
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
    const edges:number[]=[];
    for(let i=0;i<(mesh.edges?.length??0);i+=2) {
      const a=mesh.edges![i]/2,b=mesh.edges![i+1]/2;
      if(a!==vertex&&b!==vertex) edges.push((a>vertex?a-1:a)*2,(b>vertex?b-1:b)*2);
    }
    return {...assemble(doc, mesh, parts, drop(p, 2), drop(mesh.uvs, 2), parts.weights && drop(parts.weights, 1),
      kept.map(i => i > vertex ? i - 1 : i), vertex < mesh.hull ? mesh.hull - 1 : mesh.hull), ...(mesh.edges ? {edges} : {})};
  });
}
