import { expect, test } from 'vitest';
import { createAnimation, createBone, createDoc } from '../../src/core/model';
import { addPathConstraint, addPathSlot, changePathConstraint, pathConstraints, setPathConstraintKey } from '../../src/core/path-constraint';
import { poseAt } from '../../src/core/animation';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

test('an open cubic path drives a bone and animates position', () => {
  const base = createDoc();
  const follower = createBone('follower', base.bones[0].id, { x: 100, length: 10 });
  base.bones.push(follower);
  const withPath = addPathSlot(base, base.bones[0].id);
  // A fixed position counts in units along the path.
  const added = changePathConstraint(addPathConstraint(withPath, [follower.id], withPath.slots[0].id), 'pathConstraint', { positionMode: 'fixed' });
  expect(pathConstraints(added)).toHaveLength(1);
  expect(poseAt(added, null, 0).world[1].worldX).toBeCloseTo(0);
  const positioned = changePathConstraint(added, 'pathConstraint', { position: 30 });
  expect(poseAt(positioned, null, 0).world[1].worldX).toBeCloseTo(30);
  const anim = createAnimation('travel');
  added.animations.push(anim);
  const first = setPathConstraintKey(added, anim.id, 'pathConstraint', 'position', 0, { position: 0 });
  const second = setPathConstraintKey(first, anim.id, 'pathConstraint', 'position', 1, { position: 60 });
  expect(poseAt(second, second.animations[0], 0.5).world[1].worldX).toBeCloseTo(30);
  const exported = JSON.parse(writeSpineJson(second));
  expect(exported.path[0]).toMatchObject({ target: 'path', positionMode: 'fixed' });
  const reopened = readSpineJson(JSON.stringify(exported)).doc;
  expect(poseAt(reopened, reopened.animations[0], 0.5).world[1].worldX).toBeCloseTo(30);
});

test('a closed cubic path wraps positive and negative positions, including weighted paths', () => {
  const base = createDoc();
  const follower = createBone('follower', base.bones[0].id, { x: 100, length: 10 });
  base.bones.push(follower);
  const withPath = addPathSlot(base, base.bones[0].id);
  const entry = withPath.skins[0].entries[0];
  if (entry.attachment.type !== 'preserved') throw new Error('Expected path');
  const points = [0, -10, -10, 0, 0, 10, 10, 10, 10, 0, 10, -10];
  entry.attachment.raw = { type: 'path', closed: true, constantSpeed: true, vertexCount: 6,
    vertices: points, lengths: [30, 60] };
  const added = addPathConstraint(withPath, [follower.id], withPath.slots[0].id);
  const at = (position: number) => {
    const doc = changePathConstraint(added, 'pathConstraint', { positionMode: 'percent', position });
    const world = poseAt(doc, null, 0).world[1];
    return [world.worldX, world.worldY];
  };
  expect(at(0)[0]).toBeCloseTo(-10); expect(at(0)[1]).toBeCloseTo(0);
  expect(at(0.5)[0]).toBeCloseTo(10); expect(at(0.5)[1]).toBeCloseTo(0);
  expect(at(1.25)[0]).toBeCloseTo(at(0.25)[0]);
  expect(at(1.25)[1]).toBeCloseTo(at(0.25)[1]);
  expect(at(-0.25)[0]).toBeCloseTo(at(0.75)[0]);
  expect(at(-0.25)[1]).toBeCloseTo(at(0.75)[1]);
  const expected = at(0.25);
  entry.attachment.raw.vertices = Array.from({ length: 6 }, (_, i) => [1, 0, points[i * 2], points[i * 2 + 1], 1]).flat();
  expect(at(0.25)[0]).toBeCloseTo(expected[0]);
  expect(at(0.25)[1]).toBeCloseTo(expected[1]);
  const imported = readSpineJson(writeSpineJson(added)).doc;
  const posed = poseAt(changePathConstraint(imported, 'pathConstraint', { positionMode: 'percent', position: 1.25 }), null, 0);
  expect(posed.world[1].worldX).toBeCloseTo(expected[0]);
  expect(posed.world[1].worldY).toBeCloseTo(expected[1]);
});

test('a new closed path is usable and rejects a target attached to its constrained bone', () => {
  const base = createDoc();
  const follower = createBone('follower', base.bones[0].id, { length: 10 });
  base.bones.push(follower);
  const withPath = addPathSlot(base, base.bones[0].id, true);
  const path = withPath.skins[0].entries[0].attachment;
  expect(path).toMatchObject({ spineType: 'path', raw: { closed: true, vertexCount: 6 } });
  const rig = addPathConstraint(withPath, [follower.id], withPath.slots[0].id);
  const pose = poseAt(rig, null, 0);
  expect(pose.world[1].worldX).toBeCloseTo(-20);
  expect(() => addPathConstraint(withPath, [base.bones[0].id], withPath.slots[0].id)).toThrow('outside');
});
