import { expect, test } from 'vitest';
import { createAnimation, LINEAR, type SkeletonDoc } from '../../src/core/model';
import { buildDoc } from '../helpers/build';
import { comparePoses } from '../helpers/pose-compare';

// A fresh doc per call, so that two docs share no objects and each can be changed before it is compared.
function makeDoc(edit: (doc: SkeletonDoc) => void = () => {}): SkeletonDoc {
  const doc = buildDoc({
    bones: [['root', null], ['arm', 'root', { x: 10 }], ['tip', 'arm', { x: 5 }]],
    slots: [['a', 'arm', { attachmentName: 'a' }], ['b', 'root']],
    regions: [['a', 'a', { width: 10, height: 4 }], ['b', 'b']],
  });
  const anim = createAnimation('wave');
  anim.bones[doc.bones[1].id] = { rotate: [{ time: 0, angle: 0, curve: LINEAR }, { time: 1, angle: 90, curve: LINEAR }] };
  doc.animations.push(anim);
  edit(doc);
  return doc;
}

test('identical docs do not differ', () => {
  expect(comparePoses(makeDoc(), makeDoc())).toMatchObject({ maxPos: 0, maxMatrix: 0, drawOrderMismatches: 0 });
});
test('a moved bone shows in maxPos and names the bone', () => {
  const diff = comparePoses(makeDoc(), makeDoc(d => { d.bones[2].x = 5.5; }));
  expect(diff.maxPos).toBeCloseTo(0.5, 9);
  expect(diff.maxMatrix).toBe(0);
  expect(diff.worst).toContain('setup bone tip');
});
test('a changed key shows in the matrix at the sampled frames only', () => {
  const diff = comparePoses(makeDoc(), makeDoc(d => { d.animations[0].bones[d.bones[1].id].rotate![1].angle = 91; }));
  expect(diff.maxMatrix).toBeGreaterThan(1e-3);
  expect(diff.worst).toContain('wave@1');
});
test('attachment vertices are compared', () => {
  const diff = comparePoses(makeDoc(), makeDoc(d => {
    const att = d.skins[0].entries[0].attachment;
    if (att.type === 'region') att.width = 11;
  }));
  expect(diff.maxPos).toBeCloseTo(0.5, 9);
  expect(diff.worst).toContain('attachment a/a');
});
test('frames with another draw order are counted', () => {
  const diff = comparePoses(makeDoc(), makeDoc(d => {
    d.animations[0].drawOrder = [{ time: 0.5, order: [d.slots[1].id, d.slots[0].id] }];
  }));
  // 30 fps over 1 s: frames 15..30 are at or after 0.5 s.
  expect(diff.drawOrderMismatches).toBe(16);
});
test('a missing animation is an error', () => {
  expect(() => comparePoses(makeDoc(), makeDoc(d => { d.animations[0].name = 'other'; }))).toThrow(/wave/);
});
