import { expect, test } from 'vitest';
import { addIkConstraint, changeIkConstraint } from '../../src/core/edit-ik';
import { ikConstraints } from '../../src/core/ik';
import { createBone, createDoc } from '../../src/core/model';
import { addPathConstraint, addPathSlot, changePathConstraint, pathConstraints } from '../../src/core/path-constraint';
import { addTransformConstraint, changeTransformConstraint, transformConstraints } from '../../src/core/transform-constraint';

/** root → a → b → c, and beside them t and u. */
function rig() {
  const doc = createDoc(), root = doc.bones[0].id;
  const a = createBone('a', root, { length: 20 }), b = createBone('b', a.id, { x: 20, length: 20 }), c = createBone('c', b.id, { x: 20, length: 20 });
  const t = createBone('t', root, { x: 60 }), u = createBone('u', root, { x: 80 });
  doc.bones.push(a, b, c, t, u);
  return { doc, root, a: a.id, b: b.id, c: c.id, t: t.id, u: u.id };
}
const names = (doc: ReturnType<typeof rig>['doc'], ids: readonly string[]) => ids.map(id => doc.bones.find(bone => bone.id === id)!.name);

test('a transform constraint takes several bones, parents first however they were picked', () => {
  const { doc, a, b, c, t } = rig();
  const next = addTransformConstraint(doc, [c, a, b, a], t);
  expect(names(next, transformConstraints(next)[0].boneIds)).toEqual(['a', 'b', 'c']);
});

test('bones are added to and taken from a transform constraint afterwards', () => {
  const { doc, a, b, c, t } = rig();
  const one = addTransformConstraint(doc, [b], t);
  const more = changeTransformConstraint(one, 'transform', { boneIds: [b, c, a] });
  expect(more.extras.transform![0]).toMatchObject({ bones: ['a', 'b', 'c'], target: 't', rotateMix: 1 });
  expect(more.extras.transform![0]).not.toHaveProperty('boneIds');
  expect(() => changeTransformConstraint(more, 'transform', { boneIds: [] })).toThrow('at least one bone');
  expect(() => changeTransformConstraint(more, 'transform', { boneIds: [a, t] })).toThrow('Choose different target and constrained bones.');
});

test('a path constraint takes several bones and can be moved to another path', () => {
  const { doc, root, a, b, c, t } = rig();
  let next = addPathSlot(addPathSlot(doc, root), t);
  const [first, second] = next.slots.map(slot => slot.id);
  next = addPathConstraint(next, [b, a], first);
  expect(names(next, pathConstraints(next)[0].boneIds)).toEqual(['a', 'b']);
  next = changePathConstraint(next, 'pathConstraint', { boneIds: [a, b, c], targetSlotId: second });
  expect(next.extras.path![0]).toMatchObject({ bones: ['a', 'b', 'c'], target: 'path2' });
  expect(next.extras.path![0]).not.toHaveProperty('targetSlotId');
  expect(() => changePathConstraint(next, 'pathConstraint', { boneIds: [a, t] })).toThrow('outside the constrained bone branch');
  expect(() => changePathConstraint(next, 'pathConstraint', { boneIds: [] })).toThrow('Choose constrained bones');
  const plain = { ...next, slots: [...next.slots, { ...next.slots[0], id: 'plain', name: 'plain' }] };
  expect(() => changePathConstraint(plain, 'pathConstraint', { targetSlotId: 'plain' })).toThrow('path attachment');
});

test('an IK changes between one bone and a chain of two', () => {
  const { doc, a, b, c, t, u } = rig();
  const one = addIkConstraint(doc, [a], t);
  const chain = changeIkConstraint(one, 'ik', { boneIds: [a, b] });
  expect(names(chain, ikConstraints(chain)[0].boneIds)).toEqual(['a', 'b']);
  expect(chain.extras.ik![0]).not.toHaveProperty('boneIds');
  expect(names(chain, ikConstraints(changeIkConstraint(chain, 'ik', { boneIds: [b] }))[0].boneIds)).toEqual(['b']);
  expect(() => changeIkConstraint(one, 'ik', { boneIds: [a, c] })).toThrow('direct child');
  expect(() => changeIkConstraint(one, 'ik', { boneIds: [t] })).toThrow('inside the constrained chain');
  expect(changeIkConstraint(one, 'ik', { boneIds: [t], targetId: u }).extras.ik![0]).toMatchObject({ bones: ['t'], target: 'u' });
});

test('a local transform constraint leaves the root bone out, because games stop on it', () => {
  const doc = createDoc(), root = doc.bones[0].id;
  doc.bones.push(createBone('a', root, { x: 10 }), createBone('b', root, { x: 50 }));
  const [, a, b] = doc.bones.map(bone => bone.id);
  const world = addTransformConstraint(doc, [root, a], b);
  expect(() => changeTransformConstraint(world, 'transform', { local: true })).toThrow('"root"');
  const local = changeTransformConstraint(addTransformConstraint(doc, [a], b), 'transform', { local: true });
  expect(() => changeTransformConstraint(local, 'transform', { boneIds: [root, a] })).toThrow('"root"');
  // Other changes of a file that has it already still work, and so does the way out.
  const loaded = structuredClone(world);
  (loaded.extras.transform![0] as { local?: boolean }).local = true;
  expect(transformConstraints(changeTransformConstraint(loaded, 'transform', { rotateMix: 0.5 }))[0].rotateMix).toBe(0.5);
  expect(transformConstraints(changeTransformConstraint(loaded, 'transform', { boneIds: [a] }))[0].boneIds).toEqual([a]);
});
