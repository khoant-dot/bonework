import { expect, test } from 'vitest';
import { addImageSlot, changeSlotSetup } from '../../src/core/edit-attachments';
import { addLinkedMesh, resolveRenderableAttachment } from '../../src/core/linked-mesh';
import { convertRegionToMesh } from '../../src/core/edit-mesh';
import { setDeformKey } from '../../src/core/deform';
import { poseAt } from '../../src/core/animation';
import { createAnimation, createDoc } from '../../src/core/model';
import { buildDrawList } from '../../src/render/draw-list';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

test('linked mesh shares source geometry and inherited deformation through export/import', () => {
  const base = createDoc();
  const image = addImageSlot(base, base.bones[0].id, 'flag', 20, 20);
  const meshDoc = convertRegionToMesh(image, image.skins[0].id, image.slots[0].id, 'flag');
  const linked = addLinkedMesh(meshDoc, meshDoc.skins[0].id, meshDoc.skins[0].id,
    meshDoc.slots[0].id, 'flag', 'blue', 'blue-flag', true);
  const shown = changeSlotSetup(linked, linked.slots[0].id, { attachmentName: 'blue' });
  const anim = createAnimation('wave');
  shown.animations.push(anim);
  const warped = setDeformKey(shown, anim.id, shown.skins[0].id, shown.slots[0].id, 'flag', 0,
    [5, 0, 0, 0, 0, 0, 0, 0]);
  const resolved = resolveRenderableAttachment(warped, warped.skins[0], warped.slots[0].id, 'blue');
  expect(resolved).toMatchObject({ image: 'blue-flag', deformKey: 'flag' });
  const draw = buildDrawList(warped, poseAt(warped, warped.animations[0], 0), warped.skins[0], () => true)[0];
  expect(draw.texture).toBe('blue-flag');
  expect(draw.vertices[0]).toBeCloseTo(-5);
  const exported = JSON.parse(writeSpineJson(warped));
  expect(exported.skins[0].attachments.flag.blue).toMatchObject({ type: 'linkedmesh', parent: 'flag', path: 'blue-flag' });
  const reopened = readSpineJson(JSON.stringify(exported)).doc;
  expect(buildDrawList(reopened, poseAt(reopened, reopened.animations[0], 0), reopened.skins[0], () => true)[0].vertices[0])
    .toBeCloseTo(-5);
});
