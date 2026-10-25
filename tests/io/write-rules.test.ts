import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { WHITE } from '../../src/core/color';
import { createAnimation, createDoc, createSkin, createSlot, LINEAR, type MeshAttachment, type SkeletonDoc } from '../../src/core/model';
import { sha1Base64 } from '../../src/io/sha1';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { buildDoc } from '../helpers/build';
const fx = (n: string) => readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8');
const written = (doc: SkeletonDoc) => JSON.parse(writeSpineJson(doc));
const triangle = (vertices: MeshAttachment['vertices']): MeshAttachment =>
  ({ type: 'mesh', name: 'm', color: { ...WHITE }, uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], hull: 3, vertices });

const trio = () => buildDoc({
  bones: [['root', null], ['a', 'root'], ['b', 'root']],
  slots: [['s0', 'root'], ['s1', 'a'], ['s2', 'b']],
});

test('field order: root keys, skeleton keys, animation sections', () => {
  const out = written(readSpineJson(fx('mini-38.json')).doc);
  expect(Object.keys(out)).toEqual(['skeleton', 'bones', 'slots', 'ik', 'skins', 'events', 'animations']);
  expect(Object.keys(out.skeleton)).toEqual(['hash', 'spine', 'x', 'y', 'width', 'height', 'fps', 'images']);
  expect(Object.keys(out.animations.idle)).toEqual(['slots', 'bones', 'drawOrder', 'deform', 'events']);
  expect(Object.keys(out.skins[0])).toEqual(['name', 'attachments']);
  expect(Object.keys(out.skins[1])).toEqual(['name', 'attachments', 'bones']);
});
test('the hash is the SHA-1 of the text without it; the box comes from the setup pose', () => {
  const doc = buildDoc({
    bones: [['root', null, { x: 10, y: 20 }]], slots: [['s', 'root', { attachmentName: 'r' }]],
    regions: [['s', 'r', { width: 64, height: 32 }]],
  });
  const text = writeSpineJson(doc);
  const hash: string = JSON.parse(text).skeleton.hash;
  const withoutHash = text.replace(`"hash":"${hash}",`, '');
  expect(withoutHash).not.toBe(text);
  expect(sha1Base64(withoutHash)).toBe(hash);
  expect(JSON.parse(text).skeleton).toMatchObject({ x: -22, y: 4, width: 64, height: 32, fps: 30 });
});
test('a new document writes a root bone and an empty default skin', () => {
  const out = written(createDoc());
  expect(out.bones).toEqual([{ name: 'root' }]);
  expect(out.slots).toEqual([]);
  expect(out.skins).toEqual([{ name: 'default', attachments: {} }]);
  expect(out.animations).toEqual({});
  expect(out.skeleton).toMatchObject({ x: 0, y: 0, width: 0, height: 0, fps: 30 });
});
test('defaults are left out after rounding, every number is rounded', () => {
  const doc = buildDoc({
    bones: [['root', null, { x: 1e-7, scaleX: 1.0000001, rotation: 1.23456789, length: 2 / 3, shearY: -1e-9 }]],
    slots: [['s', 'root']],
    regions: [['s', 'r', { width: 10.1234567, x: -1e-9, scaleY: 0.99999999 }]],
  });
  const out = written(doc);
  expect(out.bones[0]).toEqual({ name: 'root', length: 0.666667, rotation: 1.234568 });
  expect(out.skins[0].attachments.s.r).toEqual({ width: 10.123457, height: 32 });
});
test('curves, times, uvs and vertices are rounded', () => {
  const doc = buildDoc({ bones: [['root', null]], slots: [['s', 'root']] });
  const mesh = triangle({ weighted: false, xy: [0.1 + 0.2, 0, 1, 0, 1, 1.0000004] });
  mesh.uvs = [1 / 3, 0, 1, 0, 1, 2 / 3];
  doc.skins[0].entries.push({ slotId: doc.slots[0].id, key: 'm', attachment: mesh });
  const anim = createAnimation('go');
  anim.bones[doc.bones[0].id] = {
    rotate: [
      { time: 0.1 + 0.2, angle: -0, curve: { type: 'bezier', cx1: 1 / 3, cy1: 1e-9, cx2: 1, cy2: 0.9999999 } },
      { time: 1, angle: 10, curve: LINEAR },
    ],
  };
  doc.animations.push(anim);
  const out = written(doc);
  expect(out.skins[0].attachments.s.m).toMatchObject({ uvs: [0.333333, 0, 1, 0, 1, 0.666667], vertices: [0.3, 0, 1, 0, 1, 1] });
  expect(out.animations.go.bones.root.rotate).toEqual([{ time: 0.3, curve: 0.333333 }, { time: 1, angle: 10 }]);
});
test('weighted vertices use the bone order of the document', () => {
  const doc = trio();
  const [root, a, b] = doc.bones;
  const mesh = triangle({
    weighted: true,
    influences: [
      { boneIds: [a.id, b.id], xs: [1, 2], ys: [3, 4], weights: [0.25, 0.75] },
      { boneIds: [root.id], xs: [0], ys: [0], weights: [1] },
      { boneIds: [b.id], xs: [5], ys: [6], weights: [1] },
    ],
  });
  doc.skins[0].entries.push({ slotId: doc.slots[0].id, key: 'm', attachment: mesh });
  expect(written(doc).skins[0].attachments.s0.m.vertices).toEqual([2, 1, 1, 3, 0.25, 2, 2, 4, 0.75, 1, 0, 0, 0, 1, 1, 2, 5, 6, 1]);
  const swapped = { ...doc, bones: [root, b, a] };
  expect(written(swapped).skins[0].attachments.s0.m.vertices).toEqual([2, 2, 1, 3, 0.25, 1, 2, 4, 0.75, 1, 0, 0, 0, 1, 1, 1, 5, 6, 1]);
});
test('attachments are grouped by slot in slot order, each slot in entry order', () => {
  const doc = trio();
  const point = (x: number) => ({ type: 'preserved' as const, spineType: 'point', raw: { type: 'point', x } });
  doc.skins[0].entries.push(
    { slotId: doc.slots[2].id, key: 'z', attachment: point(0) },
    { slotId: doc.slots[0].id, key: 'y', attachment: point(1) },
    { slotId: doc.slots[2].id, key: 'a', attachment: point(2) });
  const attachments = written(doc).skins[0].attachments;
  expect(Object.keys(attachments)).toEqual(['s0', 's2']);
  expect(Object.keys(attachments.s2)).toEqual(['z', 'a']);
  expect(attachments.s0.y).toEqual({ type: 'point', x: 1 });
});
test('empty timelines and an empty draw order are not written', () => {
  const doc = trio();
  const anim = createAnimation('idle');
  anim.bones[doc.bones[1].id] = { rotate: [], translate: [] };
  anim.slots[doc.slots[0].id] = { attachment: [], color: [] };
  anim.drawOrder = [];
  doc.animations.push(anim, createAnimation('none'));
  expect(written(doc).animations).toEqual({ idle: {}, none: {} });
});
test('bones and slots of an animation follow the skeleton order', () => {
  const doc = trio();
  const anim = createAnimation('go');
  for (const i of [2, 1]) anim.bones[doc.bones[i].id] = { rotate: [{ time: 0, angle: 5, curve: LINEAR }] };
  for (const i of [2, 0]) anim.slots[doc.slots[i].id] = { attachment: [{ time: 0, name: null }] };
  doc.animations.push(anim);
  const out = written(doc).animations.go;
  expect(Object.keys(out.bones)).toEqual(['a', 'b']);
  expect(Object.keys(out.slots)).toEqual(['s0', 's2']);
});
test('draw order: the setup order is just a time, other orders list offsets by slot name', () => {
  const doc = trio();
  const [s0, s1, s2] = doc.slots.map(s => s.id);
  const anim = createAnimation('go');
  anim.drawOrder = [
    { time: 0, order: [s0, s1, s2] }, { time: 0.5, order: [s2, s0, s1] }, { time: 1, order: null }, { time: 2, order: [s0, s1, s2] },
  ];
  doc.animations.push(anim);
  expect(written(doc).animations.go.drawOrder).toEqual([{}, { time: 0.5, offsets: [{ slot: 's2', offset: -2 }] }, { time: 1 }, { time: 2 }]);
});
test('a document that refers to something it does not contain is not written', () => {
  const stray = createSlot('stray', 'nope');
  const slotless = trio();
  slotless.skins[0].entries.push({ slotId: stray.id, key: 'k', attachment: { type: 'preserved', spineType: 'point', raw: {} } });
  expect(() => writeSpineJson(slotless)).toThrow(`unknown slot ${stray.id}`);
  const boneless = trio();
  boneless.slots.push(stray);
  expect(() => writeSpineJson(boneless)).toThrow('unknown bone nope');
  const timeline = trio();
  const anim = createAnimation('go');
  anim.bones['gone'] = { rotate: [{ time: 0, angle: 1, curve: LINEAR }] };
  timeline.animations.push(anim);
  expect(() => writeSpineJson(timeline)).toThrow('unknown bone gone');
  const partial = trio();
  const order = createAnimation('order');
  order.drawOrder = [{ time: 0, order: [partial.slots[1].id, partial.slots[0].id] }];
  partial.animations.push(order);
  expect(() => writeSpineJson(partial)).toThrow('Draw order does not list every slot');
  order.drawOrder = [{ time: 0, order: [partial.slots[1].id, partial.slots[0].id, 'nope'] }];
  expect(() => writeSpineJson(partial)).toThrow('unknown slot nope');
});
test('names that look like object internals stay own properties', () => {
  const doc = buildDoc({ bones: [['root', null]], slots: [['__proto__', 'root', { attachmentName: 'a' }]], regions: [['__proto__', 'a']] });
  const anim = createAnimation('__proto__');
  anim.slots[doc.slots[0].id] = { attachment: [{ time: 0, name: 'a' }] };
  doc.animations.push(anim);
  doc.skins.push(createSkin('constructor'));
  const out = written(doc);
  expect(Object.keys(out.skins[0].attachments)).toEqual(['__proto__']);
  expect(Object.keys(out.animations)).toEqual(['__proto__']);
  expect(Object.keys(out.animations['__proto__'].slots)).toEqual(['__proto__']);
  expect(out.skins[1]).toEqual({ name: 'constructor', attachments: {} });
  const back = readSpineJson(JSON.stringify(out)).doc;
  expect(back.animations.map(a => a.name)).toEqual(['__proto__']);
});
