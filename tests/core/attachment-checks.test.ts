import { describe, expect, it } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { deformKeysWithoutMesh, linkedMeshesWithoutParent, meshesMissingBones } from '../../src/core/attachment-checks';
import { deformKeys, setDeformKey } from '../../src/core/deform';
import { setSlotColorKey } from '../../src/core/edit-animation';
import { addImageSlot, addSkin, changeRegion, changeSlotSetup, overrideSkinRegion } from '../../src/core/edit-attachments';
import { bindMeshToBone, convertRegionToMesh } from '../../src/core/edit-mesh';
import { addLinkedMesh } from '../../src/core/linked-mesh';
import { createAnimation, createBone, createDoc, type SkeletonDoc } from '../../src/core/model';
import { setMemberSkinRequired } from '../../src/core/skin-membership';
import { moveAttachmentToSlot } from '../../src/core/slot-management';
import { setSlotTwoColorKey, twoColorKeys } from '../../src/core/two-color';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { validateForExport } from '../../src/io/validate';

const images = { has: () => true };
const red = { r: 1, g: 0, b: 0, a: 1 }, green = { r: 0, g: 1, b: 0, a: 1 }, blue = { r: 0, g: 0, b: 1, a: 1 };

/** Two image slots on the root, a second skin and one animation. */
function rig(): SkeletonDoc {
  let doc = createDoc();
  doc.bones.push(createBone('arm', doc.bones[0].id, { x: 20, length: 30 }));
  doc = addImageSlot(addImageSlot(doc, doc.bones[0].id, 'body', 10, 10), doc.bones[0].id, 'hat', 6, 6);
  doc = addSkin(doc).doc;
  doc.animations.push(createAnimation('move'));
  return doc;
}
const ids = (doc: SkeletonDoc) => ({ base: doc.skins[0].id, other: doc.skins[1].id, body: doc.slots[0].id, hat: doc.slots[1].id, move: doc.animations[0].id });

describe('replacing the image of a skin', () => {
  it('keeps the place of the image it replaces', () => {
    let doc = rig();
    const { base, other, body } = ids(doc);
    doc = changeRegion(doc, base, body, 'body', { x: 12, y: -4, rotation: 30 });
    doc = overrideSkinRegion(doc, other, body, 'body', 'body-gold', 8, 16);
    expect(doc.skins[1].entries[0].attachment).toMatchObject({ type: 'region', name: 'body-gold', x: 12, y: -4, rotation: 30, width: 8, height: 16 });
  });

  it('keeps a mesh of that skin a mesh, so that its deform keys still fit', () => {
    let doc = rig();
    const { other, body, move } = ids(doc);
    doc = convertRegionToMesh(overrideSkinRegion(doc, other, body, 'body', 'body-gold', 10, 10), other, body, 'body');
    doc = setDeformKey(doc, move, other, body, 'body', 0.5, [1, 0, 0, 0, 0, 0, 0, 0]);
    doc = overrideSkinRegion(doc, other, body, 'body', 'body-silver', 10, 10);
    expect(doc.skins[1].entries[0].attachment).toMatchObject({ type: 'mesh', name: 'body-silver' });
    expect(deformKeys(doc.animations[0], 'skin', 'body', 'body')).toHaveLength(1);
    expect(validateForExport(doc, images).errors).toEqual([]);
  });

  it('links to the mesh of the default skin', () => {
    let doc = rig();
    const { base, other, body } = ids(doc);
    doc = overrideSkinRegion(convertRegionToMesh(doc, base, body, 'body'), other, body, 'body', 'body-gold', 10, 10);
    expect(doc.skins[1].entries[0].attachment).toMatchObject({ type: 'preserved', spineType: 'linkedmesh', raw: { parent: 'body', path: 'body-gold' } });
    expect(linkedMeshesWithoutParent(doc)).toEqual([]);
  });
});

describe('what a runtime cannot load is an export error', () => {
  it('deform keys for an image that is no mesh', () => {
    const doc = rig();
    doc.animations[0].preserved.deform = { default: { body: { body: [{ time: 0, vertices: [1, 1] }] } } };
    expect(deformKeysWithoutMesh(doc)).toEqual([{ animation: 'move', skin: 'default', slot: 'body', key: 'body' }]);
    expect(validateForExport(doc, images).errors).toEqual([
      'Animation "move" has deform keys for "body" in slot "body", skin "default", which is no mesh there. Delete those keys in the dopesheet.']);
  });

  it('a linked mesh whose parent mesh is in another slot', () => {
    let doc = rig();
    const { base, body } = ids(doc);
    doc = addLinkedMesh(convertRegionToMesh(doc, base, body, 'body'), base, base, body, 'body', 'body-link', 'gold');
    expect(linkedMeshesWithoutParent(doc)).toEqual([]);
    const broken = { ...doc, skins: doc.skins.map(skin => ({ ...skin, entries: skin.entries.map(entry => entry.key === 'body-link' ? { ...entry, slotId: doc.slots[1].id } : entry) })) };
    expect(linkedMeshesWithoutParent(broken)).toEqual([{ skin: 'default', slot: 'hat', key: 'body-link', parent: 'body' }]);
    expect(validateForExport(broken, images).errors).toEqual([
      'The linked mesh "body-link" in slot "hat", skin "default" has no parent mesh "body" in that slot. Delete it, or link it again.']);
  });

  it('two-color keys on a slot that has no dark color', () => {
    let doc = rig();
    const { body, move } = ids(doc);
    doc = setSlotTwoColorKey(doc, move, body, 0.5, red, blue);
    const broken = { ...doc, slots: doc.slots.map(slot => ({ ...slot, darkColor: null })) };
    expect(validateForExport(broken, images).errors).toEqual([
      'Slot "body" has two-color keys in the animation "move", but its tint black is off. Switch tint black on, or delete those keys.']);
  });
});

describe('a linked mesh stays with its parent', () => {
  it('cannot move to another slot on its own', () => {
    let doc = rig();
    const { base, body, hat } = ids(doc);
    doc = addLinkedMesh(convertRegionToMesh(doc, base, body, 'body'), base, base, body, 'body', 'body-link', 'gold');
    expect(() => moveAttachmentToSlot(doc, body, 'body-link', hat)).toThrow('The linked mesh "body-link" has to stay in the slot of its parent mesh "body".');
  });

  it('moves along when it has the key of its parent in another skin', () => {
    let doc = rig();
    const { base, other, body, hat } = ids(doc);
    doc = addLinkedMesh(convertRegionToMesh(doc, base, body, 'body'), base, other, body, 'body', 'body', 'gold');
    doc = moveAttachmentToSlot(doc, body, 'body', hat);
    expect(doc.skins.map(skin => skin.entries.filter(entry => entry.key === 'body').map(entry => entry.slotId))).toEqual([[hat], [hat]]);
    expect(linkedMeshesWithoutParent(doc)).toEqual([]);
  });
});

describe('color keys and two-color keys of one slot', () => {
  const lightAt = (doc: SkeletonDoc, time: number) => poseAt(doc, doc.animations[0], time).slots[0].color;

  it('the first two-color key takes the color keys of the slot along', () => {
    let doc = rig();
    const { body, move } = ids(doc);
    doc = setSlotColorKey(setSlotColorKey(doc, move, body, 0, red), move, body, 1, green);
    doc = setSlotTwoColorKey(doc, move, body, 2, blue, red);
    expect(doc.animations[0].slots[body].color).toBeUndefined();
    expect(twoColorKeys(doc.animations[0], body).map(key => [key.time, key.light, key.dark])).toEqual([
      [0, red, { r: 0, g: 0, b: 0, a: 1 }], [1, green, { r: 0, g: 0, b: 0, a: 1 }], [2, blue, red]]);
    expect(lightAt(doc, 0.5)).toEqual({ r: 0.5, g: 0.5, b: 0, a: 1 });
    expect(validateForExport(doc, images).warnings).toEqual([]);
  });

  it('shows what a game shows when both are there: the two-color keys alone', () => {
    let doc = rig();
    const { body, move } = ids(doc);
    doc = setSlotTwoColorKey(doc, move, body, 1, blue, red);
    const anim = doc.animations[0];
    doc = { ...doc, animations: [{ ...anim, slots: { [body]: { ...anim.slots[body], color: [{ time: 0, color: green, curve: { type: 'linear' } }] } } }] };
    expect(lightAt(doc, 0.5)).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    expect(lightAt(doc, 1.5)).toEqual(blue);
    expect(validateForExport(doc, images).warnings).toEqual([
      'Slot "body" has color keys and two-color keys in the animation "move". A game shows the two-color keys only; delete the color keys.']);
  });

  it('switching tint black off turns the two-color keys into color keys', () => {
    let doc = rig();
    const { body, move } = ids(doc);
    doc = setSlotTwoColorKey(setSlotTwoColorKey(doc, move, body, 0, red, blue), move, body, 1, green, blue);
    doc = changeSlotSetup(doc, body, { darkColor: null });
    expect(twoColorKeys(doc.animations[0], body)).toEqual([]);
    expect(doc.animations[0].slots[body].color).toEqual([{ time: 0, color: red, curve: { type: 'linear' } }, { time: 1, color: green, curve: { type: 'linear' } }]);
    expect(doc.animations[0].slots[body].preserved).toBeUndefined();
    expect(validateForExport(doc, images).errors).toEqual([]);
    expect(JSON.parse(writeSpineJson(doc)).animations.move.slots.body).toEqual({ color: [{ color: 'ff0000ff' }, { time: 1, color: '00ff00ff' }] });
  });
});

describe('a mesh that is weighted to a bone of another skin', () => {
  it('gets a warning that names the bone and the skin where it is off', () => {
    let doc = rig();
    const { base, other, body } = ids(doc), arm = doc.bones[1].id;
    doc = bindMeshToBone(convertRegionToMesh(doc, base, body, 'body'), base, body, 'body', arm);
    expect(meshesMissingBones(doc)).toEqual([]);
    doc = setMemberSkinRequired(doc, { kind: 'bone', id: arm }, true, other);
    expect(meshesMissingBones(doc)).toEqual([{ skin: 'default', slot: 'body', key: 'body', bone: 'arm' }]);
    expect(validateForExport(doc, images).warnings).toEqual([
      'The mesh "body" in slot "body" is weighted to the bone "arm", which is off in the skin "default". A game draws the mesh wrongly there. Put "arm" in that skin, or take it out of the mesh.']);
  });
});
