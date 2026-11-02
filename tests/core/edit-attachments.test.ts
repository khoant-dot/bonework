import { expect, test } from 'vitest';
import { addImageSlot, addRegionToSlot, changeRegion, changeSlotSetup } from '../../src/core/edit-attachments';
import { createDoc } from '../../src/core/model';

test('imported PNG becomes a visible region on the selected bone', () => {
  const doc = createDoc();
  const result = addImageSlot(doc, doc.bones[0].id, 'head', 64, 32);
  expect(result.slots[0]).toMatchObject({ name: 'head', boneId: doc.bones[0].id, attachmentName: 'head' });
  expect(result.skins[0].entries[0]).toMatchObject({ key: 'head', attachment: { type: 'region', width: 64, height: 32 } });
  expect(doc.slots).toHaveLength(0);
  expect(() => addImageSlot(result, doc.bones[0].id, 'head', 64, 32)).toThrow('already used');
});

test('a slot can hold a second region with its own setup transform', () => {
  const base = createDoc();
  const first = addImageSlot(base, base.bones[0].id, 'head', 64, 32);
  const slot = first.slots[0];
  const skin = first.skins[0];
  const second = addRegionToSlot(first, skin.id, slot.id, 'smile', 64, 32);
  const moved = changeRegion(second, skin.id, slot.id, 'smile', { x: 10, y: -3, rotation: 15, width: 72 });
  const selected = changeSlotSetup(moved, slot.id, { attachmentName: 'smile' });
  expect(selected.slots[0].attachmentName).toBe('smile');
  expect(selected.skins[0].entries[1].attachment).toMatchObject({ type: 'region', x: 10, y: -3, rotation: 15, width: 72 });
  expect(first.skins[0].entries).toHaveLength(1);
  expect(() => changeRegion(selected, skin.id, slot.id, 'smile', { width: 0 })).toThrow('positive');
});
