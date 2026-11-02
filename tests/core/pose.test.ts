import { expect, test } from 'vitest';
import { createSetupPose, transformPoint, updateWorldBranch, updateWorldTransforms } from '../../src/core/pose';
import { buildDoc, type BuildDef } from '../helpers/build';

const world = (def: BuildDef) => { const doc = buildDoc(def); const p = createSetupPose(doc); updateWorldTransforms(doc, p); return { doc, p }; };
const near = (pt: [number, number], x: number, y: number) => { expect(pt[0]).toBeCloseTo(x, 6); expect(pt[1]).toBeCloseTo(y, 6); };

test('root rotation and scale', () => {
  const { p } = world({ bones: [['root', null, { rotation: 90, scaleX: 2 }]] });
  near(transformPoint(p.world[0], 1, 0), 0, 2); near(transformPoint(p.world[0], 0, 1), -1, 0);
});
test('root position', () => { const { p } = world({ bones: [['root', null, { x: 5, y: 7 }]] }); near(transformPoint(p.world[0], 1, 0), 6, 7); });
test('child under rotated parent', () => {
  const { p } = world({ bones: [['root', null, { rotation: 90 }], ['arm', 'root', { x: 10 }]] });
  near([p.world[1].worldX, p.world[1].worldY], 0, 10); near(transformPoint(p.world[1], 1, 0), 0, 11);
});
test('shearX', () => {
  const { p } = world({ bones: [['root', null, { shearX: 30 }]] });
  near(transformPoint(p.world[0], 1, 0), Math.cos(Math.PI / 6), 0.5); near(transformPoint(p.world[0], 0, 1), 0, 1);
});
test('negative scale', () => { const { p } = world({ bones: [['root', null, { scaleX: -1 }]] }); near(transformPoint(p.world[0], 1, 0), -1, 0); });
test('parent scale is inherited', () => {
  const { p } = world({ bones: [['root', null, { scaleX: 2 }], ['arm', 'root', { x: 10 }]] });
  near(transformPoint(p.world[1], 1, 0), 22, 0);
});

test('translation only preserves local axes while translating with the parent', () => {
  const { p } = world({ bones: [['root', null, { rotation: 90, scaleX: 2 }],
    ['arm', 'root', { x: 10, rotation: 30, transformMode: 'onlyTranslation' }]] });
  near([p.world[1].worldX, p.world[1].worldY], 0, 20);
  near([p.world[1].a, p.world[1].c], Math.cos(Math.PI / 6), 0.5);
});

test('no scale can retain or remove parent reflection and branch recomputation agrees', () => {
  for (const mode of ['noScale', 'noScaleOrReflection'] as const) {
    const { doc, p } = world({ bones: [['root', null, { scaleX: -2, scaleY: 3 }],
      ['arm', 'root', { rotation: 30, transformMode: mode }], ['tip', 'arm', { x: 5, transformMode: 'onlyTranslation' }]] });
    const child = p.world[1], determinant = child.a * child.d - child.b * child.c;
    expect(Math.hypot(child.a, child.c)).toBeCloseTo(1);
    expect(Math.sign(determinant)).toBe(mode === 'noScale' ? -1 : 1);
    const expected = p.world.map(w => ({ ...w }));
    p.world[1].a = 0; p.world[2].worldX = 0;
    updateWorldBranch(doc, p, 1, true);
    for (const i of [1, 2]) for (const key of ['a', 'b', 'c', 'd', 'worldX', 'worldY'] as const)
      expect(p.world[i][key]).toBeCloseTo(expected[i][key]);
  }
});
test('setup pose copies slot state', () => {
  const doc = buildDoc({ bones: [['root', null]], slots: [['a', 'root', { attachmentName: 'x' }], ['b', 'root']] });
  const p = createSetupPose(doc);
  expect(p.slots[0].attachmentKey).toBe('x'); expect(p.drawOrder).toEqual([0, 1]);
  p.slots[0].color.r = 0; expect(doc.slots[0].color.r).toBe(1);
});
