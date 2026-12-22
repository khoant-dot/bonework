import { expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { ikConstraints, ikMixAt, ikStateAt } from '../../src/core/ik';
import { addIkConstraint, addIkConstraintAt, changeIkConstraint, removeIkConstraint, removeIkMixKey, setIkKey, setIkMixKey } from '../../src/core/edit-ik';
import { createAnimation, createBone, createDoc } from '../../src/core/model';
import { transformPoint } from '../../src/core/pose';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

function arm(twoBones: boolean) {
  const doc = createDoc();
  const root = doc.bones[0];
  const upper = createBone('upper', root.id, { length: 10 });
  const lower = createBone('lower', upper.id, { x: 10, length: 10 });
  const target = createBone('target', root.id, { x: twoBones ? 10 : 0, y: 10 });
  doc.bones.push(upper, lower, target);
  doc.extras.ik = [{ name: 'armIK', bones: twoBones ? ['upper', 'lower'] : ['upper'], target: 'target', mix: 1, bendPositive: true }];
  return doc;
}

test('one bone IK points to target, and mix interpolates the rotation', () => {
  const doc = arm(false);
  const pose = poseAt(doc, null, 0);
  expect(pose.locals[1].rotation).toBeCloseTo(90);
  const [x, y] = transformPoint(pose.world[1], 10, 0);
  expect(x).toBeCloseTo(0); expect(y).toBeCloseTo(10);
  const anim = createAnimation('aim');
  anim.preserved.ik = { armIK: [{ time: 0, mix: 0 }, { time: 1, mix: 1 }] };
  expect(ikMixAt(doc, anim, 0.5, 'armIK')).toBeCloseTo(0.5);
  expect(poseAt(doc, anim, 0.5).locals[1].rotation).toBeCloseTo(45);
});

test('two bone IK reaches target in either bend direction', () => {
  const doc = arm(true);
  for (const positive of [true, false]) {
    (doc.extras.ik![0] as Record<string, unknown>).bendPositive = positive;
    const pose = poseAt(doc, null, 0);
    const [x, y] = transformPoint(pose.world[2], 10, 0);
    expect(x).toBeCloseTo(10, 5); expect(y).toBeCloseTo(10, 5);
    expect(pose.locals[2].rotation > 0).toBe(positive);
  }
  expect(ikConstraints(doc)).toHaveLength(1);
});

test('Spine 3.8 IK data stays exportable after preview', () => {
  const doc = arm(true);
  const exported = writeSpineJson(doc);
  const imported = readSpineJson(exported).doc;
  const pose = poseAt(imported, null, 0);
  const [x, y] = transformPoint(pose.world[2], 10, 0);
  expect(x).toBeCloseTo(10, 5); expect(y).toBeCloseTo(10, 5);
  expect(JSON.parse(writeSpineJson(imported)).ik[0]).toMatchObject({ name: 'armIK', bones: ['upper', 'lower'], target: 'target' });
});

test('IK authoring, keying and deletion stay exportable', () => {
  const start = arm(true);
  start.extras.ik = [];
  const added = addIkConstraint(start, [start.bones[1].id, start.bones[2].id], start.bones[3].id);
  expect(ikConstraints(added)[0]).toMatchObject({ name: 'ik', supported: true });
  const changed = changeIkConstraint(added, 'ik', { mix: 0.75, bendPositive: false });
  expect(ikConstraints(changed)[0]).toMatchObject({ mix: 0.75, bendPositive: false });
  const animation = createAnimation('reach');
  changed.animations.push(animation);
  const keyed = setIkMixKey(changed, animation.id, 'ik', 0.5, 0.25, true);
  expect(ikMixAt(keyed, keyed.animations[0], 0.5, 'ik')).toBe(0.25);
  expect(JSON.parse(writeSpineJson(keyed)).animations.reach.ik.ik[0]).toMatchObject({ time: 0.5, mix: 0.25 });
  const unkeyed = removeIkMixKey(keyed, animation.id, 'ik', 0.5);
  expect(ikMixAt(unkeyed, unkeyed.animations[0], 0.5, 'ik')).toBe(0.75);
  expect(removeIkConstraint(keyed, 'ik').extras.ik).toHaveLength(0);
  expect(() => addIkConstraint(start, [start.bones[1].id, start.bones[2].id], start.bones[2].id)).toThrow('target');
});

test('one bone stretch/compress and two bone softness change the preview', () => {
  const one = arm(false);
  (one.extras.ik![0] as Record<string, unknown>).stretch = true;
  let pose = poseAt(one, null, 0);
  expect(pose.locals[1].scaleX).toBeCloseTo(1);
  one.bones[3].y = 20;
  pose = poseAt(one, null, 0);
  expect(pose.locals[1].scaleX).toBeCloseTo(2);
  one.bones[3].y = 5;
  (one.extras.ik![0] as Record<string, unknown>).compress = true;
  pose = poseAt(one, null, 0);
  expect(pose.locals[1].scaleX).toBeCloseTo(0.5);
  const two = arm(true);
  two.bones[3].x = 19; two.bones[3].y = 0;
  const without = poseAt(two, null, 0).locals[2].rotation;
  (two.extras.ik![0] as Record<string, unknown>).softness = 5;
  const withSoftness = poseAt(two, null, 0).locals[2].rotation;
  expect(withSoftness).not.toBeCloseTo(without);
});

test('two bone IK reaches targets with nonuniform scales and a child Y offset', () => {
  const doc = arm(true);
  doc.bones[1].scaleX = 1.8;
  doc.bones[1].scaleY = 0.7;
  doc.bones[2].y = 2;
  doc.bones[3].x = 14;
  doc.bones[3].y = 8;
  const pose = poseAt(doc, null, 0);
  const [x, y] = transformPoint(pose.world[2], 10, 0);
  expect(Math.hypot(x - 14, y - 8)).toBeLessThan(0.1);
  expect(pose.locals[2].y).toBe(0);
});

test('softness, compress and stretch keys interpolate and round trip', () => {
  const doc = arm(true);
  const animation = createAnimation('reach');
  doc.animations.push(animation);
  const atZero = setIkKey(doc, animation.id, 'armIK', 0, {
    mix: 0.5, bendPositive: true, softness: 0, compress: false, stretch: false,
  });
  const keyed = setIkKey(atZero, animation.id, 'armIK', 1, {
    mix: 1, bendPositive: false, softness: 4, compress: true, stretch: true,
  });
  const state = ikStateAt(ikConstraints(keyed)[0], keyed.animations[0], 0.5);
  expect(state).toMatchObject({ mix: 0.75, softness: 2, bendPositive: true, compress: false, stretch: false });
  expect(JSON.parse(writeSpineJson(keyed)).animations.reach.ik.armIK[1]).toMatchObject({ softness: 4, stretch: true });
  const reopened = readSpineJson(writeSpineJson(keyed)).doc;
  expect(ikStateAt(ikConstraints(reopened)[0], reopened.animations[0], 1).stretch).toBe(true);
});

test('two bone stretch reaches a distant target and softness disables stretching', () => {
  const doc = arm(true);
  doc.bones[3].x = 30; doc.bones[3].y = 0;
  (doc.extras.ik![0] as Record<string, unknown>).stretch = true;
  const stretched = poseAt(doc, null, 0);
  const [x, y] = transformPoint(stretched.world[2], 10, 0);
  expect(Math.hypot(x - 30, y)).toBeLessThan(0.2);
  expect(stretched.locals[1].scaleX).toBeGreaterThan(1);
  (doc.extras.ik![0] as Record<string, unknown>).softness = 3;
  const softened = poseAt(doc, null, 0);
  expect(softened.locals[1].scaleX).toBeCloseTo(1);
});

test('advanced IK remains finite with reflected parent scale', () => {
  const doc = arm(true);
  doc.bones[1].scaleX = -1;
  doc.bones[3].x = -12; doc.bones[3].y = 8;
  const pose = poseAt(doc, null, 0);
  const [x, y] = transformPoint(pose.world[2], 10, 0);
  expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
  expect(Math.hypot(x + 12, y - 8)).toBeLessThan(0.2);
});

test('two bone IK matches Spine 3.8 with sheared parent, sheared child, and transformed grandparent', () => {
  const shearedParent = arm(true);
  shearedParent.bones[1].shearX = 18;
  shearedParent.bones[1].shearY = -12;
  shearedParent.bones[3].x = 12; shearedParent.bones[3].y = 9;
  const p1 = poseAt(shearedParent, null, 0);
  const [x1, y1] = transformPoint(p1.world[2], 10, 0);
  expect(Math.hypot(x1 - 12, y1 - 9)).toBeLessThan(1e-4);
  expect(p1.locals[1].shearX).toBe(0);
  expect(p1.locals[1].shearY).toBe(0);

  const shearedChild = arm(true);
  shearedChild.bones[2].shearX = 22;
  shearedChild.bones[2].scaleX = -1.2;
  shearedChild.bones[3].x = 11; shearedChild.bones[3].y = 10;
  const p2 = poseAt(shearedChild, null, 0);
  const [x2, y2] = transformPoint(p2.world[2], 10, 0);
  expect(Math.hypot(x2 - 11, y2 - 10)).toBeLessThan(1e-4);

  const scaledGrandparent = arm(true);
  scaledGrandparent.bones[0].rotation = 30;
  scaledGrandparent.bones[0].scaleX = 1.5;
  scaledGrandparent.bones[0].scaleY = 1.5;
  scaledGrandparent.bones[3].x = 14; scaledGrandparent.bones[3].y = 7;
  const p3 = poseAt(scaledGrandparent, null, 0);
  const targetWorld = p3.world[3];
  const [x3, y3] = transformPoint(p3.world[2], 10, 0);
  expect(Math.hypot(x3 - targetWorld.worldX, y3 - targetWorld.worldY)).toBeLessThan(1e-4);
});

test('IK onto empty space makes a target bone there, named after the end of the chain', () => {
  const doc = createDoc();
  const upper = createBone('upper', doc.bones[0].id, { x: 10, y: 20, length: 30 });
  const lower = createBone('lower', upper.id, { x: 30, length: 25 });
  const taken = createBone('lower-target', doc.bones[0].id);
  doc.bones.push(upper, lower, taken);
  const { doc: next, targetId } = addIkConstraintAt(doc, [upper.id, lower.id], [70, -15]);
  const target = next.bones.find(bone => bone.id === targetId)!;
  expect(target).toMatchObject({ name: 'lower-target2', parentId: doc.bones[0].id, x: 70, y: -15, length: 0 });
  expect(ikConstraints(next)).toEqual([expect.objectContaining({ boneIds: [upper.id, lower.id], targetId })]);
});
