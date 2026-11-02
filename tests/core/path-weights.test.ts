import { expect, test } from 'vitest';
import { addPathInfluence, bindPathToBone, changePathInfluence, paintPathWeights, pathEditorData,
  pathInfluences, removePathInfluence } from '../../src/core/edit-path';
import { addPathConstraint, addPathSlot } from '../../src/core/path-constraint';
import { createAnimation, createBone, createDoc } from '../../src/core/model';
import { createSetupPose, updateWorldTransforms } from '../../src/core/pose';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

function fixture() {
  const base = createDoc();
  const arm = createBone('arm', base.bones[0].id, { x: 12, rotation: 35, scaleX: 1.3 });
  base.bones.push(arm);
  const doc = addPathSlot(base, base.bones[0].id, true);
  return { doc, arm, skin: doc.skins[0].id, slot: doc.slots[0].id, root: doc.bones[0].id };
}

function points(doc: ReturnType<typeof createDoc>) {
  const pose = createSetupPose(doc); updateWorldTransforms(doc, pose);
  return pathEditorData(doc, doc.slots[0].id, doc.skins[0].entries[0].attachment, pose)!.xy;
}

test('binding, adding and removing an influence preserve path shape and export weights', () => {
  const { doc, arm, skin, slot, root } = fixture(), before = points(doc);
  const bound = bindPathToBone(doc, skin, slot, 'path', root);
  const added = addPathInfluence(bound, skin, slot, 'path', 1, arm.id, 0.4);
  points(added).forEach((value, i) => expect(value).toBeCloseTo(before[i]));
  const weighted = changePathInfluence(added, skin, slot, 'path', 1, arm.id, { weight: 0.75 });
  expect(pathInfluences(weighted, weighted.skins[0].entries[0].attachment)![1].weights).toEqual([0.25, 0.75]);
  const reopened = readSpineJson(writeSpineJson(weighted)).doc;
  expect(pathInfluences(reopened, reopened.skins[0].entries[0].attachment)![1].weights).toEqual([0.25, 0.75]);
  const removed = removePathInfluence(weighted, skin, slot, 'path', 1, arm.id);
  points(removed).forEach((value, i) => expect(value).toBeCloseTo(before[i]));
  expect(pathInfluences(removed, removed.skins[0].entries[0].attachment)![1].weights).toEqual([1]);
});

test('a brush stroke adds and erases normalized weights across points', () => {
  const { doc, arm, skin, slot, root } = fixture();
  const bound = bindPathToBone(doc, skin, slot, 'path', root);
  const painted = paintPathWeights(bound, skin, slot, 'path', arm.id, 'add',
    [{ vertex: 1, amount: 0.25 }, { vertex: 2, amount: 0.5 }]);
  const influence = pathInfluences(painted, painted.skins[0].entries[0].attachment)!;
  expect(influence[1].weights).toEqual([0.75, 0.25]);
  expect(influence[2].weights).toEqual([0.5, 0.5]);
  const erased = paintPathWeights(painted, skin, slot, 'path', arm.id, 'erase', [{ vertex: 1, amount: 0.25 }]);
  expect(pathInfluences(erased, erased.skins[0].entries[0].attachment)![1].boneIds).toEqual([root]);
  expect(pathInfluences(painted, painted.skins[0].entries[0].attachment)![1].weights).toEqual([0.75, 0.25]);
});

test('path deform keys and constraint dependencies block unsafe topology changes', () => {
  const { doc, arm, skin, slot, root } = fixture();
  const animation = createAnimation('warp');
  animation.preserved.deform = { default: { path: { path: [{ vertices: [1, 2] }] } } };
  doc.animations.push(animation);
  expect(() => bindPathToBone(doc, skin, slot, 'path', root)).toThrow('deform keys');
  doc.animations = [];
  const bound = bindPathToBone(doc, skin, slot, 'path', root);
  const withDeform = { ...bound, animations: [animation] };
  expect(() => addPathInfluence(withDeform, skin, slot, 'path', 1, arm.id)).toThrow('deform keys');
  const constrained = addPathConstraint(doc, [arm.id], slot);
  expect(() => addPathInfluence(constrained, skin, slot, 'path', 1, arm.id)).toThrow('constrained branch');
  const prebound = addPathInfluence(bound, skin, slot, 'path', 1, arm.id);
  expect(() => addPathConstraint(prebound, [arm.id], slot)).toThrow('influence bones');
});
