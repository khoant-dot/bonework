import { expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { addIkConstraint, changeIkConstraint, setIkKey } from '../../src/core/edit-ik';
import { keyBones, moveBoneTo } from '../../src/core/key-bones';
import { createAnimation, createBone, createDoc, type SkeletonDoc } from '../../src/core/model';
import { addPathConstraint, addPathSlot, changePathConstraint } from '../../src/core/path-constraint';
import { rotateBoneFromDrag, rotateBonesFromDrag } from '../../src/core/rotate-bone';
import { scaleBoneFromDrag } from '../../src/core/scale-bone';
import { addTransformConstraint, changeTransformConstraint } from '../../src/core/transform-constraint';

/** root → arm (length 60, along X) and a target straight above it. */
function rig(): { doc: SkeletonDoc; arm: string; target: string } {
  const doc = createDoc();
  doc.bones.push(createBone('arm', doc.bones[0].id, { length: 60 }), createBone('target', doc.bones[0].id, { y: 100 }));
  doc.animations.push(createAnimation('move'));
  return { doc, arm: doc.bones[1].id, target: doc.bones[2].id };
}
const withIk = (mix: number) => {
  const { doc, arm, target } = rig();
  return { doc: changeIkConstraint(addIkConstraint(doc, [arm], target), 'ik', { mix }), arm, target };
};
const withTransform = (patch: Parameters<typeof changeTransformConstraint>[2]) => {
  const { doc, arm, target } = rig();
  return { doc: changeTransformConstraint(addTransformConstraint(doc, [arm], target), 'transform',
    { rotateMix: 0, translateMix: 0, scaleMix: 0, shearMix: 0, ...patch }), arm, target };
};
const angleOf = (doc: SkeletonDoc, id: string) => {
  const w = poseAt(doc, doc.animations[0], 0, doc.skins[0]).world[doc.bones.findIndex(b => b.id === id)];
  return Math.atan2(w.c, w.a) * 180 / Math.PI;
};

test('a key stores what the bone does itself, not what a constraint adds to it', () => {
  const { doc, arm } = withIk(0.5);
  expect(angleOf(doc, arm)).toBeCloseTo(45);
  let next = doc;
  for (let i = 0; i < 3; i++) next = keyBones(next, next.skins[0], next.animations[0], [arm], 'rotate', 0);
  expect(next.animations[0].bones[arm].rotate![0].angle).toBeCloseTo(0);
  expect(angleOf(next, arm)).toBeCloseTo(45);
});

test('several bones are keyed at once, each with its own values, and a typed value goes into the key', () => {
  const { doc, arm, target } = withIk(0.5);
  const both = keyBones(doc, doc.skins[0], doc.animations[0], [arm, target], 'translate', 0.5);
  expect(both.animations[0].bones[target].translate).toMatchObject([{ time: 0.5, x: 0, y: 0 }]);
  expect(both.animations[0].bones[arm].translate).toMatchObject([{ time: 0.5, x: 0, y: 0 }]);
  const typed = keyBones(doc, doc.skins[0], doc.animations[0], [arm], 'rotate', 0, { rotation: 30 });
  expect(typed.animations[0].bones[arm].rotate![0].angle).toBeCloseTo(30);
});

test('turning a bone that an IK half holds changes its own rotation by the drag', () => {
  const { doc, arm } = withIk(0.5);
  const setup = rotateBoneFromDrag(doc, doc.skins[0], arm, null, 0, [10, 0], [0, 10]);
  expect(setup.bones[1].rotation).toBeCloseTo(90);
  const keyed = rotateBoneFromDrag(doc, doc.skins[0], arm, doc.animations[0], 0, [10, 0], [0, 10]);
  expect(keyed.animations[0].bones[arm].rotate![0].angle).toBeCloseTo(90);
});

test('a bone that a constraint holds completely says which one and what to move instead', () => {
  const { doc, arm, target } = withIk(1);
  expect(() => rotateBoneFromDrag(doc, doc.skins[0], arm, null, 0, [10, 0], [0, 10]))
    .toThrow('"arm" is held by the IK constraint "ik" at 100%. Move its target "target" instead, or lower the mix.');
  // With the mix keyed to 0 the bone is free: this is how a rig switches from IK to FK.
  const free = setIkKey(doc, doc.animations[0].id, 'ik', 0, { mix: 0 });
  const turned = rotateBoneFromDrag(free, free.skins[0], arm, free.animations[0], 0, [10, 0], [0, 10]);
  expect(turned.animations[0].bones[arm].rotate![0].angle).toBeCloseTo(90);
  // In a drag of several bones the held one is left out.
  const several = rotateBonesFromDrag(doc, doc.skins[0], [arm, target], target, null, 0, [10, 100], [0, 110]);
  expect(several.bones.map(b => Math.round(b.rotation))).toEqual([0, 0, 90]);
});

test('IK leaves the scale of a bone free unless it stretches it', () => {
  const { doc, arm } = withIk(1);
  expect(scaleBoneFromDrag(doc, doc.skins[0], arm, null, 0, [10, 0], [20, 0]).bones[1].scaleX).toBeCloseTo(2);
  const stretching = changeIkConstraint(doc, 'ik', { stretch: true });
  expect(() => scaleBoneFromDrag(stretching, stretching.skins[0], arm, null, 0, [0, 10], [0, 20], 'x')).toThrow('held by the IK constraint "ik"');
  const copied = withTransform({ scaleMix: 1 });
  expect(() => scaleBoneFromDrag(copied.doc, copied.doc.skins[0], copied.arm, null, 0, [10, 0], [20, 0]))
    .toThrow('held by the transform constraint "transform"');
});

test('moving a bone that a constraint half holds goes along with the pointer from where it is', () => {
  const { doc, arm } = withTransform({ translateMix: 0.5 });
  const { worldX, worldY } = poseAt(doc, null, 0, doc.skins[0]).world[1];
  expect([Math.round(worldX), Math.round(worldY)]).toEqual([0, 50]);
  // Dropped where it already is, it stays there; it used to jump towards the target on every grab.
  const own = (d: SkeletonDoc) => [d.bones[1].x, d.bones[1].y].map(v => Math.round(v * 1e6) / 1e6 + 0);
  expect(own(moveBoneTo(doc, doc.skins[0], arm, null, 0, 0, 50))).toEqual([0, 0]);
  expect(own(moveBoneTo(doc, doc.skins[0], arm, null, 0, 8, 50))).toEqual([8, 0]);
  const keyed = moveBoneTo(doc, doc.skins[0], arm, doc.animations[0], 0, 8, 50);
  expect(keyed.animations[0].bones[arm].translate![0].x).toBeCloseTo(8);
  expect(keyed.animations[0].bones[arm].translate![0].y).toBeCloseTo(0);
});

test('a bone on a path cannot be dragged off it', () => {
  const { doc, arm } = rig(), withPath = addPathSlot(doc, doc.bones[0].id);
  const bound = addPathConstraint(withPath, [arm], withPath.slots[0].id);
  expect(() => moveBoneTo(bound, bound.skins[0], arm, null, 0, 5, 5))
    .toThrow('"arm" is held by the path constraint "pathConstraint" at 100%. Change its position instead, or lower the mix.');
  const loose = changePathConstraint(bound, 'pathConstraint', { translateMix: 0 });
  expect(moveBoneTo(loose, loose.skins[0], arm, null, 0, 5, 5).bones[1]).toMatchObject({ x: 5, y: 5 });
});
