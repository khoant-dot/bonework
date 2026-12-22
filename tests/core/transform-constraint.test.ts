import { expect, test } from 'vitest';
import { createAnimation, createBone, createDoc } from '../../src/core/model';
import { addTransformConstraint, changeTransformConstraint, setTransformMixKey, transformConstraints } from '../../src/core/transform-constraint';
import { poseAt } from '../../src/core/animation';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

test('world and local transform constraints copy target pose and animate mix', () => {
  const base = createDoc();
  const target = createBone('target', base.bones[0].id, { x: 10, y: 5, rotation: 90 });
  const follower = createBone('follower', base.bones[0].id);
  base.bones.push(target, follower);
  const added = addTransformConstraint(base, [follower.id], target.id);
  const configured = changeTransformConstraint(added, 'transform', { scaleMix: 0, shearMix: 0 });
  const world = poseAt(configured, null, 0).world[2];
  expect(world.worldX).toBeCloseTo(10); expect(world.worldY).toBeCloseTo(5);
  expect(Math.atan2(world.c, world.a) * 180 / Math.PI).toBeCloseTo(90);
  const anim = createAnimation('follow');
  configured.animations.push(anim);
  const zero = setTransformMixKey(configured, anim.id, 'transform', 0,
    { rotateMix: 0, translateMix: 0, scaleMix: 0, shearMix: 0 });
  const one = setTransformMixKey(zero, anim.id, 'transform', 1,
    { rotateMix: 1, translateMix: 1, scaleMix: 0, shearMix: 0 });
  expect(poseAt(one, one.animations[0], 0.5).world[2].worldX).toBeCloseTo(5);
  const local = changeTransformConstraint(configured, 'transform', { local: true });
  expect(poseAt(local, null, 0).locals[2]).toMatchObject({ x: 10, y: 5, rotation: 90 });
  const reopened = readSpineJson(writeSpineJson(one)).doc;
  expect(transformConstraints(reopened)).toHaveLength(1);
  expect(poseAt(reopened, reopened.animations[0], 1).world[2].worldX).toBeCloseTo(10);
});

test('a transform constraint takes another bone as its target, never one of the bones it moves', () => {
  let doc = createDoc();
  const follower = createBone('follower', doc.bones[0].id), first = createBone('first', doc.bones[0].id), second = createBone('second', doc.bones[0].id);
  doc.bones.push(follower, first, second);
  doc = addTransformConstraint(doc, [follower.id], first.id);
  const name = transformConstraints(doc)[0].name;
  const retargeted = changeTransformConstraint(doc, name, { targetId: second.id });
  expect(transformConstraints(retargeted)[0].targetId).toBe(second.id);
  expect(retargeted.extras.transform).toEqual([expect.objectContaining({ target: 'second' })]);
  expect((retargeted.extras.transform as Record<string, unknown>[])[0]).not.toHaveProperty('targetId');
  expect(() => changeTransformConstraint(doc, name, { targetId: follower.id })).toThrow('Choose different target and constrained bones.');
  expect(() => changeTransformConstraint(doc, name, { targetId: 'gone' })).toThrow('Transform target no longer exists.');
});
