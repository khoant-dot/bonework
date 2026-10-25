import { expect, test } from 'vitest';
import { createAnimation, createRegion, type MeshAttachment, type SkeletonDoc } from '../../src/core/model';
import { buildDoc } from '../helpers/build';
import { expectEquivalent, toComparable } from '../helpers/comparable';

test('expectEquivalent: numbers match within the tolerance, undefined equals missing', () => {
  expectEquivalent({ a: 1, b: [0.5, 2] }, { a: 1.00005, b: [0.5, 2], c: undefined });
  expect(() => expectEquivalent({ a: 1 }, { a: 1.001 })).toThrow('a: expected 1.001, got 1');
  expectEquivalent({ a: 1 }, { a: 1.001 }, 0.01);
  expectEquivalent([NaN], [NaN]);
});
test('expectEquivalent: reports the path of the first difference', () => {
  expect(() => expectEquivalent({ x: { list: [{ v: 1 }, { v: 2 }] } }, { x: { list: [{ v: 1 }, { v: 3 }] } }))
    .toThrow('Not equivalent at x.list[1].v: expected 3, got 2');
  expect(() => expectEquivalent(1, 2)).toThrow('Not equivalent at (root): expected 2, got 1');
  expect(() => expectEquivalent([{ name: 'a', v: 1 }, { name: 'b', v: 1 }], [{ name: 'a', v: 1 }, { name: 'b', v: 2 }]))
    .toThrow('[1:b].v');   // an element with a name is labelled with it
  expect(() => expectEquivalent({ a: 'x' }, { a: 'y' })).toThrow('a: expected "y", got "x"');
});
test('expectEquivalent: structure differences', () => {
  expect(() => expectEquivalent({ a: 1 }, { a: 1, b: 2 })).toThrow('b: missing, expected 2');
  expect(() => expectEquivalent({ a: 1, b: 2 }, { a: 1 })).toThrow('b: unexpected, got 2');
  expect(() => expectEquivalent([1, 2], [1, 2, 3])).toThrow('(root): expected 3 items, got 2');
  expect(() => expectEquivalent({ a: [] }, { a: {} })).toThrow('a: expected {}, got []');
  expect(() => expectEquivalent({ a: null }, { a: 0 })).toThrow('a: expected 0, got null');
  expect(() => expectEquivalent(JSON.parse('{"__proto__":1}'), JSON.parse('{"__proto__":2}'))).toThrow('__proto__');
});

const def = {
  bones: [['root', null], ['arm', 'root', { x: 5 }]] as Array<[string, string | null, object?]>,
  slots: [['a', 'root'], ['b', 'arm'], ['c', 'arm']] as Array<[string, string, object?]>,
};
/** Two slots in a different order of entries; every id is fresh. */
const sample = (reverse = false): SkeletonDoc => {
  const regions: Array<[string, string, object?]> = [['a', 'one', { width: 4 }], ['b', 'two', { width: 8 }], ['b', 'three']];
  return buildDoc({ ...def, regions: reverse ? regions.reverse() : regions });
};

test('toComparable: names instead of ids, entries sorted by slot/key', () => {
  const c = toComparable(sample()) as { bones: Array<{ name: string; parent: string | null }>; slots: Array<{ bone: string }>;
    skins: Array<{ entries: Array<{ name: string }> }> };
  expect(c.bones.map(b => b.parent)).toEqual([null, 'root']);
  expect(c.slots.map(s => s.bone)).toEqual(['root', 'arm', 'arm']);
  expect(c.skins[0].entries.map(e => e.name)).toEqual(['a/one', 'b/three', 'b/two']);
  expectEquivalent(toComparable(sample(true)), toComparable(sample()));
  const changed = sample();
  changed.skins[0].entries[1].attachment = createRegion('two', { width: 9 });
  expect(() => expectEquivalent(toComparable(changed), toComparable(sample()))).toThrow('skins[0:default].entries[2:b/two].attachment.width: expected 8, got 9');
});
test('toComparable: a region image name is path or name, colors are hex', () => {
  const a = sample(); const b = sample();
  a.skins[0].entries[0].attachment = createRegion('one', { path: 'one', width: 4 });
  expectEquivalent(toComparable(a), toComparable(b));
  a.slots[0].darkColor = { r: 1, g: 0, b: 0, a: 1 };
  expect(() => expectEquivalent(toComparable(a), toComparable(b))).toThrow('slots[0:a].dark: expected null, got "ff0000"');
});
test('toComparable: draw order equal to the setup order is null', () => {
  const doc = sample();
  const anim = createAnimation('go');
  const [a, b, c] = doc.slots.map(s => s.id);
  anim.drawOrder = [{ time: 0, order: [a, b, c] }, { time: 1, order: null }, { time: 2, order: [b, a, c] }];
  doc.animations.push(anim);
  const orders = ((toComparable(doc) as { animations: Array<{ drawOrder: Array<{ order: unknown }> }> }).animations[0].drawOrder).map(k => k.order);
  expect(orders).toEqual([null, null, ['b', 'a', 'c']]);
});
test('toComparable: weighted vertices name their bones, empty timelines count as none', () => {
  const doc = sample();
  const [root, arm] = doc.bones;
  const mesh: MeshAttachment = {
    type: 'mesh', name: 'm', color: { r: 1, g: 1, b: 1, a: 1 }, uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], hull: 3,
    vertices: { weighted: true, influences: [{ boneIds: [root.id, arm.id], xs: [1, 2], ys: [3, 4], weights: [0.5, 0.5] },
      { boneIds: [arm.id], xs: [1], ys: [1], weights: [1] }, { boneIds: [root.id], xs: [0], ys: [0], weights: [1] }] },
  };
  doc.skins[0].entries.push({ slotId: doc.slots[0].id, key: 'm', attachment: mesh });
  const entry = ((toComparable(doc) as { skins: Array<{ entries: Array<{ name: string; attachment: { vertices: unknown } }> }> })
    .skins[0].entries.find(e => e.name === 'a/m'))!;
  expect(JSON.stringify(entry.attachment.vertices)).toContain('"bones":["root","arm"]');
  const anim = createAnimation('empty');
  anim.bones[arm.id] = { rotate: [] };
  anim.drawOrder = [];
  doc.animations.push(anim);
  const plain = sample();
  plain.animations.push(createAnimation('empty'));
  const without = toComparable(plain) as { animations: unknown[] };
  expect((toComparable(doc) as { animations: unknown[] }).animations).toEqual(without.animations);
});
