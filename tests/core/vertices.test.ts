import { expect, test } from 'vitest';
import { createSetupPose, updateWorldTransforms } from '../../src/core/pose';
import { attachmentWorldVertices, meshWorldVertices, REGION_TRIANGLES, REGION_UVS, regionWorldVertices } from '../../src/core/vertices';
import { createRegion, WHITE, type MeshAttachment } from '../../src/core/model';
import { buildDoc } from '../helpers/build';

const ID = { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 };
const close = (got: ArrayLike<number>, want: number[]) => want.forEach((v, i) => expect(got[i]).toBeCloseTo(v, 6));

test('constants', () => { expect(REGION_UVS).toEqual([0, 1, 1, 1, 1, 0, 0, 0]); expect(REGION_TRIANGLES).toEqual([0, 1, 2, 2, 3, 0]); });
test('region offset', () => close(regionWorldVertices(createRegion('r', { x: 10, width: 100, height: 50 }), ID), [-40, -25, 60, -25, 60, 25, -40, 25]));
test('region rotation', () => close(regionWorldVertices(createRegion('r', { rotation: 90, width: 100, height: 50 }), ID), [25, -50, 25, 50, -25, 50, -25, -50]));
test('region scale', () => close(regionWorldVertices(createRegion('r', { width: 10, height: 10, scaleX: 2, scaleY: 0.5 }), ID), [-10, -2.5, 10, -2.5, 10, 2.5, -10, 2.5]));
test('region on rotated bone', () => close(regionWorldVertices(createRegion('r', { x: 10, width: 2, height: 2 }), { a: 0, b: -1, c: 1, d: 0, worldX: 0, worldY: 0 }), [1, 9, 1, 11, -1, 11, -1, 9]));
test('mesh unweighted and weighted', () => {
  const doc = buildDoc({ bones: [['root', null], ['b1', 'root', { x: 100 }], ['s', 'root', { x: 5, y: 5 }]] });
  const pose = createSetupPose(doc); updateWorldTransforms(doc, pose);
  const base = { type: 'mesh' as const, name: 'm', color: WHITE, uvs: [], triangles: [], hull: 0 };
  const plain: MeshAttachment = { ...base, vertices: { weighted: false, xy: [0, 0, 10, 0] } };
  close(meshWorldVertices(doc, pose, plain, pose.world[2]), [5, 5, 15, 5]);
  const [r, b1] = doc.bones;
  const weighted: MeshAttachment = { ...base, vertices: { weighted: true, influences: [{ boneIds: [r.id, b1.id], xs: [0, 0], ys: [10, 10], weights: [0.5, 0.5] }] } };
  close(meshWorldVertices(doc, pose, weighted, pose.world[2]), [50, 10]);
});

// Beyond the brief: scale is applied before rotation, attachmentWorldVertices, and a weighted influence naming a bone that is not in the doc.
test('region scales before it rotates', () => close(regionWorldVertices(createRegion('r', { width: 10, height: 10, scaleX: 2, rotation: 90 }), ID), [5, -10, 5, 10, -5, 10, -5, -10]));
test('attachmentWorldVertices uses the slot bone for regions and meshes, and returns null for preserved', () => {
  const doc = buildDoc({ bones: [['root', null], ['arm', 'root', { x: 10, y: 20 }]], slots: [['a', 'root'], ['b', 'arm']] });
  const pose = createSetupPose(doc); updateWorldTransforms(doc, pose);
  const region = createRegion('r', { width: 2, height: 2 });
  close(attachmentWorldVertices(doc, pose, 0, region)!, [-1, -1, 1, -1, 1, 1, -1, 1]);
  close(attachmentWorldVertices(doc, pose, 1, region)!, [9, 19, 11, 19, 11, 21, 9, 21]);
  const mesh: MeshAttachment = { type: 'mesh', name: 'm', color: WHITE, uvs: [], triangles: [], hull: 0, vertices: { weighted: false, xy: [1, 2] } };
  close(attachmentWorldVertices(doc, pose, 1, mesh)!, [11, 22]);
  expect(attachmentWorldVertices(doc, pose, 1, { type: 'preserved', spineType: 'boundingbox', raw: {} })).toBeNull();
});
test('attachmentWorldVertices returns null when the slot or its bone is missing', () => {
  const doc = buildDoc({ bones: [['root', null]], slots: [['a', 'root']] });
  doc.slots[0].boneId = 'nope';   // dangle the reference before any core function sees the doc
  const pose = createSetupPose(doc); updateWorldTransforms(doc, pose);
  const region = createRegion('r');
  expect(attachmentWorldVertices(doc, pose, 0, region)).toBeNull();
  expect(attachmentWorldVertices(doc, pose, 5, region)).toBeNull();
});
test('weighted influence on an unknown bone contributes nothing', () => {
  const doc = buildDoc({ bones: [['root', null, { x: 3 }]] });
  const pose = createSetupPose(doc); updateWorldTransforms(doc, pose);
  const mesh: MeshAttachment = {
    type: 'mesh', name: 'm', color: WHITE, uvs: [], triangles: [], hull: 0,
    vertices: { weighted: true, influences: [{ boneIds: [doc.bones[0].id, 'nope'], xs: [1, 1], ys: [0, 0], weights: [0.5, 0.5] }] },
  };
  close(meshWorldVertices(doc, pose, mesh, pose.world[0]), [2, 0]);
});
