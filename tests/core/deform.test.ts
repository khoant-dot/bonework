import { expect, test } from 'vitest';
import { createAnimation, createDoc } from '../../src/core/model';
import { addImageSlot } from '../../src/core/edit-attachments';
import { convertRegionToMesh, insertMeshVertex, deleteMeshVertex } from '../../src/core/edit-mesh';
import { deformAt, removeDeformKey, setDeformKey, setUnweightedDeformVertexKey } from '../../src/core/deform';
import { poseAt } from '../../src/core/animation';
import { buildDrawList } from '../../src/render/draw-list';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

test('unweighted deform keys interpolate in preview and survive Spine export', () => {
  const base = createDoc();
  const image = addImageSlot(base, base.bones[0].id, 'quad', 20, 20);
  const doc = convertRegionToMesh(image, image.skins[0].id, image.slots[0].id, 'quad');
  const anim = createAnimation('warp');
  doc.animations.push(anim);
  const mesh = doc.skins[0].entries[0].attachment;
  if (mesh.type !== 'mesh' || mesh.vertices.weighted) throw new Error('Expected a mesh');
  const atZero = setDeformKey(doc, anim.id, doc.skins[0].id, doc.slots[0].id, 'quad', 0);
  const changed = setUnweightedDeformVertexKey(atZero, anim.id, doc.skins[0].id, doc.slots[0].id,
    'quad', 1, 0, mesh.vertices.xy[0] + 10, mesh.vertices.xy[1]);
  expect(() => insertMeshVertex(changed, doc.skins[0].id, doc.slots[0].id, 'quad', 0)).toThrow('deform keys');
  expect(() => deleteMeshVertex(changed, doc.skins[0].id, doc.slots[0].id, 'quad', 0)).toThrow('deform keys');
  expect(deformAt(changed.animations[0], 'default', 'quad', 'quad', mesh, 0.5)[0]).toBeCloseTo(5);
  const start = buildDrawList(changed, poseAt(changed, changed.animations[0], 0), changed.skins[0], () => true)[0].vertices;
  const middle = buildDrawList(changed, poseAt(changed, changed.animations[0], 0.5), changed.skins[0], () => true)[0].vertices;
  expect(middle[0] - start[0]).toBeCloseTo(5);
  const output = JSON.parse(writeSpineJson(changed));
  expect(output.animations.warp.deform.default.quad.quad[1].vertices[0]).toBe(10);
  const imported = readSpineJson(JSON.stringify(output)).doc;
  const importedMesh = imported.skins[0].entries[0].attachment;
  if (importedMesh.type !== 'mesh') throw new Error('Expected an imported mesh');
  expect(deformAt(imported.animations[0], 'default', 'quad', 'quad', importedMesh, 0.5)[0]).toBeCloseTo(5);
  const cleared = removeDeformKey(changed, anim.id, doc.skins[0].id, doc.slots[0].id, 'quad', 1);
  expect(deformAt(cleared.animations[0], 'default', 'quad', 'quad', mesh, 1)[0]).toBe(0);
});

test('sparse deform offsets and weighted mesh influence offsets sample correctly', () => {
  const doc = createDoc();
  const anim = createAnimation('wave');
  anim.preserved.deform = { default: { slot: { mesh: [{ time: 0, offset: 2, vertices: [3, -4] }] } } };
  const mesh = { type: 'mesh' as const, name: 'mesh', color: { r: 1, g: 1, b: 1, a: 1 }, uvs: [0, 0], triangles: [],
    vertices: { weighted: true as const, influences: [{ boneIds: [doc.bones[0].id, doc.bones[0].id],
      xs: [0, 0], ys: [0, 0], weights: [0.5, 0.5] }] }, hull: 1 };
  expect(deformAt(anim, 'default', 'slot', 'mesh', mesh, 0)).toEqual([0, 0, 3, -4]);
});
