import { expect, test } from 'vitest';
import { createAnimation, createBone, createDoc } from '../../src/core/model';
import { rotateBoneFromDrag } from '../../src/core/rotate-bone';

test('drag rotates a child in parent coordinates even with a reflected parent', () => {
  const doc = createDoc(); doc.bones[0].scaleX = -1;
  const child = createBone('child', doc.bones[0].id, { rotation: 10 }); doc.bones.push(child);
  const result = rotateBoneFromDrag(doc, doc.skins[0], child.id, null, 0, [10, 0], [0, 10]);
  expect(result.bones[1].rotation).toBeCloseTo(-80);
  expect(doc.bones[1].rotation).toBe(10);
});

test('animation drag creates a frame-aligned rotation key and leaves setup intact', () => {
  const doc = createDoc(), anim = createAnimation('turn'); doc.animations.push(anim);
  const result = rotateBoneFromDrag(doc, doc.skins[0], doc.bones[0].id, anim, 0.49, [10, 0], [0, 10]);
  expect(result.bones[0].rotation).toBe(0);
  expect(result.animations[0].bones[doc.bones[0].id].rotate?.[0]).toMatchObject({ time: 15 / 30, angle: 90 });
});

test('rotate drag rejects constrained bones, unsupported inheritance, and singular parents', () => {
  const doc = createDoc(), child = createBone('child', doc.bones[0].id); doc.bones.push(child);
  doc.extras.ik = [{ bones: ['child'] }];
  expect(() => rotateBoneFromDrag(doc, doc.skins[0], child.id, null, 0, [1, 0], [0, 1])).toThrow('constrained');
  doc.extras.ik = []; child.transformMode = 'noScale';
  expect(() => rotateBoneFromDrag(doc, doc.skins[0], child.id, null, 0, [1, 0], [0, 1])).toThrow('inheritance');
  child.transformMode = 'normal'; doc.bones[0].scaleX = 0;
  expect(() => rotateBoneFromDrag(doc, doc.skins[0], child.id, null, 0, [1, 0], [0, 1])).toThrow('zero scale');
});
