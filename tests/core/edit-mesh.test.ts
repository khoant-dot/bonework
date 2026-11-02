import { expect, test } from 'vitest';
import { addImageSlot, changeRegion } from '../../src/core/edit-attachments';
import { convertRegionToMesh, deleteMeshVertex, insertMeshVertex, moveMeshVertex } from '../../src/core/edit-mesh';
import { createDoc } from '../../src/core/model';
import { poseAt } from '../../src/core/animation';
import { attachmentWorldVertices } from '../../src/core/vertices';
import { writeSpineJson } from '../../src/io/spine-json/write';

test('region-to-mesh preserves its rendered quad and exports editable vertices', () => {
  const base = createDoc();
  const withImage = addImageSlot(base, base.bones[0].id, 'head', 20, 10);
  const slotId = withImage.slots[0].id, skinId = withImage.skins[0].id;
  const regionDoc = changeRegion(withImage, skinId, slotId, 'head', { x: 10, y: -5, rotation: 30, scaleX: 2 });
  const before = attachmentWorldVertices(regionDoc, poseAt(regionDoc, null, 0), 0, regionDoc.skins[0].entries[0].attachment);
  const meshDoc = convertRegionToMesh(regionDoc, skinId, slotId, 'head');
  const attachment = meshDoc.skins[0].entries[0].attachment;
  expect(attachment.type).toBe('mesh');
  const after = attachmentWorldVertices(meshDoc, poseAt(meshDoc, null, 0), 0, attachment);
  expect([...after!]).toEqual([...before!]);
  const exported = JSON.parse(writeSpineJson(meshDoc));
  expect(exported.skins[0].attachments.head.head).toMatchObject({ type: 'mesh', hull: 4 });
  expect(exported.skins[0].attachments.head.head.vertices).toHaveLength(8);
});

test('simple mesh vertices can move, insert and delete without changing source doc', () => {
  const base = createDoc();
  const first = addImageSlot(base, base.bones[0].id, 'box', 20, 20);
  const skinId = first.skins[0].id, slotId = first.slots[0].id;
  const mesh = convertRegionToMesh(first, skinId, slotId, 'box');
  const moved = moveMeshVertex(mesh, skinId, slotId, 'box', 0, -15, -15);
  const inserted = insertMeshVertex(moved, skinId, slotId, 'box', 0);
  const result = deleteMeshVertex(inserted, skinId, slotId, 'box', 1);
  const att = result.skins[0].entries[0].attachment;
  expect(att.type).toBe('mesh');
  if (att.type !== 'mesh') return;
  expect(att.hull).toBe(4);
  expect(att.vertices.weighted).toBe(false);
  if (att.vertices.weighted) return;
  expect(att.vertices.xy.slice(0, 2)).toEqual([-15, -15]);
  expect(att.triangles).toHaveLength(6);
  expect(mesh.skins[0].entries[0].attachment.type).toBe('mesh');
  expect(() => moveMeshVertex(mesh, skinId, slotId, 'box', 0, Number.NaN, 0)).toThrow('finite');
});
