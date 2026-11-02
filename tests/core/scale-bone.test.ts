import { expect, test } from 'vitest';
import { createAnimation, createBone, createDoc } from '../../src/core/model';
import { scaleBoneFromDrag } from '../../src/core/scale-bone';

test('uniform scaling keeps reflected and nonuniform proportions', () => {
  const doc = createDoc(), bone = createBone('child', doc.bones[0].id, { scaleX: -2, scaleY: 3, transformMode: 'noScale' });
  doc.bones.push(bone);
  const result = scaleBoneFromDrag(doc, doc.skins[0], bone.id, null, 0, [10, 0], [20, 0]);
  expect(result.bones[1]).toMatchObject({ scaleX: -4, scaleY: 6 });
  expect(doc.bones[1]).toMatchObject({ scaleX: -2, scaleY: 3 });
});

test('animated scaling creates a relative key at the nearest frame', () => {
  const doc = createDoc(), anim = createAnimation('scale'); doc.animations.push(anim);
  const result = scaleBoneFromDrag(doc, doc.skins[0], doc.bones[0].id, anim, 0.49, [10, 0], [5, 0]);
  expect(result.bones[0].scaleX).toBe(1);
  expect(result.animations[0].bones[doc.bones[0].id].scale?.[0]).toMatchObject({ time: 0.5, x: 0.5, y: 0.5 });
});

test('single-axis scaling follows the rotated bone axis and supports reflection', () => {
  const doc = createDoc(); doc.bones[0].rotation = 90;
  const result = scaleBoneFromDrag(doc, doc.skins[0], doc.bones[0].id, null, 0, [0, 10], [0, -5], 'x');
  expect(result.bones[0].scaleX).toBeCloseTo(-0.5);
  expect(result.bones[0].scaleY).toBe(1);
});

test('zero starting radius, zero-scale bones, and constrained bones produce clear errors', () => {
  const doc = createDoc(), id = doc.bones[0].id;
  expect(() => scaleBoneFromDrag(doc, doc.skins[0], id, null, 0, [0, 0], [1, 0])).toThrow('away');
  doc.bones[0].scaleX = 0; doc.bones[0].scaleY = 0;
  expect(() => scaleBoneFromDrag(doc, doc.skins[0], id, null, 0, [1, 0], [2, 0])).toThrow('zero');
  doc.extras.ik = [{ bones: ['root'] }];
  expect(() => scaleBoneFromDrag(doc, doc.skins[0], id, null, 0, [1, 0], [2, 0])).toThrow('constrained');
});
