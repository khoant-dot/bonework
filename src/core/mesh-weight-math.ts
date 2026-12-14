import type { Id } from './ids';
import type { MeshAttachment, SkeletonDoc, Skin, WeightedVertex } from './model';
import { poseAt } from './animation';
import { inverseTransformPoint, type BoneWorld, type Pose } from './pose';
import { meshWorldVertices } from './vertices';

/** Bone id → normalized weight for one vertex. */
export type VertexWeights = Map<Id, number>;

/** The setup pose and the slot bone's world transform, which mesh edits are measured against. */
export function setupOf(doc: SkeletonDoc, slotId: Id, skin: Skin | null = null): { pose: Pose; slotBone: BoneWorld } {
  const slot = doc.slots.find(item => item.id === slotId);
  if (!slot) throw new Error('Slot no longer exists.');
  const pose = poseAt(doc, null, 0, skin);
  const slotBone = pose.world[doc.bones.findIndex(bone => bone.id === slot.boneId)];
  if (!slotBone) throw new Error('The slot bone no longer exists.');
  return { pose, slotBone };
}

export function vertexCount(mesh: MeshAttachment): number {
  return mesh.vertices.weighted ? mesh.vertices.influences.length : mesh.vertices.xy.length / 2;
}

export function weightsOf(item: WeightedVertex): VertexWeights {
  const total = item.weights.reduce((sum, weight) => sum + weight, 0);
  const result: VertexWeights = new Map();
  item.boneIds.forEach((boneId, i) => {
    const weight = total > 0 ? item.weights[i] / total : 1 / item.boneIds.length;
    result.set(boneId, (result.get(boneId) ?? 0) + weight);
  });
  return result;
}

/**
 * Build a vertex's influences so that every bone places it at the same setup-world point. That point is then
 * where the vertex is drawn in the setup pose whatever the weights are, so changing weights never moves it.
 */
export function influenceAt(doc: SkeletonDoc, pose: Pose, wx: number, wy: number, weights: VertexWeights): WeightedVertex {
  const kept = [...weights].filter(([, weight]) => weight > 1e-6);
  if (!kept.length) throw new Error('A vertex needs at least one influence.');
  const total = kept.reduce((sum, [, weight]) => sum + weight, 0);
  const item: WeightedVertex = { boneIds: [], xs: [], ys: [], weights: [] };
  for (const [boneId, weight] of kept) {
    const bone = pose.world[doc.bones.findIndex(value => value.id === boneId)];
    if (!bone) throw new Error('A weighted bone no longer exists.');
    const [x, y] = inverseTransformPoint(bone, wx, wy);
    item.boneIds.push(boneId); item.xs.push(x); item.ys.push(y); item.weights.push(weight / total);
  }
  return item;
}

/** Setup-world and slot-bone-local positions of every vertex. */
export function setupPositions(doc: SkeletonDoc, pose: Pose, slotBone: BoneWorld, mesh: MeshAttachment): { world: Float64Array; local: number[] } {
  const world = meshWorldVertices(doc, pose, mesh, slotBone);
  if (!mesh.vertices.weighted) return { world, local: mesh.vertices.xy.slice() };
  const local: number[] = [];
  for (let i = 0; i + 1 < world.length; i += 2) local.push(...inverseTransformPoint(slotBone, world[i], world[i + 1]));
  return { world, local };
}

/** Weighted blend of several vertices' weights. */
export function blendWeights(parts: readonly { weights: VertexWeights; amount: number }[]): VertexWeights {
  const result: VertexWeights = new Map();
  for (const { weights, amount } of parts) {
    for (const [boneId, weight] of weights) result.set(boneId, (result.get(boneId) ?? 0) + weight * amount);
  }
  return result;
}
