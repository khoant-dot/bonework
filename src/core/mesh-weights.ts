import type { Id } from './ids';
import type { MeshAttachment, SkeletonDoc } from './model';
import { transformPoint, type Pose } from './pose';
import { changeMesh, guardDeformTopology } from './edit-mesh';
import { blendWeights, influenceAt, setupOf, setupPositions, vertexCount, weightsOf, type VertexWeights } from './mesh-weight-math';

/** At most this many bones influence one vertex after Auto weights. */
export const AUTO_MAX_BONES = 4;
const AUTO_FALLOFF = 3;

/**
 * Replace the weights of a mesh, keeping every vertex where it is drawn in the setup pose.
 * `compute` gets the current normalized weights (null when unweighted) and returns the new ones.
 */
function reweight(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  compute: (current: VertexWeights[] | null, mesh: MeshAttachment, world: Float64Array, pose: Pose) => VertexWeights[]): SkeletonDoc {
  guardDeformTopology(doc, skinId, slotId, key);
  const { pose, slotBone } = setupOf(doc, slotId);
  return changeMesh(doc, skinId, slotId, key, mesh => {
    const { world } = setupPositions(doc, pose, slotBone, mesh);
    const current = mesh.vertices.weighted ? mesh.vertices.influences.map(weightsOf) : null;
    const next = compute(current, mesh, world, pose);
    const influences = next.map((weights, i) => {
      const total = [...weights.values()].reduce((sum, w) => sum + w, 0);
      const old = current?.[i];
      // Imported bind coordinates can differ between influences. Untouched weights must
      // preserve those coordinates or painting elsewhere silently changes animation.
      if (mesh.vertices.weighted && old && old.size === weights.size && total > 0
        && [...weights].every(([id, w]) => old.has(id) && Math.abs(old.get(id)! - w / total) < 1e-12)) {
        return mesh.vertices.influences[i];
      }
      return influenceAt(doc, pose, world[i * 2], world[i * 2 + 1], weights);
    });
    return { ...mesh, vertices: { weighted: true, influences } };
  });
}

function checkBones(doc: SkeletonDoc, boneIds: readonly Id[]): void {
  if (!boneIds.length) throw new Error('Choose at least one bone.');
  if (new Set(boneIds).size !== boneIds.length) throw new Error('Each bone can be chosen once.');
  if (boneIds.some(id => !doc.bones.some(bone => bone.id === id))) throw new Error('Choose existing bones.');
}

function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy;
  const t = length > 1e-12 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** Keep the strongest bones (at least one), drop weights under `threshold`, normalize. */
export function pruneWeights(weights: VertexWeights, threshold: number, maxBones: number): VertexWeights {
  const sorted = [...weights].filter(([, weight]) => weight > 0).sort((a, b) => b[1] - a[1]);
  const kept = sorted.filter(([, weight], i) => i === 0 || i < maxBones && weight >= threshold);
  const total = kept.reduce((sum, [, weight]) => sum + weight, 0);
  return new Map(kept.map(([boneId, weight]) => [boneId, weight / total]));
}

/**
 * Spine's Auto: weight each vertex to the chosen bones by its distance to each bone (origin to tip),
 * falling off with the cube of the distance, then keep the strongest four. Works on unweighted meshes (bind)
 * and on weighted ones (rebind); the mesh keeps its setup shape.
 */
export function autoWeightMesh(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, boneIds: readonly Id[]): SkeletonDoc {
  checkBones(doc, boneIds);
  return reweight(doc, skinId, slotId, key, (_current, _mesh, world, pose) => {
    const segments = boneIds.map(id => {
      const index = doc.bones.findIndex(bone => bone.id === id), bone = pose.world[index];
      const [tx, ty] = transformPoint(bone, doc.bones[index].length, 0);
      return { id, ax: bone.worldX, ay: bone.worldY, bx: tx, by: ty };
    });
    return Array.from({ length: world.length / 2 }, (_, i) => {
      const distances = segments.map(s => segmentDistance(world[i * 2], world[i * 2 + 1], s.ax, s.ay, s.bx, s.by));
      const touching = distances.findIndex(distance => distance < 1e-6);
      const raw: VertexWeights = new Map(segments.map((s, k) => [s.id,
        touching >= 0 ? (k === touching ? 1 : 0) : 1 / distances[k] ** AUTO_FALLOFF]));
      return pruneWeights(raw, 0.01, AUTO_MAX_BONES);
    });
  });
}

/**
 * Smooth chain weighting for hair, tails, capes, and ribbons: projects every mesh vertex onto the
 * ordered bone chain polyline by arc length and blends neighboring bones with a smooth Gaussian kernel.
 * Prevents sharp creases or cross-gap bone pulling when bending chains deeply.
 */
export function autoWeightChainMesh(
  doc: SkeletonDoc,
  skinId: Id,
  slotId: Id,
  key: string,
  boneIds: readonly Id[],
  falloffScale = 0.85,
): SkeletonDoc {
  checkBones(doc, boneIds);
  if (boneIds.length === 1) return autoWeightMesh(doc, skinId, slotId, key, boneIds);
  return reweight(doc, skinId, slotId, key, (_current, _mesh, world, pose) => {
    const segments = boneIds.map(id => {
      const index = doc.bones.findIndex(bone => bone.id === id);
      const bone = pose.world[index];
      const len = Math.max(1, doc.bones[index].length);
      const [tx, ty] = transformPoint(bone, len, 0);
      return { id, ax: bone.worldX, ay: bone.worldY, bx: tx, by: ty, len };
    });
    const starts: number[] = [];
    const centers: number[] = [];
    let totalLen = 0;
    for (const s of segments) {
      starts.push(totalLen);
      centers.push(totalLen + s.len * 0.5);
      totalLen += s.len;
    }
    const avgLen = totalLen / segments.length;
    const sigma = Math.max(12, avgLen * Math.max(0.35, falloffScale));
    const twoSigmaSq = 2 * sigma * sigma;

    return Array.from({ length: world.length / 2 }, (_, i) => {
      const px = world[i * 2], py = world[i * 2 + 1];
      let bestDist = Infinity;
      let bestS = 0;
      for (let k = 0; k < segments.length; k++) {
        const seg = segments[k];
        const dx = seg.bx - seg.ax, dy = seg.by - seg.ay;
        const l2 = dx * dx + dy * dy;
        const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((px - seg.ax) * dx + (py - seg.ay) * dy) / l2)) : 0;
        const d = Math.hypot(px - seg.ax - t * dx, py - seg.ay - t * dy);
        if (d < bestDist) {
          bestDist = d;
          bestS = starts[k] + t * seg.len;
        }
      }
      const raw: VertexWeights = new Map();
      for (let k = 0; k < segments.length; k++) {
        const ds = bestS - centers[k];
        raw.set(segments[k].id, Math.exp(-(ds * ds) / twoSigmaSq));
      }
      return pruneWeights(raw, 0.01, AUTO_MAX_BONES);
    });
  });
}

/** Vertex → the vertices it shares a triangle edge with. */
export function meshNeighbors(mesh: MeshAttachment): Set<number>[] {
  const neighbors = Array.from({ length: vertexCount(mesh) }, () => new Set<number>());
  for (let i = 0; i + 2 < mesh.triangles.length; i += 3) {
    const tri = mesh.triangles.slice(i, i + 3);
    for (const a of tri) for (const b of tri) if (a !== b && neighbors[a] && neighbors[b]) neighbors[a].add(b);
  }
  return neighbors;
}

/** Blend each vertex's weights towards the average of its neighbours'. `vertices` limits it to some vertices. */
export function smoothMeshWeights(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, amount = 0.5,
  vertices?: readonly number[]): SkeletonDoc {
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1) throw new Error('Smoothing must be in (0, 1].');
  return reweight(doc, skinId, slotId, key, (current, mesh) => {
    if (!current) throw new Error('Bind this mesh to bones before smoothing weights.');
    const neighbors = meshNeighbors(mesh), only = vertices ? new Set(vertices) : null;
    return current.map((weights, i) => {
      const around = [...neighbors[i]];
      if (only && !only.has(i) || !around.length) return weights;
      const average = blendWeights(around.map(n => ({ weights: current[n], amount: 1 / around.length })));
      return pruneWeights(blendWeights([{ weights, amount: 1 - amount }, { weights: average, amount }]), 1e-4, Infinity);
    });
  });
}

/** Spine's Prune: drop influences under `threshold` and keep at most `maxBones` per vertex. */
export function pruneMeshWeights(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, threshold = 0.05,
  maxBones = AUTO_MAX_BONES): SkeletonDoc {
  if (!Number.isFinite(threshold) || threshold < 0 || threshold >= 1 || !Number.isInteger(maxBones) || maxBones < 1)
    throw new Error('Prune needs a threshold in [0, 1) and at least one bone.');
  return reweight(doc, skinId, slotId, key, current => {
    if (!current) throw new Error('Bind this mesh to bones before pruning weights.');
    return current.map(weights => pruneWeights(weights, threshold, maxBones));
  });
}

/** Remove a bone from every vertex of a weighted mesh, giving its weight to the vertex's other bones. */
export function removeMeshBone(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, boneId: Id): SkeletonDoc {
  return reweight(doc, skinId, slotId, key, current => {
    if (!current) throw new Error('This mesh has no weights.');
    if (current.some(weights => weights.size === 1 && weights.has(boneId)))
      throw new Error('Some vertices are weighted only to this bone. Paint them to another bone first.');
    return current.map(weights => { const next = new Map(weights); next.delete(boneId); return next; });
  });
}

/** Turn a weighted mesh back into an unweighted one in the slot bone's space, keeping its setup shape. */
export function unbindMesh(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string): SkeletonDoc {
  guardDeformTopology(doc, skinId, slotId, key);
  const { pose, slotBone } = setupOf(doc, slotId);
  return changeMesh(doc, skinId, slotId, key, mesh => {
    if (!mesh.vertices.weighted) throw new Error('This mesh has no weights.');
    return { ...mesh, vertices: { weighted: false, xy: setupPositions(doc, pose, slotBone, mesh).local } };
  });
}

/** Per-vertex share of the bones that influence a weighted mesh, for the Weights list. */
export function meshBoneUsage(mesh: MeshAttachment): { boneId: Id; vertices: number; total: number }[] {
  if (!mesh.vertices.weighted) return [];
  const usage = new Map<Id, { vertices: number; total: number }>();
  for (const item of mesh.vertices.influences) for (const [boneId, weight] of weightsOf(item)) {
    const entry = usage.get(boneId) ?? { vertices: 0, total: 0 };
    entry.vertices++; entry.total += weight; usage.set(boneId, entry);
  }
  return [...usage].map(([boneId, value]) => ({ boneId, ...value }));
}

export interface MeshPaintOptions { boneId: Id; strength: number; mode: 'add' | 'erase' | 'replace' }

/**
 * Apply one brush stroke as one document edit. `amount` is the brush's strength times its falloff, per vertex.
 * Add and Erase move the bone's weight by `amount`; Replace moves it towards `strength` by the falloff.
 * The other bones share what is left in their old proportions. A vertex with only this bone cannot lose weight.
 */
export function paintMeshWeights(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string, options: MeshPaintOptions,
  changes: readonly { vertex: number; amount: number }[]): SkeletonDoc {
  if (!doc.bones.some(bone => bone.id === options.boneId)) throw new Error('Choose a bone to paint.');
  if (!(options.strength > 0 && options.strength <= 1)) throw new Error('Brush strength must be in (0, 1].');
  const unique = new Set<number>();
  for (const { vertex, amount } of changes) {
    if (!Number.isInteger(vertex) || !Number.isFinite(amount) || amount < 0 || amount > 1 || unique.has(vertex))
      throw new Error('Invalid brush stroke.');
    unique.add(vertex);
  }
  return reweight(doc, skinId, slotId, key, current => {
    if (!current) throw new Error('Bind this mesh to bones before painting weights.');
    const next = current.slice();
    for (const { vertex, amount } of changes) {
      const weights = current[vertex];
      if (!weights) throw new Error('Vertex no longer exists.');
      const before = weights.get(options.boneId) ?? 0, rest = 1 - before;
      const after = Math.max(0, Math.min(1, options.mode === 'add' ? before + amount : options.mode === 'erase'
        ? before - amount : before + (options.strength - before) * Math.min(1, amount / options.strength)));
      if (Math.abs(after - before) < 1e-8 || after < before && rest < 1e-8) continue;
      const result: VertexWeights = new Map();
      for (const [boneId, weight] of weights) if (boneId !== options.boneId) result.set(boneId, rest > 1e-8 ? weight * (1 - after) / rest : 0);
      if (after > 1e-6) result.set(options.boneId, after);
      next[vertex] = result;
    }
    return next;
  });
}
