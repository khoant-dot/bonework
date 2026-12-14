import { expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { findAttachment } from '../../src/core/lookup';
import { createBone, createDoc, createRegion, createSkin, createSlot, type Skin } from '../../src/core/model';
import { composeSkinPreview, normalizeSkinPins, skinAttachmentSource } from '../../src/core/skin-preview';
import { slotNodes } from '../../src/core/slot-tree';
import { buildDrawList } from '../../src/render/draw-list';
import { writeSpineJson } from '../../src/io/spine-json/write';

function wardrobe() {
  const doc = createDoc();
  const root = doc.bones[0], base = doc.skins[0];
  const face = createSlot('face', root.id, { attachmentName: 'art' });
  const hand = createSlot('hand', root.id, { attachmentName: 'art' });
  const torso = createSlot('torso', root.id, { attachmentName: 'art' });
  doc.slots.push(face, hand, torso);
  const blue = createSkin('blue'), red = createSkin('red'), edit = createSkin('edit');
  doc.skins.push(blue, red, edit);
  function put(skin: Skin, slotId: string, image: string, key = 'art') {
    skin.entries.push({ slotId, key, attachment: createRegion(image) });
  }
  put(base, face.id, 'base-face'); put(base, hand.id, 'base-hand'); put(base, torso.id, 'base-torso');
  put(blue, face.id, 'blue-face'); put(blue, hand.id, 'blue-hand'); put(blue, face.id, 'safe', '__proto__');
  put(red, face.id, 'red-face'); put(edit, face.id, 'edit-face');
  return { doc, base, blue, red, edit, face, hand, torso };
}

test('the front pin wins per slot and key, and an unpinned active variant appears above the pins', () => {
  const { doc, base, blue, red, edit, face, hand, torso } = wardrobe();
  const original = writeSpineJson(doc);
  const preview = (active: Skin, ...pins: Skin[]) => composeSkinPreview(doc, active, pins.map(skin => skin.id));
  const render = (skin: Skin) => buildDrawList(doc, poseAt(doc, null, 0, skin), skin, () => true).map(c => c.texture);
  expect(render(preview(base, red, blue))).toEqual(['red-face', 'blue-hand', 'base-torso']);
  expect(render(preview(base, blue, red))).toEqual(['blue-face', 'blue-hand', 'base-torso']);
  expect(render(preview(blue, red, blue))).toEqual(['red-face', 'blue-hand', 'base-torso']);
  expect(render(preview(edit, red, blue))).toEqual(['edit-face', 'blue-hand', 'base-torso']);
  const layered = preview(blue, red, blue);
  expect(layered.id).toBe(blue.id); expect(layered.name).toBe(blue.name);
  expect(skinAttachmentSource(doc, layered, face.id, 'art')).toBe(red);
  expect(skinAttachmentSource(doc, layered, hand.id, 'art')).toBe(blue);
  expect(skinAttachmentSource(doc, layered, torso.id, 'art')).toBe(base);
  expect(skinAttachmentSource(doc, layered, face.id, '__proto__')).toBe(blue);
  expect(skinAttachmentSource(doc, layered, face.id, 'missing')).toBeUndefined();
  expect(findAttachment(doc, layered, face.id, 'art')).toBe(red.entries[0].attachment);
  expect(slotNodes(doc, layered, doc.bones[0].id).map(node => node.attachments.find(a => a.key === 'art')!.skinId))
    .toEqual([red.id, blue.id, base.id]);
  expect(doc.skins).not.toContain(layered);
  expect(writeSpineJson(doc)).toEqual(original);
});

test('normalization accepts unique existing variant IDs in order and a single-skin view keeps its identity', () => {
  const { doc, base, red, blue, torso } = wardrobe();
  const raw = Object.freeze([null, base.id, red.id, 'stale', blue.id, red.id, 5]);
  expect(normalizeSkinPins(doc, raw)).toEqual([red.id, blue.id]);
  expect(normalizeSkinPins(doc, red.id)).toEqual([]);
  expect(composeSkinPreview(doc, red, ['stale', base.id])).toBe(red);
  expect(composeSkinPreview(doc, red, [red.id])).toBe(red);
  expect(skinAttachmentSource(doc, red, torso.id, 'art')).toBe(base);
  const updatedBlue = { ...blue, name: 'renamed' };
  const updated = { ...doc, skins: doc.skins.map(s => s.id === blue.id ? updatedBlue : s) };
  expect(composeSkinPreview(updated, blue, [])).toBe(updatedBlue);
});

test('active and pinned memberships combine across skins; default membership applies only when default is active', () => {
  const { doc, base, blue, red, edit } = wardrobe();
  const root = doc.bones[0];
  for (const name of ['blue-only', 'red-only', 'default-only']) {
    doc.bones.push(createBone(name, root.id, { skinRequired: true }));
  }
  for (const [skin, name] of [[base, 'default-only'], [blue, 'blue-only'], [red, 'red-only']] as const) {
    skin.preserved = { bones: [name], ik: [name, 'shared'], transform: [name], path: [name] };
  }
  edit.preserved.note = 'project metadata';
  const original = structuredClone(doc);
  const combined = composeSkinPreview(doc, edit, [blue.id, red.id]);
  expect(combined.preserved).toEqual({ note: 'project metadata', bones: ['blue-only', 'red-only'],
    ik: ['blue-only', 'shared', 'red-only'], transform: ['blue-only', 'red-only'], path: ['blue-only', 'red-only'] });
  expect(poseAt(doc, null, 0, combined).activeBones).toEqual([true, true, true, false]);
  const withBase = composeSkinPreview(doc, base, [red.id, blue.id]);
  expect(poseAt(doc, null, 0, withBase).activeBones).toEqual([true, true, true, true]);
  expect(withBase.preserved.ik).toEqual(['red-only', 'shared', 'blue-only', 'default-only']);
  expect(doc).toEqual(original);
});
