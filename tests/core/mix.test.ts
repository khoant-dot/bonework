import { describe, expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { parseColor, WHITE } from '../../src/core/color';
import { poseDeformAt } from '../../src/core/deform';
import { layeredPoseAt, mixedPoseAt, mixPreviewSample } from '../../src/core/mix';
import {
  createAnimation,
  createBone,
  createDoc,
  createRegion,
  createSlot,
  LINEAR,
  type MeshAttachment,
} from '../../src/core/model';

function makeRig() {
  const doc = createDoc();
  const root = doc.bones[0];
  const body = createBone('body', root.id, { x: 10, y: 5, rotation: 10, length: 40 });
  const arm = createBone('arm', body.id, { x: 40, y: 0, rotation: 0, length: 30 });
  const target = createBone('target', root.id, { x: 60, y: 20 });
  doc.bones.push(body, arm, target);

  const sprite = createSlot('sprite', body.id, { attachmentName: 'a' });
  const badge = createSlot('badge', root.id, { attachmentName: 'b' });
  doc.slots.push(sprite, badge);
  const mesh: MeshAttachment = {
    type: 'mesh',
    name: 'mesh',
    color: WHITE,
    uvs: [0, 0, 1, 0, 1, 1, 0, 1],
    triangles: [0, 1, 2, 0, 2, 3],
    vertices: { weighted: false, xy: [0, 0, 10, 0, 10, 10, 0, 10] },
    hull: 4,
  };
  doc.skins[0].entries.push(
    { slotId: sprite.id, key: 'a', attachment: createRegion('a') },
    { slotId: sprite.id, key: 'alt', attachment: createRegion('alt') },
    { slotId: badge.id, key: 'b', attachment: mesh },
  );
  return { doc, root, body, arm, target, sprite, badge, mesh };
}

describe('animation mixing', () => {
  test('mixPreviewSample advances source from playhead and blends cleanly with zero duration', () => {
    const { doc, sprite } = makeRig();
    const warm = createAnimation('Warm');
    warm.slots[sprite.id] = {
      color: [
        { time: 0, color: parseColor('ff0000'), curve: LINEAR },
        { time: 2, color: parseColor('ffff00'), curve: LINEAR },
      ],
    };
    const blue = createAnimation('Blue');
    blue.slots[sprite.id] = {
      color: [
        { time: 0, color: parseColor('0000ff'), curve: LINEAR },
        { time: 2, color: parseColor('0000ff'), curve: LINEAR },
      ],
    };
    doc.animations.push(warm, blue);

    const start = mixPreviewSample('crossfade', warm, 0.5, blue, 0, 20 / 30, 1);
    expect(start).toEqual({ fromTime: 0.5, toTime: 0, alpha: 0 });
    const startPose = mixedPoseAt(doc, { mode: 'crossfade', from: warm, to: blue, ...start });
    expect(Math.round(startPose.slots[0].color.r * 255)).toBe(255);
    expect(Math.round(startPose.slots[0].color.g * 255)).toBe(64);
    expect(Math.round(startPose.slots[0].color.b * 255)).toBe(0);

    const mid = mixPreviewSample('crossfade', warm, 0.5, blue, 10 / 30, 20 / 30, 1);
    expect(mid.alpha).toBeCloseTo(0.5, 6);
    const midPose = mixedPoseAt(doc, { mode: 'crossfade', from: warm, to: blue, ...mid });
    expect(Math.round(midPose.slots[0].color.r * 255)).toBe(128);
    expect(Math.round(midPose.slots[0].color.g * 255)).toBe(53);
    expect(Math.round(midPose.slots[0].color.b * 255)).toBe(128);

    const instant = mixPreviewSample('crossfade', warm, 0.5, blue, 0, 0, 1);
    expect(instant.alpha).toBe(1);
    const instantPose = mixedPoseAt(doc, { mode: 'crossfade', from: warm, to: blue, ...instant });
    expect(Math.round(instantPose.slots[0].color.r * 255)).toBe(0);
    expect(Math.round(instantPose.slots[0].color.b * 255)).toBe(255);
  });

  test('crossfade blends bone rotate shortest arc, translate, scale sign flip, shear, and unkeyed return to setup', () => {
    const { doc, body, arm } = makeRig();
    const a = createAnimation('A');
    a.bones[body.id] = {
      rotate: [{ time: 0, angle: 170, curve: LINEAR }],
      translate: [{ time: 0, x: 20, y: 0, curve: LINEAR }],
      scale: [{ time: 0, x: 2, y: 1, curve: LINEAR }],
      shear: [{ time: 0, x: 10, y: 0, curve: LINEAR }],
    };
    a.bones[arm.id] = { translate: [{ time: 0, x: 30, y: 10, curve: LINEAR }] };

    const b = createAnimation('B');
    b.bones[body.id] = {
      rotate: [{ time: 0, angle: -170, curve: LINEAR }],
      translate: [{ time: 0, x: 40, y: 20, curve: LINEAR }],
      scale: [{ time: 0, x: -2, y: 3, curve: LINEAR }],
      shear: [{ time: 0, x: -10, y: 20, curve: LINEAR }],
    };

    const mid = mixedPoseAt(doc, { mode: 'crossfade', from: a, fromTime: 0, to: b, toTime: 0, alpha: 0.5 });
    const bodyLocal = mid.locals[1];
    // setup 10 + 170 = 180 -> setup 10 - 170 = -160; shortest arc is +20 deg, midpoint = 190 deg
    expect(bodyLocal.rotation).toBeCloseTo(190, 5);
    expect(bodyLocal.x).toBeCloseTo(10 + 30, 5);
    expect(bodyLocal.y).toBeCloseTo(5 + 10, 5);
    // Spine ScaleTimeline sign preservation: from=+2, to=-2 flips sign to -2 without passing through 0
    expect(bodyLocal.scaleX).toBeCloseTo(-2, 5);
    expect(bodyLocal.scaleY).toBeCloseTo(2, 5);
    expect(bodyLocal.shearX).toBeCloseTo(0, 5);
    expect(bodyLocal.shearY).toBeCloseTo(10, 5);
    // arm is keyed only in A: crossfade fades back halfway toward setup (x=40, y=0)
    expect(mid.locals[2].x).toBeCloseTo(40 + 15, 5);
    expect(mid.locals[2].y).toBeCloseTo(5, 5);
  });

  test('layer mode applies overlay-keyed channels and preserves base-only transforms, slot colors, attachments and deform', () => {
    const { doc, body, arm, sprite, badge, mesh } = makeRig();
    const base = createAnimation('Base');
    base.bones[body.id] = { translate: [{ time: 0, x: 10, y: 0, curve: LINEAR }] };
    base.slots[sprite.id] = {
      color: [{ time: 0, color: parseColor('ff0000'), curve: LINEAR }],
      attachment: [{ time: 0, name: 'alt' }],
    };
    base.preserved.deform = {
      default: { badge: { b: [{ time: 0, vertices: [4, 0, 4, 0, 4, 0, 4, 0] }] } },
    };

    const overlay = createAnimation('Overlay');
    overlay.bones[arm.id] = { rotate: [{ time: 0, angle: 60, curve: LINEAR }] };

    const pose = mixedPoseAt(doc, { mode: 'layer', from: base, fromTime: 0, to: overlay, toTime: 0, alpha: 0.5 });
    expect(pose.locals[1].x).toBeCloseTo(20, 5); // base body translate preserved
    expect(pose.locals[2].rotation).toBeCloseTo(30, 5); // overlay arm rotate blended 50%
    expect(pose.slots[0].color.r).toBeCloseTo(1, 5);
    expect(pose.slots[0].color.g).toBeCloseTo(0, 5);
    expect(pose.slots[0].attachmentKey).toBe('alt');
    const deform = poseDeformAt(pose.deformContext, 'default', 'badge', 'b', mesh)!;
    expect(deform[0]).toBeCloseTo(4, 5);

    // When overlay also keys deform, layer blends base deform -> overlay deform
    overlay.preserved.deform = {
      default: { badge: { b: [{ time: 0, vertices: [10, 2, 10, 2, 10, 2, 10, 2] }] } },
    };
    const pose2 = mixedPoseAt(doc, { mode: 'layer', from: base, fromTime: 0, to: overlay, toTime: 0, alpha: 0.5 });
    const deform2 = poseDeformAt(pose2.deformContext, 'default', 'badge', 'b', mesh)!;
    expect(deform2[0]).toBeCloseTo(7, 5);
    expect(deform2[1]).toBeCloseTo(1, 5);
  });

  test('crossfade mixes IK constraint mix and deform offsets smoothly and matches endpoints exactly', () => {
    const { doc, body, target, badge, mesh } = makeRig();
    doc.extras.ik = [{ name: 'ik', order: 0, bones: [body.name], target: target.name, mix: 0, bendPositive: true }];
    const a = createAnimation('A');
    a.preserved.ik = { ik: [{ time: 0, mix: 0 }] };
    a.preserved.deform = { default: { badge: { b: [{ time: 0, vertices: [0, 0, 0, 0, 0, 0, 0, 0] }] } } };
    const b = createAnimation('B');
    b.preserved.ik = { ik: [{ time: 0, mix: 1 }] };
    b.preserved.deform = { default: { badge: { b: [{ time: 0, vertices: [8, 4, 8, 4, 8, 4, 8, 4] }] } } };

    const at0 = mixedPoseAt(doc, { mode: 'crossfade', from: a, fromTime: 0, to: b, toTime: 0, alpha: 0 });
    const at1 = mixedPoseAt(doc, { mode: 'crossfade', from: a, fromTime: 0, to: b, toTime: 0, alpha: 1 });
    const atHalf = mixedPoseAt(doc, { mode: 'crossfade', from: a, fromTime: 0, to: b, toTime: 0, alpha: 0.5 });

    const expectedA = poseAt(doc, a, 0);
    const expectedB = poseAt(doc, b, 0);
    expect(at0.locals[1].rotation).toBeCloseTo(expectedA.locals[1].rotation, 5);
    expect(at1.locals[1].rotation).toBeCloseTo(expectedB.locals[1].rotation, 5);
    expect(atHalf.locals[1].rotation).toBeCloseTo((expectedA.locals[1].rotation + expectedB.locals[1].rotation) / 2, 4);

    const defHalf = poseDeformAt(atHalf.deformContext, 'default', 'badge', 'b', mesh)!;
    expect(defHalf[0]).toBeCloseTo(4, 5);
    expect(defHalf[1]).toBeCloseTo(2, 5);
  });

  test('crossfade switches attachment and draw order for alpha > 0 and restores source at alpha = 0', () => {
    const { doc, sprite, badge } = makeRig();
    const a = createAnimation('A');
    a.slots[sprite.id] = { attachment: [{ time: 0, name: 'alt' }] };
    a.drawOrder = [{ time: 0, order: [badge.id, sprite.id] }];
    const b = createAnimation('B');
    b.slots[sprite.id] = { attachment: [{ time: 0, name: 'a' }] };

    const p0 = mixedPoseAt(doc, { mode: 'crossfade', from: a, fromTime: 0, to: b, toTime: 0, alpha: 0 });
    expect(p0.slots[0].attachmentKey).toBe('alt');
    expect(p0.drawOrder).toEqual([1, 0]);

    const pMid = mixedPoseAt(doc, { mode: 'crossfade', from: a, fromTime: 0, to: b, toTime: 0, alpha: 0.25 });
    expect(pMid.slots[0].attachmentKey).toBe('a');
    expect(pMid.drawOrder).toEqual([0, 1]);
  });

  test('additive mode stacks bone rotate, translate, scale, shear, and deform onto base pose (Spine 3.8 MixBlend.add)', () => {
    const { doc, body, badge, mesh } = makeRig();
    const base = createAnimation('Base');
    base.bones[body.id] = {
      rotate: [{ time: 0, angle: 20, curve: LINEAR }],
      translate: [{ time: 0, x: 15, y: -5, curve: LINEAR }],
      scale: [{ time: 0, x: 1.5, y: 1.2, curve: LINEAR }],
      shear: [{ time: 0, x: 4, y: 2, curve: LINEAR }],
    };
    base.preserved.deform = {
      default: { badge: { b: [{ time: 0, vertices: [4, 2, 4, 2, 4, 2, 4, 2] }] } },
    };

    const add = createAnimation('Add');
    add.bones[body.id] = {
      rotate: [{ time: 0, angle: 30, curve: LINEAR }],
      translate: [{ time: 0, x: 10, y: 8, curve: LINEAR }],
      scale: [{ time: 0, x: 1.4, y: 0.8, curve: LINEAR }],
      shear: [{ time: 0, x: 6, y: -4, curve: LINEAR }],
    };
    add.preserved.deform = {
      default: { badge: { b: [{ time: 0, vertices: [6, -2, 6, -2, 6, -2, 6, -2] }] } },
    };

    const half = mixedPoseAt(doc, { mode: 'additive', from: base, fromTime: 0, to: add, toTime: 0, alpha: 0.5 });
    const full = mixedPoseAt(doc, { mode: 'additive', from: base, fromTime: 0, to: add, toTime: 0, alpha: 1 });

    // setup.rotation=10, base=+20 -> 30; add +30*0.5 = 45, +30*1 = 60
    expect(half.locals[1].rotation).toBeCloseTo(45, 5);
    expect(full.locals[1].rotation).toBeCloseTo(60, 5);
    // setup=(10,5), base=(+15,-5)->(25,0); add (+10,+8)*alpha
    expect(half.locals[1].x).toBeCloseTo(30, 5);
    expect(half.locals[1].y).toBeCloseTo(4, 5);
    expect(full.locals[1].x).toBeCloseTo(35, 5);
    expect(full.locals[1].y).toBeCloseTo(8, 5);
    // setup scale=(1,1), base=(1.5,1.2); add target=(1.4,0.8) -> delta (+0.4,-0.2)*alpha
    expect(half.locals[1].scaleX).toBeCloseTo(1.7, 5);
    expect(half.locals[1].scaleY).toBeCloseTo(1.1, 5);
    expect(full.locals[1].scaleX).toBeCloseTo(1.9, 5);
    expect(full.locals[1].scaleY).toBeCloseTo(1.0, 5);
    // shear adds directly
    expect(half.locals[1].shearX).toBeCloseTo(7, 5);
    expect(half.locals[1].shearY).toBeCloseTo(0, 5);
    expect(full.locals[1].shearX).toBeCloseTo(10, 5);
    expect(full.locals[1].shearY).toBeCloseTo(-2, 5);
    // deform offsets accumulate additively
    const defHalf = poseDeformAt(half.deformContext, 'default', 'badge', 'b', mesh)!;
    expect(defHalf[0]).toBeCloseTo(7, 5);
    expect(defHalf[1]).toBeCloseTo(1, 5);
    const defFull = poseDeformAt(full.deformContext, 'default', 'badge', 'b', mesh)!;
    expect(defFull[0]).toBeCloseTo(10, 5);
    expect(defFull[1]).toBeCloseTo(0, 5);
  });

  test('multi-track stack composes base + replace + additive layers and honors muted/zero tracks', () => {
    const { doc, body, arm, sprite, badge, mesh } = makeRig();
    const base = createAnimation('Base');
    base.bones[body.id] = { translate: [{ time: 0, x: 10, y: 0, curve: LINEAR }] };
    base.slots[sprite.id] = { color: [{ time: 0, color: parseColor('ff0000'), curve: LINEAR }] };
    base.preserved.deform = { default: { badge: { b: [{ time: 0, vertices: [2, 0, 2, 0, 2, 0, 2, 0] }] } } };

    const track1 = createAnimation('Track1');
    track1.bones[arm.id] = { rotate: [{ time: 0, angle: 40, curve: LINEAR }] };
    track1.slots[sprite.id] = { color: [{ time: 0, color: parseColor('0000ff'), curve: LINEAR }] };

    const track2 = createAnimation('Track2');
    track2.bones[body.id] = { translate: [{ time: 0, x: 25, y: 10, curve: LINEAR }] };
    track2.bones[arm.id] = { rotate: [{ time: 0, angle: 15, curve: LINEAR }] };
    track2.preserved.deform = { default: { badge: { b: [{ time: 0, vertices: [6, 4, 6, 4, 6, 4, 6, 4] }] } } };

    const stacked = layeredPoseAt(doc, { animation: base, time: 0 }, [
      { animation: track1, time: 0, alpha: 1, blend: 'replace' },
      { animation: track2, time: 0, alpha: 0.5, blend: 'add' },
    ]);
    // body: setup 10 + base 10 + track2 25*0.5 = 32.5; y: setup 5 + 0 + 10*0.5 = 10
    expect(stacked.locals[1].x).toBeCloseTo(32.5, 5);
    expect(stacked.locals[1].y).toBeCloseTo(10, 5);
    // arm: setup 0 -> track1 replace 40 -> track2 add +15*0.5 = 47.5
    expect(stacked.locals[2].rotation).toBeCloseTo(47.5, 5);
    // slot color replaced by track1
    expect(stacked.slots[0].color.r).toBeCloseTo(0, 5);
    expect(stacked.slots[0].color.b).toBeCloseTo(1, 5);
    // deform: base 2 + track2 6*0.5 = 5, 0 + 4*0.5 = 2
    const def = poseDeformAt(stacked.deformContext, 'default', 'badge', 'b', mesh)!;
    expect(def[0]).toBeCloseTo(5, 5);
    expect(def[1]).toBeCloseTo(2, 5);

    // Track 1 alpha = 0 must NOT short-circuit active Track 2 in extraLayers
    const track1Muted = mixedPoseAt(doc, {
      mode: 'layer',
      from: base,
      fromTime: 0,
      to: track1,
      toTime: 0,
      alpha: 0,
      extraLayers: [{ animation: track2, time: 0, alpha: 1, blend: 'add' }],
    });
    expect(track1Muted.locals[1].x).toBeCloseTo(10 + 10 + 25, 5);
    expect(track1Muted.locals[2].rotation).toBeCloseTo(15, 5);
    expect(track1Muted.slots[0].color.r).toBeCloseTo(1, 5);
  });
});
