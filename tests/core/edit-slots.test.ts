import { expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { parseColor } from '../../src/core/color';
import { addAnimation, moveDrawOrderKey, moveSlotColorKey, removeDrawOrderKey, removeSlotColorKey,
  setDrawOrderKey, setSlotColorKey, setSlotColorKeyCurve } from '../../src/core/edit-animation';
import { addImageSlot, addSkin, changeSlotSetup, moveSlotInSetupOrder, overrideSkinRegion } from '../../src/core/edit-attachments';
import { createDoc } from '../../src/core/model';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

test('setup slot order and tint survive Spine JSON round trip', () => {
  let doc = createDoc();
  doc = addImageSlot(doc, doc.bones[0].id, 'back', 10, 10);
  doc = addImageSlot(doc, doc.bones[0].id, 'front', 10, 10);
  const back = doc.slots[0].id;
  doc = changeSlotSetup(doc, back, { color: parseColor('ff000080') });
  doc = moveSlotInSetupOrder(doc, back, 1);
  expect(doc.slots.map(s => s.name)).toEqual(['front', 'back']);
  const exported = JSON.parse(writeSpineJson(doc));
  expect(exported.slots.map((s: { name: string }) => s.name)).toEqual(['front', 'back']);
  expect(exported.slots[1].color).toBe('ff000080');
  const imported = readSpineJson(JSON.stringify(exported));
  expect(imported.doc.slots.map(s => s.name)).toEqual(['front', 'back']);
  expect(imported.doc.slots[1].color).toEqual(parseColor('ff000080'));
});

test('slot color fades and draw order keys retime and export', () => {
  let doc = createDoc();
  doc = addImageSlot(doc, doc.bones[0].id, 'back', 10, 10);
  doc = addImageSlot(doc, doc.bones[0].id, 'front', 10, 10);
  const { doc: animated, animation } = addAnimation(doc);
  doc = animated;
  const [back, front] = doc.slots.map(s => s.id);
  doc = setSlotColorKey(doc, animation.id, back, 0, parseColor('ffffffff'));
  doc = setSlotColorKey(doc, animation.id, back, 1, parseColor('ffffff00'));
  doc = setSlotColorKeyCurve(doc, animation.id, back, 0, { type: 'stepped' });
  doc = setDrawOrderKey(doc, animation.id, 0, [back, front]);
  doc = setDrawOrderKey(doc, animation.id, 1, [front, back]);
  expect(poseAt(doc, doc.animations[0], 0.5).slots[0].color.a).toBe(1);
  expect(poseAt(doc, doc.animations[0], 1).drawOrder).toEqual([1, 0]);
  doc = moveSlotColorKey(doc, animation.id, back, 1, 2);
  doc = moveDrawOrderKey(doc, animation.id, 1, 2);
  const exported = JSON.parse(writeSpineJson(doc));
  expect(exported.animations.animation.slots.back.color[1]).toMatchObject({ time: 2, color: 'ffffff00' });
  expect(exported.animations.animation.slots.back.color[0].curve).toBe('stepped');
  expect(exported.animations.animation.drawOrder[1].time).toBe(2);
  const imported = readSpineJson(JSON.stringify(exported));
  expect(poseAt(imported.doc, imported.doc.animations[0], 2).drawOrder).toEqual([1, 0]);
  doc = removeSlotColorKey(doc, animation.id, back, 2);
  doc = removeDrawOrderKey(doc, animation.id, 2);
  expect(doc.animations[0].slots[back].color).toHaveLength(1);
  expect(doc.animations[0].drawOrder).toHaveLength(1);
  expect(() => setDrawOrderKey(doc, animation.id, 3, [back, back])).toThrow('exactly once');
});

test('skin variant overrides the same slot key with a different image', () => {
  let doc = createDoc();
  doc = addImageSlot(doc, doc.bones[0].id, 'face', 10, 10);
  const variant = addSkin(doc);
  doc = overrideSkinRegion(variant.doc, variant.doc.skins[1].id, variant.doc.slots[0].id, 'face', 'smile', 12, 8);
  expect(doc.skins.map(s => s.name)).toEqual(['default', 'skin']);
  expect(doc.skins[0].entries[0].attachment).toMatchObject({ name: 'face' });
  expect(doc.skins[1].entries[0].attachment).toMatchObject({ name: 'smile' });
  const exported = JSON.parse(writeSpineJson(doc));
  expect(exported.skins[1].attachments.face.face).toMatchObject({ name: 'smile', width: 12, height: 8 });
  const imported = readSpineJson(JSON.stringify(exported));
  expect(imported.doc.skins[1].entries[0].attachment).toMatchObject({ name: 'smile' });
});
