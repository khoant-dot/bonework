import { expect, test } from 'vitest';
import { loopedConstraints } from '../../src/core/constraint-checks';
import { changeBone, reparentBone } from '../../src/core/edit-bones';
import { addIkConstraint, changeIkConstraint, setIkKey } from '../../src/core/edit-ik';
import { addPathInfluence, bindPathToBone } from '../../src/core/edit-path';
import { createAnimation, createBone, createDoc, createSkin, type SkeletonDoc } from '../../src/core/model';
import { addPathConstraint, addPathSlot, setPathConstraintKey } from '../../src/core/path-constraint';
import { setMemberSkinRequired } from '../../src/core/skin-membership';
import { moveAttachmentToSlot, reparentSlot } from '../../src/core/slot-management';
import { addTransformConstraint, setTransformMixKey } from '../../src/core/transform-constraint';
import { validateForExport } from '../../src/io/validate';

/** root → arm → hand, and beside them target → tip. */
function rig(): { doc: SkeletonDoc; root: string; arm: string; hand: string; target: string; tip: string } {
  const doc = createDoc(), root = doc.bones[0].id;
  const arm = createBone('arm', root, { length: 30 }), hand = createBone('hand', arm.id, { x: 30, length: 20 });
  const target = createBone('target', root, { x: 60, y: 20 }), tip = createBone('tip', target.id, { x: 10 });
  doc.bones.push(arm, hand, target, tip);
  return { doc, root, arm: arm.id, hand: hand.id, target: target.id, tip: tip.id };
}

test('a bone move that puts an IK target under its own chain is refused', () => {
  const { doc, arm, hand, target, tip } = rig(), ik = addIkConstraint(doc, [arm, hand], tip);
  expect(() => reparentBone(ik, target, hand)).toThrow('"ik"');
  expect(() => reparentBone(ik, tip, arm)).toThrow('"ik"');
  // A target may hang on other bones, and bones that no IK uses may go below the chain.
  expect(loopedConstraints(reparentBone(ik, tip, doc.bones[0].id))).toEqual([]);
  expect(reparentBone(addIkConstraint(doc, [arm], tip), hand, target).bones).toHaveLength(5);
});

test('a path stays off the bones that follow it, whichever way it would get there', () => {
  const { doc, root, arm, hand, target } = rig();
  let next = addPathSlot(doc, target);
  const slot = next.slots[0].id, skin = next.skins[0].id;
  next = addPathConstraint(next, [arm], slot);
  expect(() => reparentBone(next, target, hand)).toThrow('"pathConstraint"');
  expect(() => reparentSlot(next, slot, hand)).toThrow('"pathConstraint"');
  expect(reparentSlot(next, slot, root).slots[0].boneId).toBe(root);
  const bound = bindPathToBone(next, skin, slot, 'path', target);
  expect(() => addPathInfluence(bound, skin, slot, 'path', 0, hand, 0.5)).toThrow('constrained branch');
  expect(() => bindPathToBone(next, skin, slot, 'path', arm)).toThrow('constrained branch');
});

test('a path attachment that moves to the slot of a path constraint brings no loop with it', () => {
  const { doc, arm, hand, target } = rig();
  let next = addPathSlot(addPathSlot(doc, target), target);
  const [first, second] = next.slots.map(slot => slot.id), skin = next.skins[0].id;
  next = bindPathToBone(addPathConstraint(next, [arm], first), skin, second, 'path2', hand);
  expect(() => moveAttachmentToSlot(next, second, 'path2', first)).toThrow('"pathConstraint"');
});

test('a file that has such a loop already can still be edited, and the export says so', () => {
  const { doc, hand, target } = rig();
  doc.extras.ik = [{ name: 'old', bones: ['target'], target: 'tip' }];
  expect(loopedConstraints(doc)).toEqual([{ kind: 'ik', name: 'old' }]);
  expect(reparentBone(doc, hand, target).bones).toHaveLength(5);
  expect(validateForExport(doc, { has: () => true }).warnings).toEqual([expect.stringContaining('"old"')]);
});

test('a constraint that runs in a skin without one of its bones is named at export', () => {
  const { doc, arm, hand, target } = rig(), red = createSkin('red');
  red.preserved.bones = ['hand']; doc.skins.push(red);
  doc.bones.find(bone => bone.id === hand)!.skinRequired = true;
  const warnings = (next: SkeletonDoc) => validateForExport(next, { has: () => true }).warnings.filter(text => text.includes('constraint'));
  const ik = addIkConstraint(doc, [arm, hand], target);
  expect(warnings(ik)).toEqual([expect.stringMatching(/"ik".*"hand"/)]);
  // In the skins of that bone only, it always has its whole chain.
  expect(warnings(setMemberSkinRequired(ik, { kind: 'ik', name: 'ik' }, true, red.id))).toEqual([]);
  // One bone that is off moves nothing, and a transform constraint treats each bone on its own.
  expect(warnings(addIkConstraint(doc, [hand], target))).toEqual([]);
  expect(warnings(addTransformConstraint(doc, [arm, hand], target))).toEqual([]);
  // On a path, the bones behind the missing one move up; those before it stay.
  const onPath = addPathSlot(doc, target), slot = onPath.slots[0].id, leg = createBone('leg', doc.bones[0].id);
  expect(warnings(addPathConstraint(onPath, [arm, hand], slot))).toEqual([]);
  onPath.bones = [...onPath.bones, leg];
  expect(warnings(addPathConstraint(onPath, [hand, leg.id], slot))).toEqual([expect.stringMatching(/"pathConstraint".*"hand"/)]);
  // The points of the path itself may hang on such a bone as well.
  const skin = onPath.skins[0].id, bound = addPathInfluence(bindPathToBone(onPath, skin, slot, 'path', target), skin, slot, 'path', 0, hand, 0.5);
  expect(warnings(addPathConstraint(bound, [leg.id], slot))).toEqual([expect.stringMatching(/"pathConstraint".*"hand"/)]);
});

test('a key is refused when its constraint is gone, since games cannot open a file with such keys', () => {
  const { doc } = rig(), anim = createAnimation('move'); doc.animations.push(anim);
  expect(() => setIkKey(doc, anim.id, 'gone', 0, { mix: 1 })).toThrow('no longer exists');
  expect(() => setTransformMixKey(doc, anim.id, 'gone', 0, { rotateMix: 1, translateMix: 1, scaleMix: 1, shearMix: 1 })).toThrow('no longer exists');
  expect(() => setPathConstraintKey(doc, anim.id, 'gone', 'position', 0, { position: 1 })).toThrow('no longer exists');
});

test('two-bone IK takes only bones that inherit everything, as Spine does', () => {
  const { doc, arm, hand, target } = rig(), bent = changeBone(doc, hand, { transformMode: 'noScale' });
  expect(() => addIkConstraint(bent, [arm, hand], target)).toThrow('Inherit of "hand"');
  expect(() => addIkConstraint(changeBone(doc, arm, { transformMode: 'onlyTranslation' }), [arm, hand], target)).toThrow('Inherit of "arm"');
  // One bone may inherit what it likes.
  const single = addIkConstraint(bent, [hand], target);
  expect(() => changeIkConstraint(single, 'ik', { boneIds: [arm, hand] })).toThrow('Inherit of "hand"');
  const ik = addIkConstraint(doc, [arm, hand], target);
  expect(() => changeBone(ik, hand, { transformMode: 'noScale' })).toThrow('"ik"');
  expect(changeBone(ik, hand, { x: 5, transformMode: 'normal' }).bones[2].x).toBe(5);
  // A file that has it already can be put right, and the export says what Spine does with it.
  const loaded = structuredClone(ik); loaded.bones[2].transformMode = 'noScale';
  expect(validateForExport(loaded, { has: () => true }).warnings).toEqual([expect.stringMatching(/"ik".*"hand"/)]);
  expect(validateForExport(changeBone(loaded, hand, { transformMode: 'normal' }), { has: () => true }).warnings).toEqual([]);
});

test('a transform constraint may have its target under its own bones', () => {
  const { doc, arm, hand } = rig();
  expect(loopedConstraints(addTransformConstraint(doc, [arm], hand))).toEqual([]);
});
