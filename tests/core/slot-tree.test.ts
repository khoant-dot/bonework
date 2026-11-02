import { expect, test } from 'vitest';
import { attachmentKind, slotNodes } from '../../src/core/slot-tree';
import { addImageSlot, addRegionToSlot, overrideSkinRegion } from '../../src/core/edit-attachments';
import { convertRegionToMesh } from '../../src/core/edit-mesh';
import { addLinkedMesh } from '../../src/core/linked-mesh';
import { addPolygonSlot } from '../../src/core/polygon-attachment';
import { addPathSlot } from '../../src/core/path-constraint';
import { createBone, createDoc, createSkin, type Attachment } from '../../src/core/model';

const preserved = (spineType: string): Attachment => ({ type: 'preserved', spineType, raw: {} });

test('every attachment type maps to its own kind and unknown ones fall back to other', () => {
  expect(attachmentKind({ type: 'region' } as Attachment)).toBe('region');
  expect(attachmentKind({ type: 'mesh' } as Attachment)).toBe('mesh');
  for (const kind of ['linkedmesh', 'clipping', 'boundingbox', 'path', 'point'] as const) expect(attachmentKind(preserved(kind))).toBe(kind);
  expect(attachmentKind(preserved('sequence'))).toBe('other');
});

test('slots on a bone come back in setup draw order with their attachments and the visible one marked', () => {
  let doc = createDoc();
  const root = doc.bones[0], arm = createBone('arm', root.id);
  doc.bones.push(arm);
  doc = addImageSlot(doc, root.id, 'body', 10, 10);
  doc = addImageSlot(doc, arm.id, 'hand', 8, 8);
  doc = addRegionToSlot(doc, doc.skins[0].id, doc.slots[0].id, 'body2', 10, 10);
  doc = convertRegionToMesh(doc, doc.skins[0].id, doc.slots[0].id, 'body2');
  doc = addLinkedMesh(doc, doc.skins[0].id, doc.skins[0].id, doc.slots[0].id, 'body2', 'alias', 'gold');
  doc = addPolygonSlot(doc, root.id, 'clipping');
  doc = addPathSlot(doc, root.id);
  const rootSlots = slotNodes(doc, doc.skins[0], root.id);
  expect(rootSlots.map(n => n.slot.name)).toEqual(['body', 'clipping', 'path']);
  expect(rootSlots[0].attachments.map(a => [a.key, a.kind, a.visible])).toEqual([
    ['body', 'region', true], ['body2', 'mesh', false], ['alias', 'linkedmesh', false]]);
  expect(rootSlots[1].attachments.map(a => a.kind)).toEqual(['clipping']);
  expect(rootSlots[2].attachments.map(a => a.kind)).toEqual(['path']);
  expect(slotNodes(doc, doc.skins[0], arm.id).map(n => n.slot.name)).toEqual(['hand']);
  expect(slotNodes(doc, doc.skins[0], 'missing')).toEqual([]);
});

test('the viewed skin overrides default attachments for the same key and adds its own', () => {
  let doc = createDoc();
  doc = addImageSlot(doc, doc.bones[0].id, 'body', 10, 10);
  const outfit = createSkin('outfit'); doc = { ...doc, skins: [...doc.skins, outfit] };
  doc = overrideSkinRegion(doc, outfit.id, doc.slots[0].id, 'body', 'body-gold', 10, 10);
  doc = addRegionToSlot(doc, outfit.id, doc.slots[0].id, 'cape', 12, 12);
  const viewed = slotNodes(doc, doc.skins[1], doc.bones[0].id)[0].attachments;
  expect(viewed.map(a => [a.key, a.ownedBySkin, a.skinId === outfit.id])).toEqual([['body', true, true], ['cape', true, true]]);
  expect(viewed[0].visible).toBe(true);
  const plain = slotNodes(doc, doc.skins[0], doc.bones[0].id)[0].attachments;
  expect(plain.map(a => [a.key, a.ownedBySkin])).toEqual([['body', false]]);
  expect(slotNodes(doc, null, doc.bones[0].id)[0].attachments.map(a => a.key)).toEqual(['body']);
});
