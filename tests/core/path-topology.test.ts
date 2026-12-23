import { expect, test } from 'vitest';
import { changePathTopology, editablePath } from '../../src/core/edit-path';
import { addPathSlot } from '../../src/core/path-constraint';
import { createAnimation, createDoc } from '../../src/core/model';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

function fixture(closed: boolean) {
  const base = createDoc(), doc = addPathSlot(base, base.bones[0].id, closed);
  return { doc, skin: doc.skins[0].id, slot: doc.slots[0].id };
}

function curve(xy: number[], closed: boolean, index: number, t: number): [number, number] {
  const count = xy.length / 2;
  const points = Array.from({ length: closed ? count + 1 : count - 2 }, (_, i) => {
    const p = (i + 1) % count; return [xy[p * 2], xy[p * 2 + 1]];
  });
  const [a, b, c, d] = points.slice(index * 3, index * 3 + 4);
  const u = 1 - t;
  return [0, 1].map(axis => u ** 3 * a[axis] + 3 * u * u * t * b[axis]
    + 3 * u * t * t * c[axis] + t ** 3 * d[axis]) as [number, number];
}

for (const closed of [false, true]) test(`${closed ? 'closed' : 'open'} path split preserves its cubic and deletion restores it`, () => {
  const { doc, skin, slot } = fixture(closed);
  const original = editablePath(doc.skins[0].entries[0].attachment)!.xy;
  const segment = closed ? 1 : 0, selected = closed ? 4 : 1;
  const added = changePathTopology(doc, skin, slot, 'path', selected, 'insert');
  const attachment = added.skins[0].entries[0].attachment;
  if (attachment.type !== 'preserved') throw new Error('Expected a path');
  const updated = editablePath(attachment)!.xy;
  expect(attachment).toMatchObject({ raw: { vertexCount: 9 } });
  for (let step = 0; step <= 20; step++) {
    const t = step / 20, before = curve(original, closed, segment, t);
    const after = curve(updated, closed, segment + (t > 0.5 ? 1 : 0), t <= 0.5 ? t * 2 : t * 2 - 1);
    expect(after[0]).toBeCloseTo(before[0], 7);
    expect(after[1]).toBeCloseTo(before[1], 7);
  }
  const lengths = attachment.raw.lengths as number[];
  // One length per knot, or Spine throws them away. An open path repeats its whole length at the end.
  expect(lengths).toHaveLength(3);
  if (!closed) expect(lengths.pop()).toBe(lengths.at(-1));
  expect(lengths.every((value, i) => Number.isFinite(value) && value > (lengths[i - 1] ?? 0))).toBe(true);
  const restored = changePathTopology(added, skin, slot, 'path', selected + 3, 'delete');
  const points = editablePath(restored.skins[0].entries[0].attachment)!.xy;
  points.forEach((value, i) => expect(value).toBeCloseTo(original[i], 7));
  const reopened = readSpineJson(writeSpineJson(added)).doc;
  expect(editablePath(reopened.skins[0].entries[0].attachment)?.xy).toEqual(updated);
});

test('path topology rejects deform keys and unsupported knot choices', () => {
  const { doc, skin, slot } = fixture(false);
  expect(() => changePathTopology(doc, skin, slot, 'path', 2, 'insert')).toThrow('knot');
  expect(() => changePathTopology(doc, skin, slot, 'path', 4, 'insert')).toThrow('before the end');
  expect(() => changePathTopology(doc, skin, slot, 'path', 1, 'delete')).toThrow('at least');
  const animation = createAnimation('bend');
  animation.preserved.deform = { default: { path: { path: [{ time: 0, vertices: [1, 2] }] } } };
  doc.animations.push(animation);
  expect(() => changePathTopology(doc, skin, slot, 'path', 1, 'insert')).toThrow('deform keys');
});
