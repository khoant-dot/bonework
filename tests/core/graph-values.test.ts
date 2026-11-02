import { expect, test } from 'vitest';
import { createAnimation, createDoc } from '../../src/core/model';
import { setBoneGraphKeyValue } from '../../src/core/edit-animation';
import { poseAt } from '../../src/core/animation';
import { writeSpineJson } from '../../src/io/spine-json/write';

test('graph edits posed key values while storing Spine offsets and multipliers', () => {
  const doc = createDoc();
  doc.bones[0].x = 10; doc.bones[0].rotation = 20; doc.bones[0].scaleX = 2;
  const anim = createAnimation('move');
  anim.bones[doc.bones[0].id] = {
    translate: [{ time: 0, x: 0, y: 0, curve: { type: 'linear' } }],
    rotate: [{ time: 0, angle: 0, curve: { type: 'linear' } }],
    scale: [{ time: 0, x: 1, y: 1, curve: { type: 'linear' } }],
  };
  doc.animations.push(anim);
  const moved = setBoneGraphKeyValue(doc, anim.id, doc.bones[0].id, 'translate', 0, 'x', 25);
  const rotated = setBoneGraphKeyValue(moved, anim.id, doc.bones[0].id, 'rotate', 0, 'rotation', 90);
  const scaled = setBoneGraphKeyValue(rotated, anim.id, doc.bones[0].id, 'scale', 0, 'scaleX', 3);
  const pose = poseAt(scaled, scaled.animations[0], 0);
  expect(pose.locals[0]).toMatchObject({ x: 25, rotation: 90, scaleX: 3 });
  const out = JSON.parse(writeSpineJson(scaled)).animations.move.bones.root;
  expect(out.translate[0].x).toBe(15);
  expect(out.rotate[0].angle).toBe(70);
  expect(out.scale[0].x).toBe(1.5);
});
