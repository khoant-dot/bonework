import { expect, test } from 'vitest';
import { addImageSlot, addSkin, overrideSkinRegion } from '../../src/core/edit-attachments';
import { copyAttachmentToSkin, slotSkinPlaceholders } from '../../src/core/skin-placeholders';
import { createDoc } from '../../src/core/model';

test('placeholders list every key of a slot with the skins that define it; copying makes an independent attachment', () => {
  const base = createDoc();
  const image = addImageSlot(base, base.bones[0].id, 'head', 20, 10);
  const doc = addSkin(addSkin(image).doc).doc;
  const [def, red, blue] = doc.skins.map(skin => skin.id), slot = doc.slots[0].id;
  const withRed = overrideSkinRegion(doc, red, slot, 'helmet', 'helmet_red', 8, 8);
  expect(slotSkinPlaceholders(withRed, slot)).toEqual([{ key: 'head', skinIds: [def] }, { key: 'helmet', skinIds: [red] }]);
  const copied = copyAttachmentToSkin(withRed, def, blue, slot, 'head');
  expect(slotSkinPlaceholders(copied, slot)[0]).toEqual({ key: 'head', skinIds: [def, blue] });
  const copy = copied.skins[2].entries[0].attachment, source = copied.skins[0].entries[0].attachment;
  expect(copy).toEqual(source);
  expect(copy).not.toBe(source);
  expect(withRed.skins[2].entries).toHaveLength(0); // the source doc is unchanged
  expect(() => copyAttachmentToSkin(copied, def, blue, slot, 'head')).toThrow(/already has/);
  expect(() => copyAttachmentToSkin(copied, def, def, slot, 'head')).toThrow(/different skin/);
  expect(() => copyAttachmentToSkin(copied, def, blue, slot, 'missing')).toThrow(/no longer exists/);
});
