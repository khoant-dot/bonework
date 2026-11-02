import { expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { addAnimation, moveBonePoseKey, moveSlotAttachmentKey, removeBonePoseKey, removeSlotAttachmentKey, setBoneKeyCurve, setBonePoseKey, setSlotAttachmentKey } from '../../src/core/edit-animation';
import { addImageSlot, addRegionToSlot } from '../../src/core/edit-attachments';
import { createDoc, LINEAR, type RotateKey } from '../../src/core/model';

test('pose keys are setup-relative, sorted, and play back at their frame', () => {
  const base = createDoc();
  base.bones[0] = { ...base.bones[0], x: 5, rotation: 20, scaleX: 2 };
  const { doc: initial, animation } = addAnimation(base);
  const bone = initial.bones[0];
  const setup = poseAt(initial, null, 0).locals[0];
  const later = { ...setup, x: 25, rotation: 110, scaleX: 3 };
  let doc = setBonePoseKey(initial, animation.id, bone.id, 'translate', 1, later);
  doc = setBonePoseKey(doc, animation.id, bone.id, 'rotate', 1, later);
  doc = setBonePoseKey(doc, animation.id, bone.id, 'scale', 1, later);
  doc = setBonePoseKey(doc, animation.id, bone.id, 'rotate', 0, setup);
  expect(doc.animations[0].bones[bone.id]).toMatchObject({
    rotate: [{ time: 0, angle: 0 }, { time: 1, angle: 90 }],
    translate: [{ time: 1, x: 20, y: 0 }],
    scale: [{ time: 1, x: 1.5, y: 1 }],
  });
  expect(poseAt(doc, doc.animations[0], 1).locals[0]).toMatchObject({ x: 25, rotation: 110, scaleX: 3 });
  expect(base.animations).toHaveLength(0);
});

test('replacing a key preserves its curve; removing it leaves other channels intact', () => {
  const base = createDoc();
  const { doc: initial, animation } = addAnimation(base);
  const bone = initial.bones[0];
  const stepped = { type: 'stepped' } as const;
  const old: RotateKey = { time: 1, angle: 10, curve: stepped };
  const withOld = { ...initial, animations: [{ ...animation, bones: { [bone.id]: { rotate: [old], translate: [{ time: 1, x: 2, y: 3, curve: LINEAR }] } } }] };
  const changed = setBonePoseKey(withOld, animation.id, bone.id, 'rotate', 1, { ...poseAt(initial, null, 0).locals[0], rotation: 30 });
  expect(changed.animations[0].bones[bone.id].rotate).toEqual([{ time: 1, angle: 30, curve: stepped }]);
  const removed = removeBonePoseKey(changed, animation.id, bone.id, 'rotate', 1);
  expect(removed.animations[0].bones[bone.id].rotate).toBeUndefined();
  expect(removed.animations[0].bones[bone.id].translate).toHaveLength(1);
});

test('retiming sorts keys, keeps values and curves, and rejects a collision without mutating input', () => {
  const base = createDoc();
  const { doc: initial, animation } = addAnimation(base);
  const bone = initial.bones[0];
  const local = poseAt(initial, null, 0).locals[0];
  let doc = setBonePoseKey(initial, animation.id, bone.id, 'rotate', 0, local);
  doc = setBonePoseKey(doc, animation.id, bone.id, 'rotate', 1, { ...local, rotation: 90 });
  const moved = moveBonePoseKey(doc, animation.id, bone.id, 'rotate', 1, 0.5);
  expect(moved.animations[0].bones[bone.id].rotate).toMatchObject([{ time: 0, angle: 0 }, { time: 0.5, angle: 90 }]);
  expect(poseAt(moved, moved.animations[0], 0.25).locals[0].rotation).toBeCloseTo(45);
  expect(() => moveBonePoseKey(moved, animation.id, bone.id, 'rotate', 0.5, 0)).toThrow('already exists');
  expect(doc.animations[0].bones[bone.id].rotate?.[1].time).toBe(1);
});

test('slot attachment keys switch and hide images, then retime and delete cleanly', () => {
  const base = createDoc();
  const first = addImageSlot(base, base.bones[0].id, 'face', 32, 32);
  const both = addRegionToSlot(first, first.skins[0].id, first.slots[0].id, 'smile', 32, 32);
  const { doc: initial, animation } = addAnimation(both);
  const slotId = initial.slots[0].id;
  let doc = setSlotAttachmentKey(initial, animation.id, slotId, 0.5, 'smile');
  doc = setSlotAttachmentKey(doc, animation.id, slotId, 1, null);
  expect(poseAt(doc, doc.animations[0], 0).slots[0].attachmentKey).toBe('face');
  expect(poseAt(doc, doc.animations[0], 0.75).slots[0].attachmentKey).toBe('smile');
  expect(poseAt(doc, doc.animations[0], 1.25).slots[0].attachmentKey).toBeNull();
  const moved = moveSlotAttachmentKey(doc, animation.id, slotId, 0.5, 0.25);
  expect(moved.animations[0].slots[slotId].attachment).toMatchObject([{ time: 0.25, name: 'smile' }, { time: 1, name: null }]);
  expect(removeSlotAttachmentKey(moved, animation.id, slotId, 1).animations[0].slots[slotId].attachment).toHaveLength(1);
  expect(() => moveSlotAttachmentKey(doc, animation.id, slotId, 0.5, 1)).toThrow('already exists');
});

test('changing a key curve changes interpolation and preserves key values', () => {
  const base = createDoc();
  const { doc: initial, animation } = addAnimation(base);
  const id = initial.bones[0].id;
  const local = poseAt(initial, null, 0).locals[0];
  let doc = setBonePoseKey(initial, animation.id, id, 'rotate', 0, local);
  doc = setBonePoseKey(doc, animation.id, id, 'rotate', 1, { ...local, rotation: 90 });
  const stepped = setBoneKeyCurve(doc, animation.id, id, 'rotate', 0, { type: 'stepped' });
  expect(poseAt(stepped, stepped.animations[0], 0.5).locals[0].rotation).toBe(0);
  const eased = setBoneKeyCurve(doc, animation.id, id, 'rotate', 0, { type: 'bezier', cx1: 0.1, cy1: 0, cx2: 0.9, cy2: 0.2 });
  expect(poseAt(eased, eased.animations[0], 0.5).locals[0].rotation).toBeLessThan(45);
  expect(eased.animations[0].bones[id].rotate?.[1].angle).toBe(90);
  expect(() => setBoneKeyCurve(doc, animation.id, id, 'rotate', 0,
    { type: 'bezier', cx1: 0.8, cy1: 0, cx2: 0.2, cy2: 1 })).toThrow('ordered');
});
