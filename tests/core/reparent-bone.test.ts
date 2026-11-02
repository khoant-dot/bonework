import { expect, test } from 'vitest';
import { reparentBone } from '../../src/core/edit-bones';
import { createAnimation, LINEAR, type SkeletonDoc, type TransformMode } from '../../src/core/model';
import { createSetupPose, updateWorldTransforms } from '../../src/core/pose';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { readSpineJson } from '../../src/io/spine-json/read';
import { buildDoc } from '../helpers/build';

function worldByName(doc: SkeletonDoc) {
  const pose = createSetupPose(doc); updateWorldTransforms(doc, pose);
  return Object.fromEntries(doc.bones.map((bone, i) => [bone.name, pose.world[i]]));
}

const modes: TransformMode[] = ['normal', 'onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection'];
test.each(modes)('reparent preserves all setup world matrices with %s inheritance, reflections and shear', mode => {
  for (let sample = 0; sample < 20; sample++) {
    const sign = sample % 2 ? -1 : 1;
    const doc = buildDoc({ bones: [
      ['root', null, { rotation: -23, x: 9, scaleY: 1.4 }],
      ['old', 'root', { rotation: 35 + sample * 9, scaleX: -1.4, scaleY: .8, shearY: 17 }],
      ['arm', 'old', { transformMode: mode, x: 23, y: -31, rotation: 61, scaleX: sign * .6, scaleY: sample % 3 ? -1.8 : 0, shearX: 8, shearY: -21 }],
      ['tip', 'arm', { x: 42, rotation: 19, transformMode: modes[sample % 5] }],
      ['new', 'root', { x: -68, y: 29, rotation: -81 + sample * 11, scaleX: sign * 2.1, scaleY: .7, shearX: -12, shearY: 22 }],
    ] });
    const before = worldByName(doc), original = JSON.stringify(doc), arm = doc.bones[2], parent = doc.bones[4];
    const next = reparentBone(doc, arm.id, parent.id), after = worldByName(next);
    for (const name of Object.keys(before)) for (const property of Object.keys(before[name]) as (keyof typeof before[string])[])
      expect(after[name][property], `${name}.${property}, sample ${sample}`).toBeCloseTo(before[name][property], 8);
    expect(next.bones.find(b => b.id === arm.id)?.parentId).toBe(parent.id);
    expect(next.bones.indexOf(parent)).toBeLessThan(next.bones.findIndex(b => b.id === arm.id));
    expect(JSON.stringify(doc)).toBe(original);
    const roundtrip = worldByName(readSpineJson(writeSpineJson(next)).doc);
    for (const name of Object.keys(before)) for (const property of Object.keys(before[name]) as (keyof typeof before[string])[])
      expect(roundtrip[name][property]).toBeCloseTo(before[name][property], 3);
  }
});

test('reparent rejects cycles, root moves, singular parents and broken two-bone IK chains atomically', () => {
  const doc = buildDoc({ bones: [['root', null], ['arm', 'root'], ['tip', 'arm'], ['target', 'root'], ['zero', 'root', { scaleX: 0 }]] });
  const [root, arm, tip, target, zero] = doc.bones;
  doc.extras.ik = [{ name: 'reach', bones: ['arm', 'tip'], target: 'target' }];
  const original = JSON.stringify(doc);
  expect(() => reparentBone(doc, arm.id, tip.id)).toThrow('descendants');
  expect(() => reparentBone(doc, arm.id, arm.id)).toThrow('itself');
  expect(() => reparentBone(doc, root.id, target.id)).toThrow('root');
  expect(() => reparentBone(doc, arm.id, zero.id)).toThrow('zero scale');
  expect(() => reparentBone(doc, tip.id, target.id)).toThrow('IK constraint');
  expect(reparentBone(doc, arm.id, root.id)).toBe(doc);
  expect(JSON.stringify(doc)).toBe(original);
});

test('weighted influences, slots, skins, constraints and animation keys survive bone array reordering', () => {
  const doc = readSpineJson(JSON.stringify({ skeleton: { spine: '3.8.75' },
    bones: [{ name: 'root' }, { name: 'arm', parent: 'root', x: 40 }, { name: 'new', parent: 'root', rotation: 45 }],
    slots: [{ name: 'mesh', bone: 'arm', attachment: 'mesh' }],
    skins: [{ name: 'default', attachments: { mesh: { mesh: { type: 'mesh', uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2], hull: 3,
      vertices: [1, 1, 0, 0, 1, 1, 1, 10, 0, 1, 1, 2, 0, 10, 1] } } } }],
  })).doc;
  const arm = doc.bones[1], parent = doc.bones[2], anim = createAnimation('move');
  anim.bones[arm.id] = { rotate: [{ time: .5, angle: 37, curve: LINEAR }] }; doc.animations.push(anim);
  doc.skins[0].preserved.bones = ['arm']; doc.extras.transform = [{ name: 'follow', bones: ['arm'], target: 'new' }];
  const next = reparentBone(doc, arm.id, parent.id);
  expect(next.animations).toBe(doc.animations); expect(next.slots).toBe(doc.slots);
  expect(next.skins).toBe(doc.skins); expect(next.extras).toBe(doc.extras);
  const exported = JSON.parse(writeSpineJson(next));
  expect(exported.bones.map((b: { name: string }) => b.name)).toEqual(['root', 'new', 'arm']);
  expect(exported.skins[0].attachments.mesh.mesh.vertices).toEqual([1, 2, 0, 0, 1, 1, 2, 10, 0, 1, 1, 1, 0, 10, 1]);
  expect(exported.animations.move.bones.arm.rotate[0].angle).toBe(37);
  expect(exported.transform[0].target).toBe('new');
});

test.each(['path', 'clipping', 'boundingbox'])('reparent remaps preserved weighted %s indices without touching deform data', spineType => {
  const doc = buildDoc({ bones: [['root', null], ['arm', 'root', { x: 10 }], ['new', 'root', { x: 60 }]], slots: [['shape', 'arm']] });
  const vertices = [1, 1, 0, 0, 1, 1, 1, 10, 0, 1, 1, 2, 0, 10, 1];
  doc.skins[0].entries.push({ slotId: doc.slots[0].id, key: 'shape', attachment: { type: 'preserved', spineType,
    raw: { type: spineType, vertexCount: 3, vertices, lengths: [1, 2], end: 'shape' } } });
  const next = reparentBone(doc, doc.bones[1].id, doc.bones[2].id);
  const exported = JSON.parse(writeSpineJson(next));
  expect(exported.skins[0].attachments.shape.shape.vertices).toEqual([1, 2, 0, 0, 1, 1, 2, 10, 0, 1, 1, 1, 0, 10, 1]);
  expect(doc.skins[0].entries[0].attachment).toMatchObject({ raw: { vertices } });
  expect(exported.skins[0].attachments.shape.shape.lengths).toEqual([1, 2]);
});
