import { expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { addPathThroughBones } from '../../src/core/edit-path';
import { createAnimation, createBone, createDoc, type SkeletonDoc } from '../../src/core/model';
import { addPathConstraint, addPathSlot, pathConstraints, posedPaths } from '../../src/core/path-constraint';
import { pathAt } from '../../src/render/overlay';

/** A tail of five bones that curls upwards, each bone starting at the tip of the one before. */
function tailDoc(turn = 12): { doc: SkeletonDoc; tail: string[] } {
  const doc = createDoc(), tail: string[] = [];
  let parent = doc.bones[0].id;
  for (let i = 0; i < 5; i++) {
    const bone = createBone(`tail${i + 1}`, parent, i ? { x: 24, rotation: turn, length: 24 } : { x: 30, y: 40, length: 24 });
    doc.bones.push(bone); tail.push(bone.id); parent = bone.id;
  }
  return { doc, tail };
}
const origins = (doc: SkeletonDoc, ids: string[]) => {
  const pose = poseAt(doc, null, 0);
  return ids.map(id => { const w = pose.world[doc.bones.findIndex(bone => bone.id === id)]; return [w.worldX, w.worldY]; });
};

test('a path lies where its bone is and is gone while its slot shows nothing', () => {
  const base = createDoc();
  base.bones.push(createBone('rail', base.bones[0].id, { x: 100, y: 50, rotation: 90 }));
  const doc = addPathSlot(base, base.bones[1].id), shown = posedPaths(doc, poseAt(doc, null, 0), doc.skins[0]);
  expect(shown).toHaveLength(1);
  expect(shown[0].slotId).toBe(doc.slots[0].id);
  // The curve runs from (0, 0) to (60, 0) of its bone, which stands upright.
  expect(shown[0].points[0][0]).toBeCloseTo(100); expect(shown[0].points[0][1]).toBeCloseTo(50);
  expect(shown[0].points.at(-1)![0]).toBeCloseTo(100); expect(shown[0].points.at(-1)![1]).toBeCloseTo(110);
  const hidden = { ...doc, slots: doc.slots.map(slot => ({ ...slot, attachmentName: null })) };
  expect(posedPaths(hidden, poseAt(hidden, null, 0), hidden.skins[0])).toEqual([]);
});

test('a path follows its bone through an animation', () => {
  const base = createDoc(), anim = createAnimation('lift');
  anim.bones[base.bones[0].id] = { translate: [{ time: 0, x: 0, y: 0, curve: { type: 'linear' } }, { time: 1, x: 0, y: 80, curve: { type: 'linear' } }] };
  base.animations.push(anim);
  const doc = addPathSlot(base, base.bones[0].id);
  expect(posedPaths(doc, poseAt(doc, doc.animations[0], 1), doc.skins[0])[0].points[0][1]).toBeCloseTo(80);
});

test('a click close to the curve finds the path, a click beside it does not', () => {
  const base = createDoc(), doc = addPathSlot(base, base.bones[0].id);
  const paths = posedPaths(doc, poseAt(doc, null, 0), doc.skins[0]);
  const camera = { x: 0, y: 0, zoom: 1 }, view = { width: 200, height: 200 };
  expect(pathAt(paths, camera, view, 130, 103)).toBe(doc.slots[0].id);
  expect(pathAt(paths, camera, view, 130, 115)).toBeNull();
  expect(pathAt(paths, camera, view, 180, 100)).toBeNull();
});

test('a new path constraint starts with the modes that the Spine format assumes', () => {
  const { doc, tail } = tailDoc(), withPath = addPathSlot(doc, doc.bones[0].id);
  expect(pathConstraints(addPathConstraint(withPath, tail, withPath.slots[0].id))[0])
    .toMatchObject({ positionMode: 'percent', spacingMode: 'length', rotateMode: 'tangent' });
});

test.each([0, 12, 35])('a path made for a chain that bends %s° a bone leaves the bones where they were', turn => {
  const { doc, tail } = tailDoc(turn), before = origins(doc, tail);
  const withPath = addPathThroughBones(doc, tail);
  expect(withPath.slots[0].boneId).toBe(doc.bones[0].id);
  const after = origins(addPathConstraint(withPath, tail, withPath.slots[0].id), tail);
  after.forEach(([x, y], i) => expect(Math.hypot(x - before[i][0], y - before[i][1])).toBeLessThan(5));
});

test.each([0, 12, 35])('a path for a chain that bends evenly by %s° a bone needs only its two ends to shape it', turn => {
  const { doc, tail } = tailDoc(turn), withPath = addPathThroughBones(doc, tail);
  expect(posedPaths(withPath, poseAt(withPath, null, 0), withPath.skins[0])[0].points).toHaveLength(4);
});

test('a path for a chain that goes to and fro has a point at every turn', () => {
  const { doc, tail } = tailDoc(0);
  doc.bones.forEach((bone, i) => { if (i > 1) bone.rotation = i % 2 ? 80 : -80; });
  const withPath = addPathThroughBones(doc, tail), before = origins(doc, tail);
  const { points } = posedPaths(withPath, poseAt(withPath, null, 0), withPath.skins[0])[0];
  for (const [x, y] of before) expect(points.some(point => Math.hypot(point[0] - x, point[1] - y) < 1e-6)).toBe(true);
});

test('a path for one bone starts at the bone, and a closed one goes around it', () => {
  const { doc, tail } = tailDoc(), open = addPathThroughBones(doc, tail.slice(0, 1));
  const at = (next: SkeletonDoc) => posedPaths(next, poseAt(next, null, 0), next.skins[0])[0];
  expect(at(open).points[0][0]).toBeCloseTo(30); expect(at(open).points[0][1]).toBeCloseTo(40);
  const closed = at(addPathThroughBones(doc, tail.slice(0, 1), true));
  expect(closed.closed).toBe(true);
  // The bone runs from (30, 40) to (54, 40).
  const distances = closed.points.filter((_, i) => i % 3 === 0).map(([x, y]) => Math.hypot(x - 42, y - 40));
  for (const distance of distances) expect(distance).toBeCloseTo(distances[0]);
  expect(distances[0]).toBeGreaterThan(20);
});

test('a path for the root bone hangs on a bone that the constraint does not move', () => {
  const { doc } = tailDoc();
  expect(() => addPathThroughBones(doc, [doc.bones[0].id])).toThrow('root');
});
