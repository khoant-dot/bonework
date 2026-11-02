import { expect, test } from 'vitest';
import { duplicateSkin, isDefaultSkin, removeSkin, renameSkin, skinDeletionDependencies, suggestSkinCopyName } from '../../src/core/skin-management';
import { createAnimation, createBone, createDoc, createSkin, type SkeletonDoc } from '../../src/core/model';
import { addImageSlot } from '../../src/core/edit-attachments';
import { convertRegionToMesh } from '../../src/core/edit-mesh';
import { addLinkedMesh, resolveRenderableAttachment } from '../../src/core/linked-mesh';
import { setDeformKey, deformAt } from '../../src/core/deform';
import { activeBoneFlags } from '../../src/core/skin-activation';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { readSpineJson } from '../../src/io/spine-json/read';

function fixture(sourceName = 'outfit') {
  let doc = createDoc();
  doc = addImageSlot(doc, doc.bones[0].id, 'quad', 20, 20);
  doc = convertRegionToMesh(doc, doc.skins[0].id, doc.slots[0].id, 'quad');
  const source = createSkin(sourceName), sibling = createSkin('blue');
  source.entries = doc.skins[0].entries; doc.skins[0] = { ...doc.skins[0], entries: [] };
  source.preserved = { bones: ['ornament'], ik: ['reach'], custom: { tags: ['costume'] } };
  doc.bones.push(createBone('ornament', doc.bones[0].id, { skinRequired: true }));
  doc.skins.push(source, sibling);
  const slot = doc.slots[0], anim = createAnimation('wave'); doc.animations.push(anim);
  doc = addLinkedMesh(doc, source.id, source.id, slot.id, 'quad', 'alias', 'gold');
  doc = addLinkedMesh(doc, source.id, sibling.id, slot.id, 'quad', 'quad', 'blue');
  doc = setDeformKey(doc, anim.id, source.id, slot.id, 'quad', 0, [0, 0, 0, 0, 0, 0, 0, 0]);
  doc = setDeformKey(doc, anim.id, source.id, slot.id, 'quad', 1, [10, 4, 0, 0, 0, 0, 0, 0]);
  const current = doc.animations[0];
  current.preserved.ffd = Object.fromEntries([[sourceName, { quad: { quad: [{ time: 2, vertices: [1, 2], custom: true }] } }]]);
  current.preserved.events = [{ time: .5, name: 'spark' }];
  return { doc, sourceId: source.id, siblingId: sibling.id, slotId: slot.id };
}

const deformation = (doc: SkeletonDoc, skinName: string) => (doc.animations[0].preserved.deform as any)[skinName].quad.quad;

test('renaming skin retains ID and updates linked mesh sources, deform and legacy FFD without changing animation', () => {
  const { doc, sourceId, siblingId, slotId } = fixture(), original = JSON.stringify(doc);
  const renamed = renameSkin(doc, sourceId, '  outfit/gold  ');
  expect(renamed.skins[1]).toMatchObject({ id: sourceId, name: 'outfit/gold' });
  expect(deformation(renamed, 'outfit/gold')).toEqual(deformation(doc, 'outfit'));
  expect(Object.hasOwn(renamed.animations[0].preserved.deform!, 'outfit')).toBe(false);
  expect((renamed.animations[0].preserved.ffd as any)['outfit/gold'].quad.quad[0].custom).toBe(true);
  for (const skin of renamed.skins.slice(1)) {
    const resolved = resolveRenderableAttachment(renamed, skin, slotId, skin.id === sourceId ? 'alias' : 'quad')!;
    expect(resolved.deformSkin).toBe('outfit/gold');
    if (resolved.attachment.type !== 'mesh') throw new Error('Expected mesh.');
    expect(deformAt(renamed.animations[0], resolved.deformSkin, 'quad', resolved.deformKey, resolved.attachment, .5)[0]).toBeCloseTo(5);
  }
  const exported = JSON.parse(writeSpineJson(renamed));
  expect(exported.skins.find((skin: any) => skin.name === 'blue').attachments.quad.quad.skin).toBe('outfit/gold');
  const roundtrip = readSpineJson(JSON.stringify(exported)).doc;
  expect(resolveRenderableAttachment(roundtrip, roundtrip.skins.find(s => s.name === 'blue')!, roundtrip.slots[0].id, 'quad')?.deformSkin).toBe('outfit/gold');
  expect(renamed.skins.some(s => s.id === siblingId)).toBe(true);
  expect(JSON.stringify(doc)).toBe(original);
});

test('duplicating skin deep-copies geometry, membership and keys while internal links target the new skin', () => {
  const { doc, sourceId, slotId } = fixture(), original = JSON.stringify(doc);
  const result = duplicateSkin(doc, sourceId);
  expect(result.skin.name).toBe('outfit copy'); expect(result.skin.id).not.toBe(sourceId);
  expect(activeBoneFlags(result.doc, result.skin)).toEqual(activeBoneFlags(doc, doc.skins[1]));
  const resolved = resolveRenderableAttachment(result.doc, result.skin, slotId, 'alias')!;
  expect(resolved.deformSkin).toBe('outfit copy'); expect(resolved.deformKey).toBe('quad');
  expect(deformation(result.doc, 'outfit copy')).toEqual(deformation(doc, 'outfit'));
  expect(deformation(result.doc, 'outfit copy')).not.toBe(deformation(doc, 'outfit'));
  expect(result.skin.preserved.custom).not.toBe(doc.skins[1].preserved.custom);
  const copiedMesh = result.skin.entries[0].attachment;
  if (copiedMesh.type !== 'mesh' || copiedMesh.vertices.weighted) throw new Error('Expected unweighted mesh.');
  copiedMesh.vertices.xy[0] = 123;
  deformation(result.doc, result.skin.name)[1].vertices[0] = 100;
  (result.skin.preserved.bones as string[]).push('other');
  expect(JSON.stringify(doc)).toBe(original);
});

test('copy without keys omits both deform formats and external linked meshes retain their source', () => {
  const { doc, siblingId, sourceId, slotId } = fixture();
  const copy = duplicateSkin(doc, sourceId, 'plain', false);
  expect(copy.doc.animations).toBe(doc.animations);
  expect(Object.hasOwn(copy.doc.animations[0].preserved.deform!, 'plain')).toBe(false);
  expect(Object.hasOwn(copy.doc.animations[0].preserved.ffd!, 'plain')).toBe(false);
  const externalCopy = duplicateSkin(doc, siblingId);
  expect(resolveRenderableAttachment(externalCopy.doc, externalCopy.skin, slotId, 'quad')?.deformSkin).toBe('outfit');
});

test('default skin is protected but its copy rewires implicit internal mesh links', () => {
  let doc = createDoc();
  doc = addImageSlot(doc, doc.bones[0].id, 'quad', 20, 20);
  doc = convertRegionToMesh(doc, doc.skins[0].id, doc.slots[0].id, 'quad');
  doc = addLinkedMesh(doc, doc.skins[0].id, doc.skins[0].id, doc.slots[0].id, 'quad', 'alias', 'gold');
  expect(isDefaultSkin(doc, doc.skins[0])).toBe(true);
  expect(() => renameSkin(doc, doc.skins[0].id, 'other')).toThrow('cannot be renamed');
  expect(() => removeSkin(doc, doc.skins[0].id)).toThrow('cannot be deleted');
  const copied = duplicateSkin(doc, doc.skins[0].id);
  expect(resolveRenderableAttachment(copied.doc, copied.skin, doc.slots[0].id, 'alias')?.deformSkin).toBe(copied.skin.name);
  expect(copied.doc.skins[0]).toBe(doc.skins[0]);
});

test('source deletion is blocked by linked meshes, then removes only its own skin/timelines', () => {
  const { doc, sourceId, siblingId } = fixture(), original = JSON.stringify(doc);
  expect(skinDeletionDependencies(doc, sourceId)).toEqual([{ skinName: 'blue', slotName: 'quad', key: 'quad' }]);
  expect(() => removeSkin(doc, sourceId)).toThrow('blue');
  expect(JSON.stringify(doc)).toBe(original);
  const withoutDependent = removeSkin(doc, siblingId);
  const removed = removeSkin(withoutDependent, sourceId);
  expect(removed.skins).toHaveLength(1); expect(removed.bones).toBe(doc.bones); expect(removed.slots).toBe(doc.slots);
  expect(removed.animations[0].preserved).toEqual({ events: [{ time: .5, name: 'spark' }] });
  const exported = JSON.parse(writeSpineJson(removed));
  expect(exported.animations.wave.deform).toBeUndefined(); expect(exported.animations.wave.ffd).toBeUndefined();
});

test('skin names that shadow Object properties survive rename, copy, deletion and export', () => {
  const { doc, sourceId, siblingId } = fixture('__proto__');
  const renamed = renameSkin(doc, sourceId, 'constructor');
  expect(Object.hasOwn(renamed.animations[0].preserved.deform!, 'constructor')).toBe(true);
  const result = duplicateSkin(renamed, sourceId, '__proto__');
  expect(Object.hasOwn(result.doc.animations[0].preserved.deform!, '__proto__')).toBe(true);
  const exported = JSON.parse(writeSpineJson(result.doc));
  expect(exported.animations.wave.deform.__proto__.quad.quad).toHaveLength(2);
  const removed = removeSkin(removeSkin(result.doc, siblingId), sourceId);
  expect(Object.hasOwn(removed.animations[0].preserved.deform!, '__proto__')).toBe(true);
  expect(Object.hasOwn(removed.animations[0].preserved.deform!, 'constructor')).toBe(false);
  expect(({} as any).quad).toBeUndefined();
});

test('name validation and orphan timeline collisions reject atomically', () => {
  const { doc, sourceId } = fixture();
  const original = JSON.stringify(doc);
  expect(renameSkin(doc, sourceId, 'outfit')).toBe(doc);
  expect(() => renameSkin(doc, sourceId, '  ')).toThrow('empty');
  expect(() => duplicateSkin(doc, sourceId, 'blue')).toThrow('already exists');
  const first = duplicateSkin(doc, sourceId), second = duplicateSkin(first.doc, sourceId);
  expect(second.skin.name).toBe('outfit copy 2');
  expect(suggestSkinCopyName(second.doc.skins, 'outfit')).toBe('outfit copy 3');
  (doc.animations[0].preserved.deform as any).orphan = { quad: { quad: [] } };
  expect(() => renameSkin(doc, sourceId, 'orphan')).toThrow('already contains deform');
  expect(() => duplicateSkin(doc, sourceId, 'orphan', false)).toThrow('already contains deform');
  delete (doc.animations[0].preserved.deform as any).orphan;
  expect(JSON.stringify(doc)).toBe(original);
});
