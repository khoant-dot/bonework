import { expect, test } from 'vitest';
import { boneRemovalDependencies, boneSubtreeIds, duplicateBoneSubtree, removeBoneSubtree } from '../../src/core/hierarchy-management';
import { addImageSlot } from '../../src/core/edit-attachments';
import { setBonePoseKey, setDrawOrderKey, setSlotAttachmentKey } from '../../src/core/edit-animation';
import { addVertexInfluence, bindMeshToBone, convertRegionToMesh } from '../../src/core/edit-mesh';
import { addIkConstraint } from '../../src/core/edit-ik';
import { addTransformConstraint } from '../../src/core/transform-constraint';
import { addPathConstraint, addPathSlot } from '../../src/core/path-constraint';
import { addPolygonSlot, bindPolygonToBone, polygonInfluences } from '../../src/core/polygon-attachment';
import { setDeformKey } from '../../src/core/deform';
import { poseAt } from '../../src/core/animation';
import { createAnimation, createBone, createDoc, type Bone, type SkeletonDoc } from '../../src/core/model';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

const local = (rotation: number) => ({ x: 0, y: 0, rotation, scaleX: 1, scaleY: 1, shearX: 0, shearY: 0 });

/**
 * root > arm > hand, root > leg. Slots: 'armPic' (arm), 'handPic' (hand, a mesh weighted to hand+arm with deform keys),
 * 'legPic' (leg). A clipping polygon on root is weighted to leg, so removing arm/hand shifts leg's bone index.
 */
function rig() {
  let doc = createDoc();
  const root = doc.bones[0], arm = createBone('arm', root.id, { x: 10 }), hand = createBone('hand', arm.id, { x: 8, rotation: 20 });
  const leg = createBone('leg', root.id, { y: -6 });
  doc.bones.push(arm, hand, leg);
  doc = addImageSlot(doc, arm.id, 'armPic', 12, 12);
  doc = addImageSlot(doc, hand.id, 'handPic', 10, 10);
  doc = addImageSlot(doc, leg.id, 'legPic', 14, 14);
  const [armSlot, handSlot, legSlot] = doc.slots;
  const skinId = doc.skins[0].id;
  doc = convertRegionToMesh(doc, skinId, handSlot.id, 'handPic');
  doc = bindMeshToBone(doc, skinId, handSlot.id, 'handPic', hand.id);
  doc = addVertexInfluence(doc, skinId, handSlot.id, 'handPic', 0, arm.id, 0.4);
  doc = addPolygonSlot(doc, root.id, 'clipping');
  const clipSlot = doc.slots[3];
  doc = bindPolygonToBone(doc, skinId, clipSlot.id, 'clipping', leg.id);
  const anim = createAnimation('wave'); doc.animations.push(anim);
  for (const bone of [arm, hand, leg]) doc = setBonePoseKey(doc, anim.id, bone.id, 'rotate', 0.5, local(30));
  doc = setSlotAttachmentKey(doc, anim.id, armSlot.id, 0, 'armPic');
  doc = setSlotAttachmentKey(doc, anim.id, handSlot.id, 0, 'handPic');
  doc = setDrawOrderKey(doc, anim.id, 0.5, [clipSlot.id, legSlot.id, handSlot.id, armSlot.id]);
  doc = setDeformKey(doc, anim.id, skinId, handSlot.id, 'handPic', 0.2);
  doc.skins[0] = { ...doc.skins[0], preserved: { bones: ['arm', 'hand', 'leg'] } };
  return { doc, root, arm, hand, leg, armSlot, handSlot, legSlot, clipSlot, anim, skinId };
}

const names = (bones: readonly Bone[]) => bones.map(b => b.name);
const clipBones = (doc: SkeletonDoc, slotId: string) =>
  polygonInfluences(doc, doc.skins[0].entries.find(e => e.slotId === slotId)!.attachment)!.flatMap(v => v.boneIds);

test('a subtree is the bone plus its descendants, parents first', () => {
  const { doc, root, arm, hand, leg } = rig();
  expect(boneSubtreeIds(doc, arm.id)).toEqual([arm.id, hand.id]);
  expect(boneSubtreeIds(doc, leg.id)).toEqual([leg.id]);
  expect(boneSubtreeIds(doc, root.id)).toHaveLength(4);
  expect(() => boneSubtreeIds(doc, 'missing')).toThrow('no longer exists');
});

test('deleting a branch removes its bones, slots, attachments, timelines, draw-order and deform keys', () => {
  const { doc, arm, hand, leg, clipSlot, legSlot, anim } = rig(), original = JSON.stringify(doc);
  expect(boneRemovalDependencies(doc, arm.id)).toEqual([]);
  const removed = removeBoneSubtree(doc, arm.id);
  expect(names(removed.bones)).toEqual(['root', 'leg']);
  expect(removed.slots.map(s => s.name)).toEqual(['legPic', 'clipping']);
  expect(removed.skins[0].entries.map(e => e.key)).toEqual(['legPic', 'clipping']);
  const timelines = removed.animations[0];
  expect(Object.keys(timelines.bones)).toEqual([leg.id]);
  expect(Object.keys(timelines.slots)).toEqual([]);
  expect(timelines.drawOrder).toEqual([{ time: 0.5, order: [clipSlot.id, legSlot.id] }]);
  expect(timelines.preserved.deform).toBeUndefined();
  expect(removed.skins[0].preserved.bones).toEqual(['leg']);
  expect(removed.animations[0].id).toBe(anim.id); expect(hand.name).toBe('hand');
  expect(JSON.stringify(doc)).toBe(original);
});

test('weights stored as raw bone indices keep following their bone after earlier bones are deleted', () => {
  const { doc, arm, leg, clipSlot } = rig();
  expect(doc.bones.findIndex(b => b.id === leg.id)).toBe(3);
  const removed = removeBoneSubtree(doc, arm.id);
  expect(removed.bones.findIndex(b => b.id === leg.id)).toBe(1);
  expect(new Set(clipBones(removed, clipSlot.id))).toEqual(new Set([leg.id]));
  const reopened = readSpineJson(writeSpineJson(removed)).doc;
  expect(names(reopened.bones)).toEqual(['root', 'leg']);
  expect(new Set(clipBones(reopened, reopened.slots[1].id))).toEqual(new Set([reopened.bones[1].id]));
  expect(poseAt(removed, removed.animations[0], 0.5).world).toHaveLength(2);
});

test('the root bone cannot be deleted or duplicated', () => {
  const { doc, root } = rig();
  expect(() => removeBoneSubtree(doc, root.id)).toThrow('root bone cannot be deleted');
  expect(boneRemovalDependencies(doc, root.id)).toEqual(['The root bone cannot be deleted.']);
  expect(() => duplicateBoneSubtree(doc, root.id)).toThrow('root bone cannot be duplicated');
  expect(() => removeBoneSubtree(doc, 'missing')).toThrow('no longer exists');
});

test('constraints that use the branch block deletion and name the constraint', () => {
  const { doc, arm, hand, leg } = rig();
  const ik = addIkConstraint(doc, [arm.id, hand.id], leg.id);
  expect(boneRemovalDependencies(ik, hand.id)[0]).toContain('IK constraint "ik" uses bone "hand"');
  expect(() => removeBoneSubtree(ik, arm.id)).toThrow('IK constraint');
  // The IK target is protected as well: leg is what the constraint reaches for.
  expect(boneRemovalDependencies(ik, leg.id)[0]).toContain('IK constraint "ik" uses bone "leg"');
  expect(() => removeBoneSubtree(ik, leg.id)).toThrow('IK constraint');
  const spare = createBone('tail', ik.bones[0].id);
  expect(removeBoneSubtree({ ...ik, bones: [...ik.bones, spare] }, spare.id).bones).toHaveLength(ik.bones.length);
  const target = addTransformConstraint(doc, [leg.id], hand.id);
  expect(boneRemovalDependencies(target, arm.id)[0]).toContain('Transform constraint "transform" uses bone "hand"');
  expect(() => removeBoneSubtree(target, arm.id)).toThrow('Transform constraint');
  const pathDoc = addPathSlot(doc, doc.bones[0].id);
  const followed = addPathConstraint(pathDoc, [hand.id], pathDoc.slots.at(-1)!.id);
  expect(() => removeBoneSubtree(followed, arm.id)).toThrow('Path constraint');
});

test('a slot link or surviving vertex weights also block deletion', () => {
  const { doc, arm, hand, legSlot, skinId } = rig();
  // legPic is a mesh weighted to hand: it survives deleting 'arm', so deleting 'arm' would orphan its weights.
  let weighted = convertRegionToMesh(doc, skinId, legSlot.id, 'legPic');
  weighted = bindMeshToBone(weighted, skinId, legSlot.id, 'legPic', hand.id);
  const deps = boneRemovalDependencies(weighted, arm.id);
  expect(deps).toHaveLength(1); expect(deps[0]).toContain('Attachment "legPic" in skin "default" is weighted to bone "hand"');
  expect(() => removeBoneSubtree(weighted, arm.id)).toThrow('weighted to bone');
  // A clipping that ends at one of the deleted slots.
  const clipSlot = doc.slots[3];
  const clip = { ...doc, skins: doc.skins.map(skin => ({ ...skin, entries: skin.entries.map(e => e.slotId === clipSlot.id && e.attachment.type === 'preserved'
    ? { ...e, attachment: { ...e.attachment, raw: { ...e.attachment.raw, end: 'handPic' } } } : e) })) };
  expect(() => removeBoneSubtree(clip, arm.id)).toThrow('Clipping "clipping"');
  expect(() => removeBoneSubtree(clip, hand.id)).toThrow('ends at slot "handPic"');
});

test('duplicating a branch copies bones, slots, attachments, timelines, draw order and deform keys', () => {
  const { doc, arm, hand, armSlot, handSlot, anim, skinId } = rig(), original = JSON.stringify(doc);
  const { doc: next, bone } = duplicateBoneSubtree(doc, arm.id);
  expect(names(next.bones)).toEqual(['root', 'arm', 'hand', 'leg', 'arm copy', 'hand copy']);
  expect(bone.name).toBe('arm copy'); expect(bone.parentId).toBe(arm.parentId);
  const handCopy = next.bones[5];
  expect(handCopy.parentId).toBe(bone.id); expect(handCopy.x).toBe(hand.x); expect(handCopy.rotation).toBe(hand.rotation);
  expect(next.slots.map(s => s.name)).toEqual(['armPic', 'armPic copy', 'handPic', 'handPic copy', 'legPic', 'clipping']);
  const slotCopy = (name: string) => next.slots.find(s => s.name === name)!;
  expect(slotCopy('armPic copy').boneId).toBe(bone.id); expect(slotCopy('handPic copy').boneId).toBe(handCopy.id);
  expect(slotCopy('handPic copy').attachmentName).toBe('handPic');
  const entry = next.skins[0].entries.find(e => e.slotId === slotCopy('handPic copy').id)!;
  expect(entry.key).toBe('handPic');
  if (entry.attachment.type !== 'mesh' || !entry.attachment.vertices.weighted) throw new Error('Expected a weighted mesh.');
  expect(entry.attachment.vertices.influences[0].boneIds).toEqual([handCopy.id, bone.id]);
  expect(entry.attachment.vertices.influences[1].boneIds).toEqual([handCopy.id]);
  const timelines = next.animations[0];
  expect(timelines.bones[bone.id]?.rotate).toEqual(doc.animations[0].bones[arm.id]?.rotate);
  expect(timelines.bones[bone.id]).not.toBe(timelines.bones[arm.id]);
  expect(timelines.slots[slotCopy('armPic copy').id]?.attachment).toEqual([{ time: 0, name: 'armPic' }]);
  const order = timelines.drawOrder![0].order!;
  expect(order.indexOf(slotCopy('handPic copy').id)).toBe(order.indexOf(handSlot.id) + 1);
  expect(order.indexOf(slotCopy('armPic copy').id)).toBe(order.indexOf(armSlot.id) + 1);
  expect(order).toHaveLength(next.slots.length);
  expect((timelines.preserved.deform as any).default['handPic copy'].handPic).toEqual((timelines.preserved.deform as any).default.handPic.handPic);
  expect((timelines.preserved.deform as any).default['handPic copy']).not.toBe((timelines.preserved.deform as any).default.handPic);
  expect(next.skins[0].preserved.bones).toEqual(['arm', 'hand', 'leg', 'arm copy', 'hand copy']);
  expect(next.animations[0].id).toBe(anim.id); expect(skinId).toBe(next.skins[0].id);
  expect(JSON.stringify(doc)).toBe(original);
});

test('a copy is independent of its original and poses identically before any edit', () => {
  const { doc, arm } = rig();
  const { doc: next, bone } = duplicateBoneSubtree(doc, arm.id);
  const pose = poseAt(next, next.animations[0], 0.5), at = (id: string) => next.bones.findIndex(b => b.id === id);
  expect(Array.from(pose.world[at(bone.id)] as any)).toEqual(Array.from(pose.world[at(arm.id)] as any));
  const moved = { ...next, bones: next.bones.map(b => b.id === bone.id ? { ...b, x: 99 } : b) };
  expect(moved.bones[at(arm.id)].x).toBe(10);
  const again = duplicateBoneSubtree(next, arm.id);
  expect(names(again.doc.bones).slice(-2)).toEqual(['arm copy 2', 'hand copy 2']);
  expect(again.doc.slots.map(s => s.name)).toContain('armPic copy 2');
  expect(() => readSpineJson(writeSpineJson(again.doc))).not.toThrow();
});

test('copied polygon weights follow the copied bones while bones outside the branch keep their IDs', () => {
  const { doc, arm, hand, root, skinId, anim } = rig();
  let weighted = addPolygonSlot(doc, arm.id, 'boundingbox');
  const slot = weighted.slots.at(-1)!;
  weighted = bindPolygonToBone(weighted, skinId, slot.id, 'boundingbox', hand.id);
  // The rig's draw-order key predates this slot; list every slot again so the document is valid.
  weighted = setDrawOrderKey(weighted, anim.id, 0.5, weighted.slots.map(s => s.id).reverse());
  const { doc: next, bone } = duplicateBoneSubtree(weighted, arm.id);
  const handCopy = next.bones.find(b => b.name === 'hand copy')!;
  const copied = next.slots.find(s => s.name === `${slot.name} copy`)!;
  expect(new Set(clipBones(next, copied.id))).toEqual(new Set([handCopy.id]));
  expect(new Set(clipBones(next, slot.id))).toEqual(new Set([hand.id]));
  expect(bone.parentId).toBe(root.id);
  const reopened = readSpineJson(writeSpineJson(next)).doc;
  const reopenedCopy = reopened.slots.find(s => s.name === `${slot.name} copy`)!;
  expect(new Set(clipBones(reopened, reopenedCopy.id))).toEqual(new Set([reopened.bones.find(b => b.name === 'hand copy')!.id]));
});

test('duplicating then deleting the copy returns the original skeleton data', () => {
  const { doc, arm } = rig();
  const { doc: next, bone } = duplicateBoneSubtree(doc, arm.id);
  const back = removeBoneSubtree(next, bone.id);
  expect(names(back.bones)).toEqual(names(doc.bones));
  expect(back.slots.map(s => s.id)).toEqual(doc.slots.map(s => s.id));
  expect(back.animations[0].drawOrder).toEqual(doc.animations[0].drawOrder);
  expect(back.animations[0].preserved).toEqual(doc.animations[0].preserved);
  expect(Object.keys(back.animations[0].bones).sort()).toEqual(Object.keys(doc.animations[0].bones).sort());
  expect(back.skins[0].entries.map(e => e.key)).toEqual(doc.skins[0].entries.map(e => e.key));
  expect(back.skins[0].preserved).toEqual(doc.skins[0].preserved);
  expect(JSON.parse(writeSpineJson(back))).toEqual(JSON.parse(writeSpineJson(doc)));
});
