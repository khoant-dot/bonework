import { expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { deformAt } from '../../src/core/deform';
import { addImageSlot } from '../../src/core/edit-attachments';
import { addVertexInfluence, bindMeshToBone, convertRegionToMesh } from '../../src/core/edit-mesh';
import { createAnimation, createBone, createDoc } from '../../src/core/model';
import { meshWorldVertices } from '../../src/core/vertices';
import { setWeightedDeformWorldVertexKey } from '../../src/core/weighted-deform';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

test('dragging a weighted vertex moves it in world space without changing weights or neighboring points', () => {
  const base = createDoc(), arm = createBone('arm', base.bones[0].id, { x: 8, rotation: 38, scaleX: 1.6, scaleY: 0.7 });
  base.bones.push(arm);
  const image = addImageSlot(base, base.bones[0].id, 'quad', 20, 20);
  let doc = convertRegionToMesh(image, image.skins[0].id, image.slots[0].id, 'quad');
  const skin = doc.skins[0].id, slot = doc.slots[0].id;
  doc = bindMeshToBone(doc, skin, slot, 'quad', doc.bones[0].id);
  doc = addVertexInfluence(doc, skin, slot, 'quad', 0, arm.id, 0.35);
  const anim = createAnimation('warp'); doc.animations.push(anim);
  const mesh = doc.skins[0].entries[0].attachment; if (mesh.type !== 'mesh' || !mesh.vertices.weighted) throw Error('mesh');
  const pose = poseAt(doc, anim, 1), before = meshWorldVertices(doc, pose, mesh, pose.world[0]);
  const changed = setWeightedDeformWorldVertexKey(doc, anim.id, skin, slot, 'quad', 1, 0, before[0] + 7, before[1] - 4);
  const offsets = deformAt(changed.animations[0], 'default', 'quad', 'quad', mesh, 1);
  const world = meshWorldVertices(changed, pose, mesh, pose.world[0], offsets);
  expect(world[0]).toBeCloseTo(before[0] + 7, 7); expect(world[1]).toBeCloseTo(before[1] - 4, 7);
  for (let i = 2; i < world.length; i++) expect(world[i]).toBeCloseTo(before[i], 7);
  expect(changed.skins[0].entries[0].attachment).toEqual(mesh);
  const imported = readSpineJson(writeSpineJson(changed)).doc;
  const importedMesh = imported.skins[0].entries[0].attachment; if (importedMesh.type !== 'mesh') throw Error('mesh');
  expect(deformAt(imported.animations[0], 'default', 'quad', 'quad', importedMesh, 1)).toEqual(offsets);
});

test('singular influence bones reject the drag without mutating the project', () => {
  const base = createDoc(), image = addImageSlot(base, base.bones[0].id, 'quad', 20, 20);
  let doc = convertRegionToMesh(image, image.skins[0].id, image.slots[0].id, 'quad');
  doc = bindMeshToBone(doc, doc.skins[0].id, doc.slots[0].id, 'quad', doc.bones[0].id);
  const anim = createAnimation('warp'); doc.animations.push(anim); doc.bones[0].scaleX = 0;
  expect(() => setWeightedDeformWorldVertexKey(doc, anim.id, doc.skins[0].id, doc.slots[0].id, 'quad', 0, 0, 4, 5)).toThrow('zero scale');
  expect(anim.preserved.deform).toBeUndefined();
});
