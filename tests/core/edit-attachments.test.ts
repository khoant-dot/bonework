import { expect, test } from 'vitest';
import { addImageSlot, addRegionToSlot, changeRegion, changeSlotSetup, rotateAttachmentSetup, scaleAttachmentSetup, translateAttachmentSetup } from '../../src/core/edit-attachments';
import { convertRegionToMesh } from '../../src/core/edit-mesh';
import { createAnimation, createBone, createDoc, type MeshAttachment, type RegionAttachment } from '../../src/core/model';
import { createSetupPose, updateWorldTransforms } from '../../src/core/pose';
import { moveAttachmentToSlot, reparentSlot } from '../../src/core/slot-management';
import { meshWorldVertices, regionWorldVertices } from '../../src/core/vertices';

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

test('setup mode translate, rotate, and scale transform regions and unweighted meshes in world space', () => {
  const base = createDoc();
  const arm = createBone('arm', base.bones[0].id, { x: 20, y: 10, rotation: 90, length: 40 });
  const withBone = { ...base, bones: [...base.bones, arm] };
  const withImg = addImageSlot(withBone, arm.id, 'sword', 40, 20);
  const skinId = withImg.skins[0].id, slotId = withImg.slots[0].id;

  // Move region by +30 world X, -10 world Y (arm is rotated +90°, so world +X maps to local -Y, world -Y maps to local -X)
  const moved = translateAttachmentSetup(withImg, skinId, slotId, 'sword', 50, 0, [20, 10]);
  const movedAtt = moved.skins[0].entries[0].attachment as RegionAttachment;
  expect(movedAtt.x).toBeCloseTo(-10, 4);
  expect(movedAtt.y).toBeCloseTo(-30, 4);

  // Rotate region +45° around its world center (50, 0)
  const rotated = rotateAttachmentSetup(moved, skinId, slotId, 'sword', [60, 0], [50 + 10 * Math.SQRT1_2, 10 * Math.SQRT1_2]);
  expect((rotated.skins[0].entries[0].attachment as RegionAttachment).rotation).toBeCloseTo(45, 3);

  // Scale region uniformly ×2
  const scaled = scaleAttachmentSetup(rotated, skinId, slotId, 'sword', [60, 0], [70, 0], 'uniform');
  const scaledAtt = scaled.skins[0].entries[0].attachment as RegionAttachment;
  expect(scaledAtt.scaleX).toBeCloseTo(2, 3);
  expect(scaledAtt.scaleY).toBeCloseTo(2, 3);

  // Unweighted mesh translation shifts every world vertex by the exact world delta
  const meshDoc = convertRegionToMesh(withImg, skinId, slotId, 'sword');
  const beforePose = createSetupPose(meshDoc, meshDoc.skins[0]);
  updateWorldTransforms(meshDoc, beforePose);
  const beforeVerts = meshWorldVertices(meshDoc, beforePose, meshDoc.skins[0].entries[0].attachment as MeshAttachment, beforePose.world[1]);
  const movedMeshDoc = translateAttachmentSetup(meshDoc, skinId, slotId, 'sword', 35, 22, [20, 10]);
  const afterPose = createSetupPose(movedMeshDoc, movedMeshDoc.skins[0]);
  updateWorldTransforms(movedMeshDoc, afterPose);
  const afterVerts = meshWorldVertices(movedMeshDoc, afterPose, movedMeshDoc.skins[0].entries[0].attachment as MeshAttachment, afterPose.world[1]);
  for (let i = 0; i < beforeVerts.length; i += 2) {
    expect(afterVerts[i] - beforeVerts[i]).toBeCloseTo(15, 3);
    expect(afterVerts[i + 1] - beforeVerts[i + 1]).toBeCloseTo(12, 3);
  }
});

test('reparentSlot and moveAttachmentToSlot preserve exact world placement across bones', () => {
  const base = createDoc();
  const armA = createBone('armA', base.bones[0].id, { x: 40, y: 15, rotation: 35, scaleX: 1.2, scaleY: 1.2, length: 40 });
  const armB = createBone('armB', base.bones[0].id, { x: -20, y: 50, rotation: -60, scaleX: 0.8, scaleY: 0.8, length: 40 });
  const rigged = { ...base, bones: [...base.bones, armA, armB] };
  const withA = addImageSlot(rigged, armA.id, 'shield', 50, 30);
  const placed = changeRegion(withA, withA.skins[0].id, withA.slots[0].id, 'shield', { x: 12, y: -7, rotation: 22, scaleX: 1.1, scaleY: 0.85 });

  // Measure world corners before reparenting slot from armA → armB
  const beforePose = createSetupPose(placed, placed.skins[0]);
  updateWorldTransforms(placed, beforePose);
  const beforeCorners = regionWorldVertices(placed.skins[0].entries[0].attachment as RegionAttachment, beforePose.world[1]);

  const reparented = reparentSlot(placed, placed.slots[0].id, armB.id, true);
  expect(reparented.slots[0].boneId).toBe(armB.id);
  const afterPose = createSetupPose(reparented, reparented.skins[0]);
  updateWorldTransforms(reparented, afterPose);
  const afterCorners = regionWorldVertices(reparented.skins[0].entries[0].attachment as RegionAttachment, afterPose.world[2]);
  for (let i = 0; i < 8; i++) expect(afterCorners[i]).toBeCloseTo(beforeCorners[i], 2);

  // Unweighted mesh reparenting preserves exact world vertices even under non-uniform bone scales
  const nonUniformB = { ...armB, scaleX: 0.8, scaleY: 1.5 };
  const meshBase = convertRegionToMesh({ ...placed, bones: [base.bones[0], armA, nonUniformB] }, placed.skins[0].id, placed.slots[0].id, 'shield');
  const meshBeforePose = createSetupPose(meshBase, meshBase.skins[0]);
  updateWorldTransforms(meshBase, meshBeforePose);
  const meshBeforeVerts = meshWorldVertices(meshBase, meshBeforePose, meshBase.skins[0].entries[0].attachment as MeshAttachment, meshBeforePose.world[1]);
  const meshReparented = reparentSlot(meshBase, meshBase.slots[0].id, nonUniformB.id, true);
  const meshAfterPose = createSetupPose(meshReparented, meshReparented.skins[0]);
  updateWorldTransforms(meshReparented, meshAfterPose);
  const meshAfterVerts = meshWorldVertices(meshReparented, meshAfterPose, meshReparented.skins[0].entries[0].attachment as MeshAttachment, meshAfterPose.world[2]);
  for (let i = 0; i < meshBeforeVerts.length; i++) expect(meshAfterVerts[i]).toBeCloseTo(meshBeforeVerts[i], 2);

  // Move attachment to another slot on armA and verify world corners remain preserved
  const withTwoSlots = addImageSlot(reparented, armA.id, 'bag', 20, 20);
  const movedAttDoc = moveAttachmentToSlot(withTwoSlots, withTwoSlots.slots[0].id, 'shield', withTwoSlots.slots[1].id, true);
  expect(movedAttDoc.slots[0].attachmentName).toBeNull();
  const movedEntry = movedAttDoc.skins[0].entries.find(e => e.slotId === withTwoSlots.slots[1].id && e.key === 'shield');
  expect(movedEntry).toBeDefined();
  const movedPose = createSetupPose(movedAttDoc, movedAttDoc.skins[0]);
  updateWorldTransforms(movedAttDoc, movedPose);
  const movedCorners = regionWorldVertices(movedEntry!.attachment as RegionAttachment, movedPose.world[1]);
  for (let i = 0; i < 8; i++) expect(movedCorners[i]).toBeCloseTo(beforeCorners[i], 2);

  // Moving an attachment keyed by an animation is rejected cleanly
  const anim = createAnimation('swing');
  anim.slots[withTwoSlots.slots[0].id] = { attachment: [{ time: 0, name: 'shield' }] };
  const animated = { ...withTwoSlots, animations: [anim] };
  expect(() => moveAttachmentToSlot(animated, withTwoSlots.slots[0].id, 'shield', withTwoSlots.slots[1].id)).toThrow('swing');
});
