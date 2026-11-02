import { expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { deformAt, setDeformKey, setUnweightedDeformVertexKey } from '../../src/core/deform';
import { deformAttachment } from '../../src/core/deform-attachment';
import { bindPathToBone } from '../../src/core/edit-path';
import { graphDeformVertexCount, graphTracks } from '../../src/core/graph-tracks';
import { createAnimation, createBone, createDoc } from '../../src/core/model';
import { addPathConstraint, addPathSlot } from '../../src/core/path-constraint';
import { setWeightedDeformWorldVertexKey } from '../../src/core/weighted-deform';
import { meshWorldVertices } from '../../src/core/vertices';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

function rig() {
  const base = createDoc();
  const follower = createBone('follower', base.bones[0].id, { length: 10 });
  base.bones.push(follower);
  const withPath = addPathSlot(base, base.bones[0].id);
  const doc = addPathConstraint(withPath, [follower.id], withPath.slots[0].id);
  const animation = createAnimation('bend');
  doc.animations.push(animation);
  return { doc, animation, skin: doc.skins[0], slot: doc.slots[0] };
}

test('unweighted path deform moves its constrained follower and survives JSON export', () => {
  const { doc, animation, skin, slot } = rig();
  const att = deformAttachment(doc, skin.entries[0].attachment)!;
  expect(att.vertices.weighted).toBe(false);
  const offset = Array(att.vertices.weighted ? 0 : att.vertices.xy.length).fill(0);
  for (let i = 1; i < offset.length; i += 2) offset[i] = 20;
  const keyed = setDeformKey(doc, animation.id, skin.id, slot.id, 'path', 0, offset);
  const baselineY = poseAt(doc, null, 0).world[1].worldY;
  expect(poseAt(keyed, keyed.animations[0], 0).world[1].worldY).toBeCloseTo(baselineY + 20);
  expect(graphDeformVertexCount(keyed, keyed.skins[0], slot.id, 'path')).toBe(att.vertices.weighted ? 0 : att.vertices.xy.length / 2);
  expect(graphTracks(keyed, keyed.animations[0], null, slot.id, keyed.skins[0], 'path', 1)
    .some(track => track.label.includes('deform vertex 2'))).toBe(true);
  const reopened = readSpineJson(writeSpineJson(keyed)).doc;
  expect(poseAt(reopened, reopened.animations[0], 0).world[1].worldY).toBeCloseTo(baselineY + 20);
});

test('unweighted path point edit keys a single coordinate', () => {
  const { doc, animation, skin, slot } = rig();
  const att = deformAttachment(doc, skin.entries[0].attachment)!;
  if (att.vertices.weighted) throw new Error('Expected unweighted path');
  const x = att.vertices.xy[2], y = att.vertices.xy[3];
  const keyed = setUnweightedDeformVertexKey(doc, animation.id, skin.id, slot.id, 'path', 1, 1, x + 7, y - 4);
  expect(deformAt(keyed.animations[0], skin.name, slot.name, 'path', att, 1).slice(2, 4)).toEqual([7, -4]);
});

test('weighted path point drag keeps influences and keys offsets', () => {
  const { doc, animation, skin, slot } = rig();
  const bound = bindPathToBone(doc, skin.id, slot.id, 'path', doc.bones[0].id);
  const att = deformAttachment(bound, bound.skins[0].entries[0].attachment)!;
  const pose = poseAt(bound, null, 0);
  const before = meshWorldVertices(bound, pose, att, pose.world[0]);
  const keyed = setWeightedDeformWorldVertexKey(bound, animation.id, skin.id, slot.id, 'path', 0, 1,
    before[2] + 10, before[3] + 15);
  const afterPose = poseAt(keyed, keyed.animations[0], 0);
  const offsets = deformAt(keyed.animations[0], skin.name, slot.name, 'path', att, 0);
  const after = meshWorldVertices(keyed, afterPose, att, afterPose.world[0], offsets);
  expect(after[2]).toBeCloseTo(before[2] + 10);
  expect(after[3]).toBeCloseTo(before[3] + 15);
  expect(bound.skins[0].entries[0].attachment).toEqual(keyed.skins[0].entries[0].attachment);
});
