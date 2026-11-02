import { expect, test } from 'vitest';
import { addBoneFromDrag, changeBone } from '../../src/core/edit-bones';
import { createBone, createDoc } from '../../src/core/model';
import { createSetupPose, transformPoint, updateWorldTransforms } from '../../src/core/pose';

test('drag creates a child bone in its parent local space, including rotation and scale', () => {
  const doc = createDoc();
  const parent = createBone('arm', doc.bones[0].id, { x: 10, y: 20, rotation: 90, scaleX: 2, scaleY: 3 });
  doc.bones.push(parent);
  const { doc: next, bone } = addBoneFromDrag(doc, parent.id, [10, 30], [10, 50]);
  expect(bone.parentId).toBe(parent.id);
  expect(bone.x).toBeCloseTo(5); expect(bone.y).toBeCloseTo(0);
  expect(bone.rotation).toBeCloseTo(0); expect(bone.length).toBeCloseTo(10);
  const pose = createSetupPose(next); updateWorldTransforms(next, pose);
  expect(transformPoint(pose.world[2], bone.length, 0)).toEqual([10, 50]);
  expect(doc.bones).toHaveLength(2); // source document was not mutated
});

test('bone names stay unique and property edits keep hierarchy', () => {
  const doc = createDoc();
  const one = addBoneFromDrag(doc, doc.bones[0].id, [0, 0], [10, 0]);
  const two = addBoneFromDrag(one.doc, one.bone.id, [10, 0], [10, 20]);
  expect([one.bone.name, two.bone.name]).toEqual(['bone', 'bone2']);
  const renamed = changeBone(two.doc, two.bone.id, { name: 'hand', length: 12 });
  expect(renamed.bones[2]).toMatchObject({ name: 'hand', length: 12, parentId: one.bone.id });
  expect(() => changeBone(renamed, two.bone.id, { name: 'bone' })).toThrow('already used');
  expect(() => changeBone(renamed, two.bone.id, { length: -1 })).toThrow('cannot be negative');
});
