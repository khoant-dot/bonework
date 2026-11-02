import { expect, test } from 'vitest';
import { createAnimation, createDoc, createSlot, LINEAR, type Curve } from '../../src/core/model';
import { moveGraphTrackKey, type GraphTarget } from '../../src/core/graph-tracks';

const bezier: Curve = { type: 'bezier', cx1: .2, cy1: -.3, cx2: .8, cy2: 1.4 };
function fixture() {
  const doc = createDoc(), anim = createAnimation('move'), slot = createSlot('art', doc.bones[0].id);
  doc.slots.push(slot); doc.animations.push(anim);
  anim.bones[doc.bones[0].id] = { translate: [{ time: 0, x: 5, y: 8, curve: bezier }, { time: 1, x: 9, y: 3, curve: LINEAR }] };
  anim.slots[slot.id] = { color: [{ time: 0, color: { r: 1, g: .5, b: .2, a: .9 }, curve: bezier }, { time: 1, color: { r: 1, g: 1, b: 1, a: 1 }, curve: LINEAR }] };
  const keys = () => [{ mix: .7, softness: 5, offset: 2, vertices: [4, 5], curve: .2, c2: -.3, c3: .8, c4: 1.4, custom: { keep: true } }, { time: 1, mix: .4 }];
  anim.preserved.ik = { aim: keys(), untouched: [{ time: 0, mix: .1 }] };
  anim.preserved.transform = { follow: keys() };
  anim.preserved.path = { path: { mix: keys(), position: [{ position: 12 }] } };
  anim.preserved.deform = { default: { art: { quad: keys(), other: [{ vertices: [1, 2] }] } } };
  const targets: GraphTarget[] = [
    { kind: 'bone', boneId: doc.bones[0].id, channel: 'translate', field: 'x' },
    { kind: 'slot', slotId: slot.id, field: 'g' },
    { kind: 'ik', name: 'aim', field: 'mix' },
    { kind: 'transform', name: 'follow', field: 'rotateMix' },
    { kind: 'path', name: 'path', channel: 'mix', field: 'rotateMix' },
    { kind: 'deform', skinName: 'default', slotId: slot.id, attachment: 'quad', coordinate: 2 },
  ];
  return { doc, anim, slot, targets };
}
function freeze(value: unknown) {
  if (value && typeof value === 'object') { Object.freeze(value); for (const child of Object.values(value)) freeze(child); }
}

test('retiming bone and slot keys keeps paired values and curves intact, sorts and leaves source unchanged', () => {
  const { doc, anim, slot, targets } = fixture(), original = JSON.stringify(doc); freeze(doc);
  let next = moveGraphTrackKey(doc, anim.id, targets[0], 0, 2);
  next = moveGraphTrackKey(next, anim.id, targets[1], 0, 2);
  expect(next.animations[0].bones[doc.bones[0].id].translate).toEqual([
    anim.bones[doc.bones[0].id].translate![1], { ...anim.bones[doc.bones[0].id].translate![0], time: 2 },
  ]);
  expect(next.animations[0].slots[slot.id].color![1]).toEqual({ time: 2, color: { r: 1, g: .5, b: .2, a: .9 }, curve: bezier });
  expect(next.animations[0].preserved).toBe(anim.preserved);
  expect(JSON.stringify(doc)).toBe(original);
});

test.each(['ik', 'transform', 'path', 'deform'] as const)('retimes %s keys with omitted time and retains sparse/unknown metadata', kind => {
  const { doc, anim, targets } = fixture(), target = targets.find(t => t.kind === kind)!;
  const getKeys = (preserved: any) => kind === 'ik' ? preserved.ik.aim : kind === 'transform' ? preserved.transform.follow
    : kind === 'path' ? preserved.path.path.mix : preserved.deform.default.art.quad;
  const original = JSON.stringify(doc); freeze(doc);
  const next = moveGraphTrackKey(doc, anim.id, target, 1e-10, 2);
  expect(getKeys(next.animations[0].preserved)).toEqual([getKeys(anim.preserved)[1], { ...getKeys(anim.preserved)[0], time: 2 }]);
  expect(next.animations[0].preserved.events).toBe(anim.preserved.events);
  expect(JSON.stringify(doc)).toBe(original);
  expect(moveGraphTrackKey(doc, anim.id, target, 0, 1e-10)).toBe(doc);
  const returned = moveGraphTrackKey(next, anim.id, target, 2, 0);
  expect(getKeys(returned.animations[0].preserved)[0]).toEqual({ ...getKeys(anim.preserved)[0], time: 0 });
});

test('all target kinds reject destination collisions, invalid times and absent keys without losing data', () => {
  const { doc, anim, targets } = fixture(), original = JSON.stringify(doc); freeze(doc);
  for (const target of targets) {
    expect(() => moveGraphTrackKey(doc, anim.id, target, 0, 1 + 1e-10)).toThrow('already exists');
    for (const time of [-1, NaN, Infinity]) {
      expect(() => moveGraphTrackKey(doc, anim.id, target, 0, time)).toThrow('finite and nonnegative');
      expect(() => moveGraphTrackKey(doc, anim.id, target, time, .5)).toThrow('finite and nonnegative');
    }
    expect(() => moveGraphTrackKey(doc, anim.id, target, .5, .75)).toThrow('no longer exists');
    expect(moveGraphTrackKey(doc, anim.id, target, 0, 0)).toBe(doc);
  }
  expect(JSON.stringify(doc)).toBe(original);
});

test('group shift lets adjacent keys occupy vacated frames and edits both paired fields without double movement', async () => {
  const { moveGraphKeys } = await import('../../src/core/graph-tracks');
  const { doc, anim, targets } = fixture(), x = targets[0];
  if (x.kind !== 'bone') throw new Error('Expected bone target');
  const original = JSON.stringify(doc); freeze(doc);
  const result = moveGraphKeys(doc, anim.id, [
    { target: x, fromTime: 0, toTime: 1, value: 25 },
    { target: { ...x, field: 'y' }, fromTime: 0, toTime: 1, value: 28 },
    { target: x, fromTime: 1, toTime: 2, value: 29 },
  ]);
  expect(result.animations[0].bones[x.boneId].translate).toEqual([
    { time: 1, x: 25, y: 28, curve: bezier }, { time: 2, x: 29, y: 3, curve: LINEAR },
  ]);
  expect(JSON.stringify(doc)).toBe(original);
});

test('group edits across raw constraints preserve metadata, while collisions and conflicting shared frames fail atomically', async () => {
  const { moveGraphKeys } = await import('../../src/core/graph-tracks');
  const { doc, anim, targets } = fixture(), original = JSON.stringify(doc); freeze(doc);
  const result = moveGraphKeys(doc, anim.id, [
    { target: targets[2], fromTime: 0, toTime: 1, value: .9 },
    { target: targets[2], fromTime: 1, toTime: 2, value: .2 },
    { target: targets[3], fromTime: 0, toTime: .5, value: .5 },
  ]);
  expect((result.animations[0].preserved.ik as any).aim[0]).toMatchObject({ time: 1, mix: .9, softness: 5, curve: .2, c2: -.3, vertices: [4, 5], custom: { keep: true } });
  expect((result.animations[0].preserved.transform as any).follow[0]).toMatchObject({ time: .5, rotateMix: .5, custom: { keep: true } });
  expect(() => moveGraphKeys(doc, anim.id, [{ target: targets[0], fromTime: 0, toTime: 1, value: 50 }])).toThrow('already exists');
  const x = targets[0]; if (x.kind !== 'bone') throw new Error('Expected bone target');
  expect(() => moveGraphKeys(doc, anim.id, [
    { target: x, fromTime: 0, toTime: .5, value: 50 },
    { target: { ...x, field: 'y' }, fromTime: 0, toTime: .6, value: 60 },
  ])).toThrow('sharing a key');
  expect(() => moveGraphKeys(doc, anim.id, [
    { target: x, fromTime: 0, toTime: .5, value: 50 },
    { target: targets[2], fromTime: 0, toTime: .6, value: 3 },
  ])).toThrow('between 0 and 1');
  expect(JSON.stringify(doc)).toBe(original);
});
