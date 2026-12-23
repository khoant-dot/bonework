import { expect, test } from 'vitest';
import { createAnimation, createBone, createDoc } from '../../src/core/model';
import { rotateBoneFromDrag, rotateBonesFromDrag } from '../../src/core/rotate-bone';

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

test('rotate drag rejects bones held by a constraint, unsupported inheritance, and singular parents', () => {
  const doc = createDoc(), child = createBone('child', doc.bones[0].id); doc.bones.push(child);
  doc.bones.push(createBone('target', doc.bones[0].id, { x: 20, y: 20 }));
  doc.extras.ik = [{ name: 'ik', bones: ['child'], target: 'target' }];
  expect(() => rotateBoneFromDrag(doc, doc.skins[0], child.id, null, 0, [1, 0], [0, 1])).toThrow('held by the IK constraint "ik"');
  doc.extras.ik = []; child.transformMode = 'noScale';
  expect(() => rotateBoneFromDrag(doc, doc.skins[0], child.id, null, 0, [1, 0], [0, 1])).toThrow('inheritance');
  child.transformMode = 'normal'; doc.bones[0].scaleX = 0;
  expect(() => rotateBoneFromDrag(doc, doc.skins[0], child.id, null, 0, [1, 0], [0, 1])).toThrow('zero scale');
});

test('individual pivot rotates every selected bone in a chain around its own origin, while active pivot rotates only top-most', () => {
  const doc = createDoc();
  const b1 = createBone('h1', doc.bones[0].id, { x: 0, y: 0, length: 50, rotation: 0 });
  const b2 = createBone('h2', b1.id, { x: 50, y: 0, length: 50, rotation: 0 });
  const b3 = createBone('h3', b2.id, { x: 50, y: 0, length: 50, rotation: 0 });
  doc.bones.push(b1, b2, b3);
  const anim = createAnimation('sway');
  doc.animations.push(anim);

  // Individual origins (Blender style): all 3 bones get +30° local rotation in one drag -> curling into a 90° arc!
  const start: [number, number] = [100, 0];
  const end: [number, number] = [100 * Math.cos(Math.PI / 6), 100 * Math.sin(Math.PI / 6)];
  const curled = rotateBonesFromDrag(doc, doc.skins[0], [b1.id, b2.id, b3.id], b1.id, anim, 0, start, end, 'individual');
  expect(curled.animations[0].bones[b1.id].rotate?.[0].angle).toBeCloseTo(30, 5);
  expect(curled.animations[0].bones[b2.id].rotate?.[0].angle).toBeCloseTo(30, 5);
  expect(curled.animations[0].bones[b3.id].rotate?.[0].angle).toBeCloseTo(30, 5);

  // Active/Group pivot: only top-most selected bone (b1) rotates +30°; b2 & b3 stay 0° local (follow rigidly).
  const rigid = rotateBonesFromDrag(doc, doc.skins[0], [b1.id, b2.id, b3.id], b1.id, anim, 0, start, end, 'active');
  expect(rigid.animations[0].bones[b1.id].rotate?.[0].angle).toBeCloseTo(30, 5);
  expect(rigid.animations[0].bones[b2.id]).toBeUndefined();
  expect(rigid.animations[0].bones[b3.id]).toBeUndefined();
});
