import { expect, test } from 'vitest';
import { formatColor } from '../../src/core/color';
import { createBone, createDoc, createRegion, createSkin, createSlot, imageNameOf } from '../../src/core/model';
import { findAttachment, getIndex } from '../../src/core/lookup';
import { buildDoc } from '../helpers/build';

test('createDoc', () => {
  const doc = createDoc();
  expect(doc.bones.map(b => b.name)).toEqual(['root']);
  expect(doc.bones[0].parentId).toBeNull();
  expect(doc.skins.map(s => s.name)).toEqual(['default']);
  expect(doc.fps).toBe(30);
});
test('createBone defaults', () => {
  const b = createBone('arm', 'p1');
  expect(b).toMatchObject({ name: 'arm', parentId: 'p1', x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, shearX: 0, shearY: 0,
    length: 0, transformMode: 'normal', skinRequired: false });
  expect(formatColor(b.color)).toBe('989898ff');
});
test('index', () => {
  const doc = buildDoc({ bones: [['root', null], ['arm', 'root']], slots: [['s', 'arm']] });
  const ix = getIndex(doc);
  expect(ix.boneByName.get('arm')).toBe(1);
  expect(Array.from(ix.parentIndex)).toEqual([-1, 0]);
  expect(ix.slotIndex.get(doc.slots[0].id)).toBe(0);
  expect(getIndex(doc)).toBe(ix);
});
test('findAttachment: skin first, then default; odd keys are safe', () => {
  const doc = buildDoc({ bones: [['root', null]], slots: [['s', 'root']] });
  const s = doc.slots[0];
  const proto = createRegion('__proto__'), ctor = createRegion('constructor');
  doc.skins[0].entries.push({ slotId: s.id, key: '__proto__', attachment: proto }, { slotId: s.id, key: 'constructor', attachment: ctor });
  const red = createSkin('red'); doc.skins.push(red);
  expect(findAttachment(doc, red, s.id, '__proto__')).toBe(proto);
  expect(findAttachment(doc, doc.skins[0], s.id, 'constructor')).toBe(ctor);
  expect(findAttachment(doc, red, s.id, 'toString')).toBeNull();
});
test('imageNameOf', () => {
  expect(imageNameOf('k', createRegion('n', { path: 'p/x' }))).toBe('p/x');
  expect(imageNameOf('k', createRegion('n'))).toBe('n');
  expect(imageNameOf('k', { type: 'preserved', spineType: 'boundingbox', raw: {} })).toBeNull();
  expect(imageNameOf('k', { type: 'preserved', spineType: 'linkedmesh', raw: { path: 'q' } })).toBe('q');
  expect(imageNameOf('k', { type: 'preserved', spineType: 'linkedmesh', raw: {} })).toBe('k');
});
test('createSlot defaults', () => expect(createSlot('s', 'b1')).toMatchObject({ attachmentName: null, darkColor: null, blend: 'normal' }));
