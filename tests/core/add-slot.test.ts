import { describe, expect, it } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { addImageSlot } from '../../src/core/edit-attachments';
import { setDrawOrderKey } from '../../src/core/edit-animation';
import { createAnimation, createDoc, type SkeletonDoc } from '../../src/core/model';
import { addPathSlot } from '../../src/core/path-constraint';
import { addPolygonSlot } from '../../src/core/polygon-attachment';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { validateForExport } from '../../src/io/validate';

/** Two images whose order is turned round at 0.5 s and put back at 1 s. */
function keyedDoc(): SkeletonDoc {
  let doc = createDoc();
  const root = doc.bones[0].id;
  doc = addImageSlot(addImageSlot(doc, root, 'back', 8, 8), root, 'front', 8, 8);
  doc.animations.push(createAnimation('move'));
  const setup = doc.slots.map(slot => slot.id), move = doc.animations[0].id;
  return setDrawOrderKey(setDrawOrderKey(doc, move, 0.5, [...setup].reverse()), move, 1, setup);
}

describe('a slot added to a document with draw order keys', () => {
  const root = (doc: SkeletonDoc) => doc.bones[0].id;
  it.each([
    ['image', (doc: SkeletonDoc) => addImageSlot(doc, root(doc), 'added', 8, 8)],
    ['path', (doc: SkeletonDoc) => addPathSlot(doc, root(doc))],
    ['clipping', (doc: SkeletonDoc) => addPolygonSlot(doc, root(doc), 'clipping')],
    ['bounding box', (doc: SkeletonDoc) => addPolygonSlot(doc, root(doc), 'boundingbox')],
  ])('an added %s slot is drawn on top at every key, and the document still exports', (_, add) => {
    const before = keyedDoc(), doc = add(before), added = doc.slots[2].name;
    const orderAt = (time: number) => poseAt(doc, doc.animations[0], time).drawOrder.map(index => doc.slots[index].name);
    expect(orderAt(0)).toEqual(['back', 'front', added]);
    expect(orderAt(0.6)).toEqual(['front', 'back', added]);
    expect(orderAt(1)).toEqual(['back', 'front', added]);
    expect(doc.animations[0].drawOrder![1].order).toBeNull();
    expect(validateForExport(doc, { has: () => true }).errors).toEqual([]);
    expect(JSON.parse(writeSpineJson(doc)).animations.move.drawOrder).toHaveLength(2);
    expect(before.animations[0].drawOrder![0].order).toHaveLength(2);
  });
});
