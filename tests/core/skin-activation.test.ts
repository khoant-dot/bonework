import { expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { activeBoneFlags } from '../../src/core/skin-activation';
import { createAnimation, createBone, createDoc, createSkin, LINEAR } from '../../src/core/model';
import { buildDrawList } from '../../src/render/draw-list';
import { boneAt } from '../../src/render/overlay';
import { setupBounds } from '../../src/core/bounds';
import { buildDoc } from '../helpers/build';
import { addPathConstraint, addPathSlot } from '../../src/core/path-constraint';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

function rig() {
  const doc = buildDoc({
    bones: [['root', null], ['branch', 'root', { x: 100, skinRequired: true }],
      ['tip', 'branch', { x: 20, skinRequired: true }], ['unused', 'root', { x: 300, skinRequired: true }]],
    slots: [['base', 'root', { attachmentName: 'base' }], ['tip-slot', 'tip', { attachmentName: 'tip' }]],
    regions: [['base', 'base', { width: 10, height: 10 }], ['tip-slot', 'tip', { width: 10, height: 10 }]],
  });
  const visible = createSkin('visible'); visible.preserved.bones = ['tip'];
  const hidden = createSkin('hidden'); hidden.preserved.bones = ['missing', 7];
  doc.skins.push(visible, hidden);
  const anim = createAnimation('move');
  anim.bones[doc.bones[2].id] = { rotate: [{ time: 0, angle: 40, curve: LINEAR }] };
  anim.slots[doc.slots[1].id] = { attachment: [{ time: 0, name: null }] };
  doc.animations.push(anim);
  return doc;
}

test('skin bone membership activates ancestors, not unrelated bones or default skin memberships', () => {
  const doc = rig();
  doc.skins[0].preserved.bones = ['unused'];
  expect(activeBoneFlags(doc, doc.skins[0])).toEqual([true, false, false, true]);
  expect(activeBoneFlags(doc, doc.skins[1])).toEqual([true, true, true, false]);
  expect(activeBoneFlags(doc, doc.skins[2])).toEqual([true, false, false, false]);
  expect(activeBoneFlags(doc, null)).toEqual([true, false, false, false]);
});

test('inactive bone and slot timelines do not apply; repeated skin switches restore the right pose', () => {
  const doc = rig(), before = JSON.stringify(doc);
  for (const index of [1, 2, 0, 1]) {
    const pose = poseAt(doc, doc.animations[0], 0, doc.skins[index]);
    expect(pose.locals[2].rotation).toBe(index === 1 ? 40 : 0);
    expect(pose.slots[1].attachmentKey).toBe(index === 1 ? null : 'tip');
    expect(pose.activeBones[2]).toBe(index === 1);
  }
  expect(JSON.stringify(doc)).toBe(before);
});

test('rendering, fit bounds and hit testing hide inactive bones even with default attachment fallback', () => {
  const doc = rig();
  const hidden = poseAt(doc, null, 0, doc.skins[2]), visible = poseAt(doc, null, 0, doc.skins[1]);
  expect(buildDrawList(doc, hidden, doc.skins[2], () => true).map(command => command.texture)).toEqual(['base']);
  expect(buildDrawList(doc, visible, doc.skins[1], () => true).map(command => command.texture)).toEqual(['base', 'tip']);
  expect(setupBounds(doc, doc.skins[2])).toEqual({ x: -5, y: -5, width: 10, height: 10 });
  expect(setupBounds(doc, doc.skins[1]).width).toBe(130);
  const camera = { x: 0, y: 0, zoom: 1 }, view = { width: 400, height: 300 };
  expect(boneAt(doc, hidden, camera, view, 320, 150)).toBeNull();
  expect(boneAt(doc, visible, camera, view, 320, 150)).toBe(2);
});

test('an inactive clipping slot neither starts clipping nor prevents an existing clip from ending', () => {
  const doc = rig();
  const slot = doc.slots[1];
  doc.skins[0].entries[1].attachment = { type: 'preserved', spineType: 'clipping', raw: {
    type: 'clipping', end: 'base', vertexCount: 3, vertices: [0, 0, 1, 0, 0, 1],
  } };
  const pose = poseAt(doc, null, 0, doc.skins[0]); pose.drawOrder = [1, 0];
  const rendered = buildDrawList(doc, pose, doc.skins[0], () => true);
  expect(rendered[0].indices).toHaveLength(6);
  expect(rendered[0].texture).toBe('base');
  // The clip's end slot can itself be inactive. It must still end the clip there.
  const clipSlot = { ...slot, id: 'clip-slot', name: 'clip-slot', boneId: doc.bones[0].id, attachmentName: 'clip' };
  doc.slots = [clipSlot, slot, doc.slots[0]];
  doc.skins[0].entries.push({ slotId: clipSlot.id, key: 'clip', attachment: { type: 'preserved', spineType: 'clipping', raw: {
    type: 'clipping', end: slot.name, vertexCount: 3, vertices: [0, 0, 1, 0, 0, 1],
  } } });
  const next = { ...doc };
  expect(buildDrawList(next, poseAt(next, null, 0), next.skins[0], () => true)[0].indices).toHaveLength(6);
});

test.each(['ik', 'transform'] as const)('%s requires an active target and matching constraint skin membership', section => {
  const doc = rig();
  const follower = createBone('follower', doc.bones[0].id, { length: 10 }); doc.bones.push(follower);
  doc.extras[section] = [{ name: 'follow', bones: ['follower'], target: 'tip', skin: true,
    ...(section === 'transform' ? { rotateMix: 0, translateMix: 1, scaleMix: 0, shearMix: 0 } : {}) }];
  doc.bones[2].y = 50;
  const read = (skinIndex: number) => {
    const pose = poseAt(doc, null, 0, doc.skins[skinIndex]);
    return section === 'ik' ? pose.locals[4].rotation : pose.world[4].worldX;
  };
  expect(read(1)).toBe(0); // Target active, constraint absent from this skin.
  doc.skins[1].preserved[section] = ['follow'];
  doc.skins[2].preserved[section] = ['follow'];
  expect(read(2)).toBe(0); // Constraint listed, target inactive.
  expect(read(1)).toBeGreaterThan(0);
  expect(read(0)).toBe(0);
});

test('path constraints stop when the path slot bone is inactive and resume on the matching skin', () => {
  const base = rig();
  const follower = createBone('follower', base.bones[0].id, { x: -50, length: 10 }); base.bones.push(follower);
  const withPath = addPathSlot(base, base.bones[2].id);
  const doc = addPathConstraint(withPath, [follower.id], withPath.slots.at(-1)!.id);
  expect(poseAt(doc, null, 0, doc.skins[0]).world[4].worldX).toBe(-50);
  expect(poseAt(doc, null, 0, doc.skins[1]).world[4].worldX).toBeCloseTo(120);
  expect(poseAt(doc, null, 0, doc.skins[2]).world[4].worldX).toBe(-50);
  const imported = readSpineJson(writeSpineJson(doc)).doc;
  expect(poseAt(imported, null, 0, imported.skins[1]).world[4].worldX).toBeCloseTo(120);
});

test('bones below a bone that the skin leaves out are off too, as in Spine', () => {
  const doc = createDoc(), root = doc.bones[0].id;
  const arm = createBone('arm', root, { length: 20 }), hand = createBone('hand', arm.id, { x: 20 }), finger = createBone('finger', hand.id, { x: 5 });
  doc.bones.push(arm, hand, finger, createBone('leg', root));
  arm.skinRequired = true;
  const red = createSkin('red'); red.preserved.bones = ['arm']; doc.skins.push(red);
  expect(activeBoneFlags(doc, doc.skins[0])).toEqual([true, false, false, false, true]);
  expect(activeBoneFlags(doc, red)).toEqual([true, true, true, true, true]);
  // A deeper bone that a skin names brings its parents along.
  finger.skinRequired = true; doc.skins[0].preserved.bones = ['finger'];
  expect(activeBoneFlags(doc, doc.skins[0])).toEqual([true, true, true, true, true]);
});
