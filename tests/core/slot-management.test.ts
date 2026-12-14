import { expect, test } from 'vitest';
import { attachmentRemovalDependencies, duplicateSlot, removeAttachment, removeSlot, renameAttachment, renameSlot, slotRemovalDependencies } from '../../src/core/slot-management';
import { addImageSlot, addRegionToSlot } from '../../src/core/edit-attachments';
import { setDrawOrderKey, setSlotAttachmentKey } from '../../src/core/edit-animation';
import { convertRegionToMesh } from '../../src/core/edit-mesh';
import { addLinkedMesh, resolveRenderableAttachment } from '../../src/core/linked-mesh';
import { setDeformKey } from '../../src/core/deform';
import { addPathConstraint, addPathSlot } from '../../src/core/path-constraint';
import { addPolygonSlot } from '../../src/core/polygon-attachment';
import { createAnimation, createBone, createDoc, createSkin, type SkeletonDoc } from '../../src/core/model';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

/** body (mesh with an alias linked mesh, an 'alt' region), a clipping slot, a path slot driving 'arm', one animation. */
function fixture() {
  let doc = createDoc();
  const root = doc.bones[0], arm = createBone('arm', root.id);
  doc.bones.push(arm);
  doc = addImageSlot(doc, root.id, 'body', 20, 20);
  const bodySlot = doc.slots[0];
  doc = addRegionToSlot(doc, doc.skins[0].id, bodySlot.id, 'alt', 20, 20);
  doc = convertRegionToMesh(doc, doc.skins[0].id, bodySlot.id, 'body');
  doc = addLinkedMesh(doc, doc.skins[0].id, doc.skins[0].id, bodySlot.id, 'body', 'alias', 'gold');
  doc = addPolygonSlot(doc, root.id, 'clipping');
  doc = addPathSlot(doc, root.id);
  const pathSlot = doc.slots[2];
  doc = addPathConstraint(doc, [arm.id], pathSlot.id);
  const clipSlot = doc.slots[1];
  const outfit = createSkin('outfit');
  outfit.entries = [{ slotId: bodySlot.id, key: 'body', attachment: doc.skins[0].entries.find(e => e.key === 'body')!.attachment }];
  doc.skins.push(outfit);
  const anim = createAnimation('wave'); doc.animations.push(anim);
  doc = setSlotAttachmentKey(doc, anim.id, bodySlot.id, 0, 'alt');
  doc = setDrawOrderKey(doc, anim.id, 0.5, [pathSlot.id, clipSlot.id, bodySlot.id]);
  doc = setDeformKey(doc, anim.id, doc.skins[0].id, bodySlot.id, 'body', 0, [0, 0, 0, 0, 0, 0, 0, 0]);
  doc = setDeformKey(doc, anim.id, doc.skins[0].id, bodySlot.id, 'body', 1, [4, 2, 0, 0, 0, 0, 0, 0]);
  doc.animations[0].preserved.ffd = { default: { body: { body: [{ time: 2, vertices: [1, 2] }] } } };
  const clip = doc.skins[0].entries.find(e => e.slotId === clipSlot.id)!;
  if (clip.attachment.type !== 'preserved') throw new Error('Expected clipping.');
  clip.attachment.raw.end = 'path';
  return { doc, root, arm, bodySlot, clipSlot, pathSlot, outfit: doc.skins[1] };
}

const deform = (doc: SkeletonDoc, skin: string, slot: string, key: string) => (doc.animations[0].preserved.deform as any)?.[skin]?.[slot]?.[key];

test('duplicating one slot copies its skins, keys, draw order and deform data independently', () => {
  const { doc, bodySlot, root } = fixture(), original = JSON.stringify(doc);
  const { doc: copied, slot } = duplicateSlot(doc, bodySlot.id);
  expect(copied.slots.map(item => item.name)).toEqual(['body', 'body copy', 'clipping', 'path']);
  expect(slot.boneId).toBe(root.id);
  expect(slot.id).not.toBe(bodySlot.id);
  expect(copied.skins.map(skin => skin.entries.filter(entry => entry.slotId === slot.id).map(entry => entry.key)))
    .toEqual([['body', 'alt', 'alias'], ['body']]);
  expect(copied.animations[0].slots[slot.id]).toEqual(copied.animations[0].slots[bodySlot.id]);
  expect(copied.animations[0].slots[slot.id]).not.toBe(copied.animations[0].slots[bodySlot.id]);
  expect(copied.animations[0].drawOrder![0].order).toEqual([doc.slots[2].id, doc.slots[1].id, bodySlot.id, slot.id]);
  expect(deform(copied, 'default', slot.name, 'body')).toEqual(deform(doc, 'default', bodySlot.name, 'body'));
  expect(deform(copied, 'default', slot.name, 'body')).not.toBe(deform(copied, 'default', bodySlot.name, 'body'));
  expect((copied.animations[0].preserved.ffd as any).default[slot.name].body).toEqual((doc.animations[0].preserved.ffd as any).default.body.body);
  const sourceMesh = copied.skins[0].entries.find(entry => entry.slotId === bodySlot.id && entry.key === 'body')!.attachment;
  const copyMesh = copied.skins[0].entries.find(entry => entry.slotId === slot.id && entry.key === 'body')!.attachment;
  expect(copyMesh).toEqual(sourceMesh);
  expect(copyMesh).not.toBe(sourceMesh);
  expect(resolveRenderableAttachment(copied, copied.skins[0], slot.id, 'alias')).not.toBeNull();
  expect(JSON.stringify(doc)).toBe(original);
  expect(() => readSpineJson(writeSpineJson(copied))).not.toThrow();
  expect(duplicateSlot(copied, bodySlot.id).slot.name).toBe('body copy 2');
});

test('duplicating a slot preserves special names and redirects a clipping end on itself', () => {
  let { doc, bodySlot, clipSlot } = fixture();
  doc = renameSlot(doc, bodySlot.id, '__proto__');
  const first = duplicateSlot(doc, bodySlot.id);
  expect(Object.hasOwn((first.doc.animations[0].preserved.deform as any).default, first.slot.name)).toBe(true);
  expect(Object.hasOwn((first.doc.animations[0].preserved.ffd as any).default, first.slot.name)).toBe(true);
  doc = renameSlot(doc, clipSlot.id, 'clip');
  const source = doc.skins[0].entries.find(entry => entry.slotId === clipSlot.id)!.attachment;
  if (source.type !== 'preserved') throw new Error('Expected clipping.');
  source.raw.end = 'clip';
  const second = duplicateSlot(doc, clipSlot.id);
  const copy = second.doc.skins[0].entries.find(entry => entry.slotId === second.slot.id)!.attachment;
  expect(copy.type === 'preserved' && copy.raw.end).toBe(second.slot.name);
  expect(source.raw.end).toBe('clip');
});

test('renaming a slot updates every by-name reference without touching the original', () => {
  const { doc, pathSlot, bodySlot, clipSlot } = fixture(), original = JSON.stringify(doc);
  const renamed = renameSlot(doc, pathSlot.id, '  rail  ');
  expect(renamed.slots.find(s => s.id === pathSlot.id)?.name).toBe('rail');
  expect((renamed.extras.path![0] as any).target).toBe('rail');
  const clip = renamed.skins[0].entries.find(e => e.slotId === clipSlot.id)!.attachment;
  expect(clip.type === 'preserved' && clip.raw.end).toBe('rail');
  const body = renameSlot(doc, bodySlot.id, 'torso');
  expect(deform(body, 'default', 'torso', 'body')).toHaveLength(2);
  expect(deform(body, 'default', 'body', 'body')).toBeUndefined();
  expect((body.animations[0].preserved.ffd as any).default.torso.body[0].vertices).toEqual([1, 2]);
  expect(body.animations[0].slots[bodySlot.id]).toBe(doc.animations[0].slots[bodySlot.id]);
  expect(JSON.stringify(doc)).toBe(original);
  const exported = JSON.parse(writeSpineJson(body));
  expect(exported.slots[0].name).toBe('torso'); expect(exported.animations.wave.deform.default.torso.body).toHaveLength(2);
  const reopened = readSpineJson(writeSpineJson(renamed)).doc;
  expect(reopened.slots.map(s => s.name)).toContain('rail');
});

test('slot names must be unique and non-empty; renaming to the same name is a no-op', () => {
  const { doc, bodySlot, clipSlot } = fixture();
  expect(() => renameSlot(doc, bodySlot.id, '   ')).toThrow('cannot be empty');
  expect(() => renameSlot(doc, bodySlot.id, 'clipping')).toThrow('already exists');
  expect(renameSlot(doc, bodySlot.id, 'body')).toBe(doc);
  expect(() => renameSlot(doc, 'missing', 'x')).toThrow('no longer exists');
  expect(clipSlot.name).toBe('clipping');
});

test('deleting a slot removes its attachments, timelines, deform data and draw-order entries', () => {
  const { doc, bodySlot, clipSlot, pathSlot } = fixture(), original = JSON.stringify(doc);
  // The clipping slot ends at 'path', which is followed by a path constraint: deleting 'clipping' alone is fine.
  const removed = removeSlot(doc, clipSlot.id);
  expect(removed.slots.map(s => s.name)).toEqual(['body', 'path']);
  expect(removed.skins[0].entries.some(e => e.slotId === clipSlot.id)).toBe(false);
  expect(removed.animations[0].drawOrder![0].order).toEqual([pathSlot.id, bodySlot.id]);
  const gone = removeSlot(doc, bodySlot.id);
  expect(gone.skins.every(skin => skin.entries.every(e => e.slotId !== bodySlot.id))).toBe(true);
  expect(gone.animations[0].slots[bodySlot.id]).toBeUndefined();
  expect(gone.animations[0].preserved.deform).toBeUndefined(); expect(gone.animations[0].preserved.ffd).toBeUndefined();
  expect(gone.animations[0].preserved.events).toBeUndefined();
  expect(JSON.stringify(doc)).toBe(original);
  expect(() => readSpineJson(writeSpineJson(gone))).not.toThrow();
  expect(() => readSpineJson(writeSpineJson(removed))).not.toThrow();
});

test('a draw-order key that becomes the setup order collapses to null', () => {
  const { doc, bodySlot, clipSlot, pathSlot } = fixture();
  const keyed = setDrawOrderKey(doc, doc.animations[0].id, 0.5, [bodySlot.id, pathSlot.id, clipSlot.id]);
  const removed = removeSlot(keyed, clipSlot.id);
  expect(removed.animations[0].drawOrder).toEqual([{ time: 0.5, order: null }]);
});

test('a slot that a path constraint follows or a clipping ends at cannot be deleted', () => {
  const { doc, pathSlot } = fixture();
  const deps = slotRemovalDependencies(doc, [pathSlot.id]);
  expect(deps).toHaveLength(2);
  expect(deps[0]).toContain('Path constraint'); expect(deps[1]).toContain('Clipping');
  expect(() => removeSlot(doc, pathSlot.id)).toThrow('Path constraint');
  expect(slotRemovalDependencies(doc, [pathSlot.id, doc.slots[1].id])).toHaveLength(1);
});

test('renaming an attachment follows every skin, the setup slot, animation keys, linked meshes and deform keys', () => {
  const { doc, bodySlot, outfit } = fixture(), original = JSON.stringify(doc);
  const renamed = renameAttachment(doc, bodySlot.id, 'body', 'shell');
  expect(renamed.skins[0].entries.some(e => e.key === 'shell')).toBe(true);
  expect(renamed.skins[1].entries.some(e => e.key === 'shell')).toBe(true);
  expect(renamed.skins.flatMap(s => s.entries).some(e => e.key === 'body')).toBe(false);
  expect(renamed.slots[0].attachmentName).toBe('shell');
  const alias = renamed.skins[0].entries.find(e => e.key === 'alias')!.attachment;
  expect(alias.type === 'preserved' && alias.raw.parent).toBe('shell');
  expect(deform(renamed, 'default', 'body', 'shell')).toHaveLength(2);
  expect(deform(renamed, 'default', 'body', 'body')).toBeUndefined();
  expect((renamed.animations[0].preserved.ffd as any).default.body.shell).toHaveLength(1);
  const resolved = resolveRenderableAttachment(renamed, renamed.skins[0], bodySlot.id, 'alias')!;
  expect(resolved.deformKey).toBe('shell'); expect(resolved.image).toBe('gold');
  expect(outfit.entries[0].key).toBe('body');
  expect(JSON.stringify(doc)).toBe(original);
  const roundtrip = readSpineJson(writeSpineJson(renamed)).doc;
  expect(roundtrip.slots[0].attachmentName).toBe('shell');
});

test('renaming a key keeps animation attachment keys and an image-less linked mesh drawing the same image', () => {
  let { doc, bodySlot } = fixture();
  doc = addLinkedMesh(doc, doc.skins[0].id, doc.skins[0].id, bodySlot.id, 'body', 'plain', 'x');
  const entry = doc.skins[0].entries.find(e => e.key === 'plain')!;
  if (entry.attachment.type !== 'preserved') throw new Error('Expected linked mesh.');
  delete entry.attachment.raw.path;
  expect(resolveRenderableAttachment(doc, doc.skins[0], bodySlot.id, 'plain')!.image).toBe('plain');
  const renamed = renameAttachment(doc, bodySlot.id, 'plain', 'renamed');
  expect(resolveRenderableAttachment(renamed, renamed.skins[0], bodySlot.id, 'renamed')!.image).toBe('plain');
  const keyed = renameAttachment(doc, bodySlot.id, 'alt', 'spare');
  expect(keyed.animations[0].slots[bodySlot.id].attachment).toEqual([{ time: 0, name: 'spare' }]);
});

test('attachment names must be unique in the slot, non-empty, and existing', () => {
  const { doc, bodySlot, clipSlot } = fixture();
  expect(() => renameAttachment(doc, bodySlot.id, 'body', 'alt')).toThrow('already exists');
  expect(() => renameAttachment(doc, bodySlot.id, 'body', ' ')).toThrow('cannot be empty');
  expect(() => renameAttachment(doc, bodySlot.id, 'nope', 'x')).toThrow('no longer exists');
  expect(renameAttachment(doc, bodySlot.id, 'body', 'body')).toBe(doc);
  // The same key in a different slot does not clash.
  expect(() => renameAttachment(doc, clipSlot.id, 'clipping', 'body')).not.toThrow();
});

test('deleting an attachment is blocked by linked meshes and by animation keys that would dangle', () => {
  const { doc, bodySlot, outfit } = fixture();
  const skinId = doc.skins[0].id;
  expect(attachmentRemovalDependencies(doc, skinId, bodySlot.id, 'body')[0]).toContain('Linked mesh "alias"');
  expect(() => removeAttachment(doc, skinId, bodySlot.id, 'body')).toThrow('Linked mesh');
  expect(attachmentRemovalDependencies(doc, skinId, bodySlot.id, 'alt')[0]).toContain('Animation "wave"');
  expect(() => removeAttachment(doc, skinId, bodySlot.id, 'alt')).toThrow('Animation "wave"');
  // The override skin's copy of 'body' is not a parent of anything and the default still defines the key.
  const removed = removeAttachment(doc, outfit.id, bodySlot.id, 'body');
  expect(removed.skins[1].entries).toHaveLength(0);
  expect(removed.skins[0]).toBe(doc.skins[0]);
  expect(removed.slots[0].attachmentName).toBe('body');
});

test('deleting an unreferenced attachment clears the setup attachment, its deform keys, and exports cleanly', () => {
  let { doc, bodySlot } = fixture();
  const skinId = doc.skins[0].id;
  doc = { ...doc, animations: [{ ...doc.animations[0], slots: {} }] };
  doc = removeAttachment(doc, skinId, bodySlot.id, 'alias');
  doc = { ...doc, slots: doc.slots.map(s => s.id === bodySlot.id ? { ...s, attachmentName: 'alt' } : s) };
  const removed = removeAttachment(doc, skinId, bodySlot.id, 'alt');
  expect(removed.slots[0].attachmentName).toBeNull();
  const noMesh = removeAttachment(removed, skinId, bodySlot.id, 'body');
  expect(deform(noMesh, 'default', 'body', 'body')).toBeUndefined();
  expect(noMesh.animations[0].preserved.deform).toBeUndefined(); expect(noMesh.animations[0].preserved.ffd).toBeUndefined();
  expect(() => readSpineJson(writeSpineJson(noMesh))).not.toThrow();
  expect(() => removeAttachment(doc, 'missing', bodySlot.id, 'alt')).toThrow('Skin no longer exists');
});

test('slot, attachment and skin names that shadow Object properties are handled as plain keys', () => {
  let { doc, bodySlot } = fixture();
  doc = renameSlot(doc, bodySlot.id, '__proto__');
  expect(Object.hasOwn((doc.animations[0].preserved.deform as any).default, '__proto__')).toBe(true);
  doc = renameAttachment(doc, bodySlot.id, 'alt', 'constructor');
  expect(doc.skins[0].entries.some(e => e.key === 'constructor')).toBe(true);
  const gone = removeSlot(doc, bodySlot.id);
  expect(gone.animations[0].preserved.deform).toBeUndefined();
});
