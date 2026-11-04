import { expect, test } from 'vitest';
import { addImageSlot, changeRegion } from '../../src/core/edit-attachments';
import { addMeshVertex, convertRegionToMesh, deleteMeshVertex, insertMeshVertex, moveMeshVertex } from '../../src/core/edit-mesh';
import { autoWeightMesh, meshBoneUsage, paintMeshWeights, pruneMeshWeights, removeMeshBone, smoothMeshWeights,
  unbindMesh } from '../../src/core/mesh-weights';
import { weightsOf } from '../../src/core/mesh-weight-math';
import { createAnimation, createBone, createDoc, type MeshAttachment, type SkeletonDoc } from '../../src/core/model';
import { poseAt } from '../../src/core/animation';
import { setDeformKey } from '../../src/core/deform';
import { attachmentWorldVertices } from '../../src/core/vertices';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

/** A 100×20 strip from x = 0 to 100 on an arm of two 50-long bones, with one interior vertex at (75, 2). */
function rig() {
  const base = createDoc();
  const upper = createBone('upper', base.bones[0].id, { length: 50 });
  const lower = createBone('lower', upper.id, { x: 50, length: 50 });
  base.bones.push(upper, lower);
  const image = addImageSlot(base, upper.id, 'strip', 100, 20);
  const ids = [image.skins[0].id, image.slots[0].id, 'strip'] as const;
  const mesh = addMeshVertex(convertRegionToMesh(changeRegion(image, ids[0], ids[1], 'strip', { x: 50 }), ...ids), ...ids, 75, 2);
  return { doc: mesh, ids, upper, lower, root: base.bones[0] };
}
const meshOf = (doc: SkeletonDoc) => doc.skins[0].entries[0].attachment as MeshAttachment;
const world = (doc: SkeletonDoc, anim = null as SkeletonDoc['animations'][number] | null) =>
  [...attachmentWorldVertices(doc, poseAt(doc, anim, 0), 0, meshOf(doc))!];
const expectClose = (a: number[], b: number[]) => { expect(a).toHaveLength(b.length); a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6)); };
const weightOf = (doc: SkeletonDoc, vertex: number, boneId: string) => {
  const mesh = meshOf(doc);
  if (!mesh.vertices.weighted) throw new Error('Expected a weighted mesh');
  return weightsOf(mesh.vertices.influences[vertex]).get(boneId) ?? 0;
};

test('an interior vertex splits the triangle under it and interpolates its UV', () => {
  const { doc, ids } = rig();
  const mesh = meshOf(doc);
  expect(mesh.hull).toBe(4);
  expect(mesh.triangles).toHaveLength(12);
  expect(mesh.vertices.weighted ? null : mesh.vertices.xy.slice(8)).toEqual([75, 2]);
  // The strip spans x 0..100 and y -10..10, so (75, 2) sits at u 0.75 and (y flipped) v 0.4.
  expect(mesh.uvs[8]).toBeCloseTo(0.75); expect(mesh.uvs[9]).toBeCloseTo(0.4);
  expect(new Set(mesh.triangles.filter(i => i === 4)).size).toBe(1);
  expect(mesh.triangles.filter(i => i === 4)).toHaveLength(3);
  expect(() => addMeshVertex(doc, ...ids, 150, 0)).toThrow(/inside the mesh/);
  expect(() => addMeshVertex(doc, ...ids, 100, 0)).toThrow(/edge/);
  // Deleting it fills the hole again: back to two triangles over the four hull vertices.
  const removed = meshOf(deleteMeshVertex(doc, ...ids, 4));
  expect(removed.triangles).toHaveLength(6);
  expect(removed.uvs).toHaveLength(8);
  expect(Math.max(...removed.triangles)).toBe(3);
});

test('Auto weights bind to several bones by distance without moving the setup shape', () => {
  const { doc, ids, upper, lower } = rig();
  const before = world(doc);
  const bound = autoWeightMesh(doc, ...ids, [upper.id, lower.id]);
  expectClose(world(bound), before);
  // Hull vertices 0 and 3 sit at x = 0 (next to upper), 1 and 2 at x = 100 (on lower's tip); vertex 4 at x = 75.
  const xs = (meshOf(doc).vertices as { xy: number[] }).xy.filter((_, i) => i % 2 === 0);
  xs.forEach((x, vertex) => {
    const near = x < 50 ? upper.id : lower.id;
    expect(weightOf(bound, vertex, near)).toBeGreaterThan(0.95);
  });
  // Upper gets 1/25.1³ against lower's 1/2³, under 1%, so Auto prunes it away.
  expect(weightOf(bound, 4, lower.id)).toBe(1);
  const usage = meshBoneUsage(meshOf(bound));
  expect(usage.map(item => item.boneId).sort()).toEqual([upper.id, lower.id].sort());
  // Rotating lower moves its vertices and leaves upper's end alone.
  const anim = createAnimation('bend');
  anim.bones[lower.id] = { rotate: [{ time: 0, angle: 90, curve: { type: 'linear' } }] };
  const posed = { ...bound, animations: [anim] };
  const bent = world(posed, anim);
  expect(bent[0]).toBeCloseTo(before[0], 0);
  expect(Math.abs(bent[2] - before[2])).toBeGreaterThan(20);
  // Weighted meshes export and import as Spine weighted vertices.
  const reopened = meshOf(readSpineJson(writeSpineJson(bound)).doc);
  expect(reopened.vertices.weighted).toBe(true);
  expect(() => autoWeightMesh(doc, ...ids, [])).toThrow(/at least one/);
  expect(() => autoWeightMesh(doc, ...ids, [upper.id, upper.id])).toThrow(/once/);
});

test('the weight brush adds, erases and replaces one bone, sharing the rest in proportion', () => {
  const { doc, ids, upper, lower, root } = rig();
  const bound = autoWeightMesh(doc, ...ids, [upper.id, lower.id]);
  const before = world(bound), w4 = weightOf(bound, 4, upper.id);
  const added = paintMeshWeights(bound, ...ids, { boneId: upper.id, strength: 0.5, mode: 'add' }, [{ vertex: 4, amount: 0.3 }]);
  expect(weightOf(added, 4, upper.id)).toBeCloseTo(w4 + 0.3);
  expect(weightOf(added, 4, lower.id)).toBeCloseTo(1 - w4 - 0.3);
  expectClose(world(added), before);
  const erased = paintMeshWeights(added, ...ids, { boneId: upper.id, strength: 1, mode: 'erase' }, [{ vertex: 4, amount: 1 }]);
  expect(weightOf(erased, 4, upper.id)).toBe(0);
  expect(weightOf(erased, 4, lower.id)).toBeCloseTo(1);
  // A vertex weighted only to one bone cannot lose weight to nothing.
  const sole = paintMeshWeights(erased, ...ids, { boneId: lower.id, strength: 1, mode: 'erase' }, [{ vertex: 4, amount: 0.5 }]);
  expect(weightOf(sole, 4, lower.id)).toBeCloseTo(1);
  // Replace moves towards the strength by the falloff: halfway (amount 0.2 of strength 0.4) from 0 towards 0.4.
  const replaced = paintMeshWeights(erased, ...ids, { boneId: root.id, strength: 0.4, mode: 'replace' }, [{ vertex: 4, amount: 0.2 }]);
  expect(weightOf(replaced, 4, root.id)).toBeCloseTo(0.2);
  expect(weightOf(replaced, 4, lower.id)).toBeCloseTo(0.8);
  expectClose(world(replaced), before);
  expect(() => paintMeshWeights(doc, ...ids, { boneId: upper.id, strength: 1, mode: 'add' }, [{ vertex: 0, amount: 1 }]))
    .toThrow(/Bind/);
  expect(() => paintMeshWeights(bound, ...ids, { boneId: upper.id, strength: 1, mode: 'add' },
    [{ vertex: 0, amount: 0.1 }, { vertex: 0, amount: 0.1 }])).toThrow(/Invalid/);
});

test('smooth, prune, remove bone and unbind keep the setup shape', () => {
  const { doc, ids, upper, lower } = rig();
  const bound = autoWeightMesh(doc, ...ids, [upper.id, lower.id]);
  const before = world(bound);
  const w4 = weightOf(bound, 4, upper.id);
  // Vertex 4's neighbours include upper-heavy vertices 0 and 3, so smoothing raises its upper weight.
  const smooth = smoothMeshWeights(bound, ...ids, 0.5, [4]);
  expect(weightOf(smooth, 4, upper.id)).toBeGreaterThan(w4 + 0.1);
  expect(weightOf(smooth, 0, upper.id)).toBeCloseTo(weightOf(bound, 0, upper.id));
  expectClose(world(smooth), before);
  const pruned = pruneMeshWeights(smooth, ...ids, 0.5, 4);
  const mesh = meshOf(pruned);
  if (!mesh.vertices.weighted) throw new Error('Expected weighted');
  expect(mesh.vertices.influences.every(item => item.boneIds.length === 1 && item.weights[0] === 1)).toBe(true);
  expectClose(world(pruned), before);
  const oneBone = pruneMeshWeights(smooth, ...ids, 0, 1);
  expect((meshOf(oneBone).vertices as { influences: { boneIds: string[] }[] }).influences.every(item => item.boneIds.length === 1)).toBe(true);
  expect(() => removeMeshBone(pruned, ...ids, lower.id)).toThrow(/only to this bone/);
  const noLower = removeMeshBone(smoothMeshWeights(bound, ...ids, 0.5), ...ids, lower.id);
  expect(meshBoneUsage(meshOf(noLower)).map(item => item.boneId)).toEqual([upper.id]);
  const unbound = unbindMesh(smooth, ...ids);
  expect(meshOf(unbound).vertices.weighted).toBe(false);
  expectClose(world(unbound), before);
  expect(() => smoothMeshWeights(doc, ...ids)).toThrow(/Bind/);
});

test('weighted meshes move, insert and delete vertices, keeping weights and shape', () => {
  const { doc, ids, upper, lower } = rig();
  const bound = autoWeightMesh(doc, ...ids, [upper.id, lower.id]);
  const before = world(bound);
  const w1 = weightOf(bound, 1, lower.id);
  // Move vertex 1 in the slot bone's (upper's) space; its weights stay.
  const moved = moveMeshVertex(bound, ...ids, 1, 110, -12);
  const after = world(moved);
  expect(after[2]).toBeCloseTo(110); expect(after[3]).toBeCloseTo(-12);
  expectClose(after.slice(4), before.slice(4));
  expect(weightOf(moved, 1, lower.id)).toBeCloseTo(w1);
  // Insert on hull edge 0 → 1 of the weighted mesh: hull grows, the midpoint blends both ends' weights.
  const inserted = insertMeshVertex(bound, ...ids, 0);
  const mesh = meshOf(inserted);
  expect(mesh.hull).toBe(5);
  expect(mesh.triangles).toHaveLength(15);
  expect(Math.max(...mesh.triangles)).toBe(5);
  const w = world(inserted);
  expect(w[2]).toBeCloseTo((before[0] + before[2]) / 2); expect(w[3]).toBeCloseTo((before[1] + before[3]) / 2);
  expect(weightOf(inserted, 1, lower.id)).toBeCloseTo((weightOf(bound, 0, lower.id) + weightOf(bound, 1, lower.id)) / 2);
  expectClose([...w.slice(0, 2), ...w.slice(4)], before);
  // Deleting the inserted hull vertex returns a 4-vertex outline with valid triangles.
  const deleted = meshOf(deleteMeshVertex(inserted, ...ids, 1));
  expect(deleted.hull).toBe(4);
  expect(deleted.triangles).toHaveLength(12);
  expect(Math.max(...deleted.triangles)).toBe(4);
  // An outline needs three vertices.
  const tri = deleteMeshVertex(deleteMeshVertex(bound, ...ids, 4), ...ids, 3);
  expect(meshOf(tri).hull).toBe(3);
  expect(() => deleteMeshVertex(tri, ...ids, 0)).toThrow(/three/);
});

test('weight and topology edits refuse while deform keys exist', () => {
  const { doc, ids, upper, lower } = rig();
  const anim = createAnimation('wave');
  const keyed = setDeformKey({ ...doc, animations: [anim] }, anim.id, ids[0], ids[1], 'strip', 0);
  expect(() => autoWeightMesh(keyed, ...ids, [upper.id, lower.id])).toThrow(/deform keys/);
  expect(() => addMeshVertex(keyed, ...ids, 25, 0)).toThrow(/deform keys/);
});
