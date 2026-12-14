import { expect, test } from 'vitest';
import { heroDoc } from '../helpers/hero';
import { addMeshVertex, addVertexInfluence, bindMeshToBone, changeVertexInfluence, convertRegionToMesh,
  deleteMeshVertex, insertMeshVertex } from '../../src/core/edit-mesh';
import { authorMeshVertex, connectMeshVertices, replaceMeshHull } from '../../src/core/mesh-authoring';
import { paintMeshWeights, pruneMeshWeights, smoothMeshWeights } from '../../src/core/mesh-weights';
import { addLinkedMesh } from '../../src/core/linked-mesh';
import { createAnimation, createSkin, LINEAR, type MeshAttachment, type SkeletonDoc } from '../../src/core/model';
import { poseAt } from '../../src/core/animation';
import { attachmentWorldVertices } from '../../src/core/vertices';

const args = (doc: SkeletonDoc) => [doc.skins[0].id, doc.slots[0].id, 'a'] as const;
const fixture = () => { const doc = heroDoc(); return convertRegionToMesh(doc, ...args(doc)); };
const mesh = (doc: SkeletonDoc) => doc.skins[0].entries[0].attachment as MeshAttachment;
const xy = (doc: SkeletonDoc) => {
  const value = mesh(doc).vertices;
  if (value.weighted) throw new Error('Expected unweighted mesh');
  return value.xy;
};
function signedAreas(doc: SkeletonDoc) {
  const p = xy(doc), indices = mesh(doc).triangles;
  return Array.from({ length: indices.length / 3 }, (_, t) => {
    const [a, b, c] = indices.slice(t * 3, t * 3 + 3).map(i => i * 2);
    return ((p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a])) / 2;
  });
}
function offsetWeightedFixture() {
  let doc = fixture();
  doc = bindMeshToBone(doc, ...args(doc), doc.bones[1].id);
  doc = addVertexInfluence(doc, ...args(doc), 1, doc.bones[0].id, 0.5);
  // Valid imported/numerically edited influences need not meet at the same setup-world point.
  doc = changeVertexInfluence(doc, ...args(doc), 1, doc.bones[0].id, { x: 12 });
  const bend = createAnimation('bend');
  bend.bones[doc.bones[1].id] = { rotate: [{ time: 0, angle: 90, curve: LINEAR }] };
  return { ...doc, animations: [bend] };
}
const animatedVertex = (doc: SkeletonDoc, vertex: number) =>
  Array.from(attachmentWorldVertices(doc, poseAt(doc, doc.animations[0], 0), 0, mesh(doc))!).slice(vertex * 2, vertex * 2 + 2);

test.each(['paint', 'selected smooth'] as const)('%s preserves animation of vertices outside the edit', operation => {
  const doc = offsetWeightedFixture(), before = structuredClone(doc);
  const result = operation === 'paint'
    ? paintMeshWeights(doc, ...args(doc), { boneId: doc.bones[0].id, mode: 'add', strength: 0.5 }, [{ vertex: 0, amount: 0.5 }])
    : smoothMeshWeights(doc, ...args(doc), 0.5, [0]);
  const oldPosition = animatedVertex(doc, 1), newPosition = animatedVertex(result, 1);
  expect(newPosition[0]).toBeCloseTo(oldPosition[0], 9);
  expect(newPosition[1]).toBeCloseTo(oldPosition[1], 9);
  expect(doc).toEqual(before);
});

test('no-op prune preserves imported bind offsets and animated shape', () => {
  const doc = offsetWeightedFixture(), result = pruneMeshWeights(doc, ...args(doc), 0, 4);
  expect(animatedVertex(result, 1)).toEqual(animatedVertex(doc, 1));
});

test('splitting and deleting an edge preserves bind offsets of untouched weighted vertices', () => {
  const doc = offsetWeightedFixture();
  const inserted = insertMeshVertex(doc, ...args(doc), 2);
  expect(animatedVertex(inserted, 1)).toEqual(animatedVertex(doc, 1));
  const deleted = deleteMeshVertex(inserted, ...args(inserted), 3);
  expect(animatedVertex(deleted, 1)).toEqual(animatedVertex(doc, 1));
});

test('authoring cannot fold an interior vertex through another triangle', () => {
  let doc = fixture(); doc = addMeshVertex(doc, ...args(doc), -2, 0); doc = addMeshVertex(doc, ...args(doc), 2, 0);
  const before = structuredClone(doc);
  // Either reject the move or maintain a non-overlapping triangulation; accepting inverted faces is invalid.
  let edited: SkeletonDoc | undefined;
  try { edited = authorMeshVertex(doc, ...args(doc), 4, 4, 0); } catch (error) {
    expect(error).toBeInstanceOf(Error);
  }
  if (edited) {
    const areas = signedAreas(edited), sign = Math.sign(areas[0]);
    expect(areas.every(area => area * sign > 1e-8)).toBe(true);
    expect(areas.reduce((sum, area) => sum + Math.abs(area), 0)).toBeCloseTo(100, 8);
  }
  expect(doc).toEqual(before);
});

test.each(['deform', 'ffd'] as const)('source topology is protected when a linked mesh owns %s keys', section => {
  let doc = fixture(); const skin = createSkin('alternate'); doc.skins.push(skin);
  doc = addLinkedMesh(doc, doc.skins[0].id, skin.id, doc.slots[0].id, 'a', 'linked', 'a', false);
  const animation = createAnimation('linked deformation');
  animation.preserved[section] = { alternate: { a: { linked: [{ time: 0, offset: 2, vertices: [3, 4] }] } } };
  doc.animations.push(animation);
  const before = structuredClone(doc);
  expect(() => insertMeshVertex(doc, ...args(doc), 0)).toThrow(/deform|FFD|linked/i);
  expect(() => bindMeshToBone(doc, ...args(doc), doc.bones[1].id)).toThrow(/deform|FFD|linked/i);
  expect(doc).toEqual(before);
});

test('concave hull edge insertion/deletion and interior splitting retain area and finite UVs', () => {
  const start = fixture(), doc = replaceMeshHull(start, ...args(start), [-5, -5, 5, -5, 5, 5, 0, 0, -5, 5]);
  const area = signedAreas(doc).reduce((sum, n) => sum + Math.abs(n), 0);
  const inserted = insertMeshVertex(doc, ...args(doc), 2);
  const restored = deleteMeshVertex(inserted, ...args(inserted), 3);
  const interior = addMeshVertex(restored, ...args(restored), 0, -3);
  expect(signedAreas(interior).every(a => a > 1e-8)).toBe(true);
  expect(signedAreas(interior).reduce((sum, n) => sum + n, 0)).toBeCloseTo(area, 8);
  expect(mesh(interior).uvs.every(v => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true);
  expect(() => addMeshVertex(interior, ...args(interior), 0, 3)).toThrow(/inside/);
});

test('splitting a manual diagonal preserves its two constrained segments', () => {
  const initial = fixture(), connected = connectMeshVertices(initial, ...args(initial), 1, 3);
  const split = addMeshVertex(connected, ...args(connected), 0, 0), m = mesh(split);
  expect(m.edges).toEqual([2, 8, 8, 6]);
  for (let e = 0; e < m.edges!.length; e += 2) {
    const a = m.edges![e] / 2, b = m.edges![e + 1] / 2;
    expect(Array.from({ length: m.triangles.length / 3 }, (_, t) => m.triangles.slice(t * 3, t * 3 + 3))
      .some(tri => tri.includes(a) && tri.includes(b))).toBe(true);
  }
  expect(signedAreas(split).every(area => area > 0)).toBe(true);
});
