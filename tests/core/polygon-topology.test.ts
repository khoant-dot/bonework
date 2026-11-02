import { expect, test } from 'vitest';
import { createAnimation, createDoc } from '../../src/core/model';
import { addPolygonSlot, changePolygonTopology } from '../../src/core/polygon-attachment';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { readSpineJson } from '../../src/io/spine-json/read';

test('polygon insertion, deletion, and Spine JSON round trip preserve point count and coordinates', () => {
  const base = createDoc();
  const doc = addPolygonSlot(base, base.bones[0].id, 'clipping');
  const args = [doc.skins[0].id, doc.slots[0].id, 'clipping'] as const;
  const inserted = changePolygonTopology(doc, ...args, 3, 'insert');
  const att = inserted.skins[0].entries[0].attachment;
  if (att.type !== 'preserved') throw new Error('Expected polygon');
  expect(att.raw.vertexCount).toBe(5);
  expect(att.raw.vertices).toEqual([-40, -40, 40, -40, 40, 40, -40, 40, -40, 0]);
  const reloaded = readSpineJson(writeSpineJson(inserted)).doc.skins[0].entries[0].attachment;
  expect(reloaded.type === 'preserved' && reloaded.raw.vertices).toEqual(att.raw.vertices);
  const restored = changePolygonTopology(inserted, ...args, 4, 'delete');
  expect(restored.skins[0].entries[0].attachment).toEqual(doc.skins[0].entries[0].attachment);
  const triangle = changePolygonTopology(restored, ...args, 0, 'delete');
  expect(() => changePolygonTopology(triangle, ...args, 0, 'delete')).toThrow('at least three');
});

test('topology cannot change when any skin contains matching deform or ffd keys', () => {
  const base = createDoc(), doc = addPolygonSlot(base, base.bones[0].id, 'boundingbox');
  const anim = createAnimation('move');
  anim.preserved.ffd = { otherSkin: { boundingbox: { boundingbox: [{ time: 0, vertices: [1, 2] }] } } };
  doc.animations.push(anim);
  expect(() => changePolygonTopology(doc, doc.skins[0].id, doc.slots[0].id, 'boundingbox', 0, 'insert')).toThrow('deform keys');
});
