import { expect, test } from 'vitest';
import { DEFAULT_BONE_COLOR } from '../../src/core/color';
import { findAttachment, getIndex } from '../../src/core/lookup';
import {
  createAnimation, createBone, createDoc, createRegion, createSkin, createSlot, imageNameOf, LINEAR, STEPPED, WHITE,
  type MeshAttachment,
} from '../../src/core/model';
import { buildDoc } from '../helpers/build';

// Not in the brief's test block: these pin the behavior the brief states in prose, plus the controller's ruling
// that colors are never shared (factories copy them), and buildDoc's contract.

test('factories give each object its own color, never the shared WHITE / DEFAULT_BONE_COLOR', () => {
  const bone = createBone('b', null), slot = createSlot('s', 'b'), region = createRegion('r');
  expect(bone.color).toEqual(DEFAULT_BONE_COLOR);
  expect(bone.color).not.toBe(DEFAULT_BONE_COLOR);
  expect(slot.color).toEqual(WHITE);
  expect(slot.color).not.toBe(WHITE);
  expect(region.color).toEqual(WHITE);
  expect(region.color).not.toBe(WHITE);
  expect(createSlot('s2', 'b').color).not.toBe(slot.color);
  slot.color.r = 0;
  bone.color.g = 0;
  region.color.a = 0;
  expect(WHITE).toEqual({ r: 1, g: 1, b: 1, a: 1 });
  expect(createSlot('s3', 'b').color.r).toBe(1);
  expect(createBone('b2', null).color.g).toBe(DEFAULT_BONE_COLOR.g);
  expect(createRegion('r2').color.a).toBe(1);
});
test('a color passed in props is copied too', () => {
  const c = { r: 0.25, g: 0.5, b: 0.75, a: 1 };
  expect(createSlot('s', 'b', { color: WHITE }).color).not.toBe(WHITE);
  const slot = createSlot('s', 'b', { color: c, darkColor: c });
  expect(slot.color).toEqual(c);
  expect(slot.color).not.toBe(c);
  expect(slot.darkColor).toEqual(c);
  expect(slot.darkColor).not.toBe(c);
  expect(slot.darkColor).not.toBe(slot.color);
  expect(createBone('b', null, { color: c }).color).not.toBe(c);
  expect(createRegion('r', { color: c }).color).not.toBe(c);
});
test('props override the defaults and the rest stay default', () => {
  expect(createBone('a', 'p', { x: 5, length: 10, transformMode: 'noScale' })).toMatchObject({ x: 5, y: 0, length: 10, transformMode: 'noScale', scaleX: 1 });
  expect(createRegion('r', { width: 10 })).toMatchObject({ type: 'region', name: 'r', width: 10, height: 32, scaleX: 1 });
  expect(createRegion('r')).not.toHaveProperty('path');
  expect(createSlot('s', 'b', { attachmentName: 'x', blend: 'additive' })).toMatchObject({ attachmentName: 'x', blend: 'additive', darkColor: null });
});
test('ids are distinct and the doc, skin and animation start empty', () => {
  const a = createDoc(), b = createDoc();
  expect(a.bones[0].id).not.toBe(b.bones[0].id);
  expect(a).toMatchObject({ slots: [], animations: [], extras: {} });
  expect(a.skins[0]).toMatchObject({ name: 'default', entries: [], preserved: {} });
  expect(createSkin('x').id).not.toBe(createSkin('x').id);
  expect(createAnimation('walk')).toMatchObject({ name: 'walk', bones: {}, slots: {}, preserved: {} });
  expect(createAnimation('walk').drawOrder).toBeUndefined();
});
test('LINEAR and STEPPED are the plain curves and cannot be changed by accident', () => {
  expect(LINEAR).toEqual({ type: 'linear' });
  expect(STEPPED).toEqual({ type: 'stepped' });
  expect(Object.isFrozen(LINEAR)).toBe(true);
  expect(Object.isFrozen(STEPPED)).toBe(true);
});

test('imageNameOf: mesh uses path then name; linkedmesh falls back raw.name then key', () => {
  const mesh: MeshAttachment = { type: 'mesh', name: 'm', color: { ...WHITE }, uvs: [], triangles: [], vertices: { weighted: false, xy: [] }, hull: 0 };
  expect(imageNameOf('k', mesh)).toBe('m');
  expect(imageNameOf('k', { ...mesh, path: 'dir/m' })).toBe('dir/m');
  expect(imageNameOf('k', { type: 'preserved', spineType: 'linkedmesh', raw: { name: 'n2' } })).toBe('n2');
  expect(imageNameOf('k', { type: 'preserved', spineType: 'linkedmesh', raw: { path: 'p', name: 'n2' } })).toBe('p');
  expect(imageNameOf('k', { type: 'preserved', spineType: 'linkedmesh', raw: { path: 5 } })).toBe('k');
  expect(imageNameOf('k', { type: 'preserved', spineType: 'path', raw: { path: 'p' } })).toBeNull();
});

test('getIndex: separate docs get separate indexes; unknown parent counts as no parent; first duplicate name wins', () => {
  const a = buildDoc({ bones: [['root', null], ['x', 'root'], ['x', 'root']] });
  const b = buildDoc({ bones: [['root', null]] });
  expect(getIndex(a)).not.toBe(getIndex(b));
  expect(getIndex(a).boneByName.get('x')).toBe(1);
  expect(getIndex(a).skinByName.get('default')).toBe(0);
  const c = createDoc();
  c.bones.push(createBone('lost', 'nope'));
  expect(Array.from(getIndex(c).parentIndex)).toEqual([-1, -1]);
  expect(getIndex(c).boneIndex.get(c.bones[1].id)).toBe(1);
});

test('findAttachment: per slot, skin overrides default, default is the fallback, null when nowhere', () => {
  const doc = buildDoc({
    bones: [['root', null]], slots: [['a', 'root'], ['b', 'root']],
    regions: [['a', 'img', { width: 1 }], ['b', 'img', { width: 2 }]],
  });
  const [a, b] = doc.slots;
  const red = createSkin('red'); doc.skins.push(red);
  const redImg = createRegion('img', { width: 9 });
  red.entries.push({ slotId: a.id, key: 'img', attachment: redImg });
  expect(findAttachment(doc, red, a.id, 'img')).toBe(redImg);
  expect(findAttachment(doc, red, b.id, 'img')).toMatchObject({ width: 2 });
  expect(findAttachment(doc, doc.skins[0], a.id, 'img')).toMatchObject({ width: 1 });
  expect(findAttachment(doc, doc.skins[0], a.id, 'other')).toBeNull();
  expect(findAttachment(doc, red, 'no-such-slot', 'img')).toBeNull();
});
test('findAttachment on a doc with no skins at all returns null', () => {
  const doc = createDoc();
  doc.skins = [];
  expect(findAttachment(doc, createSkin('s'), doc.bones[0].id, 'x')).toBeNull();
});

test('buildDoc replaces the bones, keeps the default skin and puts regions into it', () => {
  const doc = buildDoc({
    bones: [['hip', null], ['leg', 'hip', { length: 7 }]],
    slots: [['s', 'leg', { attachmentName: 'img' }]],
    regions: [['s', 'img', { x: 3 }]],
  });
  expect(doc.bones.map(x => x.name)).toEqual(['hip', 'leg']);
  expect(doc.bones[1]).toMatchObject({ parentId: doc.bones[0].id, length: 7 });
  expect(doc.slots[0]).toMatchObject({ name: 's', boneId: doc.bones[1].id, attachmentName: 'img' });
  expect(doc.skins.map(s => s.name)).toEqual(['default']);
  expect(doc.skins[0].entries).toHaveLength(1);
  expect(doc.skins[0].entries[0]).toMatchObject({ slotId: doc.slots[0].id, key: 'img', attachment: { type: 'region', name: 'img', x: 3 } });
  expect(doc.fps).toBe(30);
});
test('buildDoc rejects names it cannot resolve', () => {
  expect(() => buildDoc({ bones: [['a', 'missing']] })).toThrow("unknown parent bone 'missing'");
  expect(() => buildDoc({ bones: [['a', null]], slots: [['s', 'nope']] })).toThrow("unknown bone 'nope'");
  expect(() => buildDoc({ bones: [['a', null]], regions: [['nope', 'img']] })).toThrow("unknown slot 'nope'");
});
