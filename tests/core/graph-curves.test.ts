import { expect, test } from 'vitest';
import { createAnimation, createBone, createDoc, createSlot, LINEAR, type Curve } from '../../src/core/model';
import { graphTracksForSelection, setGraphTrackKeyCurve, setGraphTrackKeyValue, type GraphTarget } from '../../src/core/graph-tracks';

test('graph selection includes chosen bones and their constraints, excludes unrelated bones, and clears on deselect', () => {
  const doc = createDoc(), arm = createBone('arm', doc.bones[0].id), leg = createBone('leg', doc.bones[0].id);
  doc.bones.push(arm, leg); const anim = createAnimation('move');
  anim.bones[arm.id] = { rotate: [{ time: 0, angle: 5, curve: LINEAR }] };
  anim.bones[leg.id] = { rotate: [{ time: 0, angle: 10, curve: LINEAR }] };
  doc.extras.ik = [{ name: 'armIK', bones: ['arm'], target: 'root' }, { name: 'legIK', bones: ['leg'], target: 'root' }];
  doc.animations.push(anim);
  const selected = graphTracksForSelection(doc, anim, [arm.id], null, doc.skins[0], null);
  expect(selected.some(t => t.label === 'arm / rotation')).toBe(true);
  expect(selected.some(t => t.label === 'leg / rotation' || t.label.startsWith('IK legIK'))).toBe(false);
  expect(selected.some(t => t.label.startsWith('IK armIK'))).toBe(true);
  expect(graphTracksForSelection(doc, anim, [], null, doc.skins[0], null)).toEqual([]);
  expect(graphTracksForSelection(doc, anim, doc.bones.map(b => b.id), null, doc.skins[0], null)
    .filter(t => t.target.kind === 'bone' && t.keys.length)).toHaveLength(2);
});

test('graph curve changes preserve values and metadata for bone, color, constraints, and sparse deform', () => {
  const doc = createDoc(), slot = createSlot('art', doc.bones[0].id), anim = createAnimation('move');
  doc.slots.push(slot); doc.animations.push(anim);
  anim.bones[doc.bones[0].id] = { translate: [{ time: 0, x: 5, y: 8, curve: LINEAR }] };
  anim.slots[slot.id] = { color: [{ time: 0, color: { r: 1, g: .5, b: .2, a: 1 }, curve: LINEAR }] };
  anim.preserved.ik = { aim: [{ mix: .7, custom: 'keep' }] };
  anim.preserved.transform = { follow: [{ time: 0, rotateMix: .4, custom: 'keep' }] };
  anim.preserved.path = { path: { position: [{ position: 12, custom: 'keep' }] } };
  anim.preserved.deform = { default: { art: { quad: [{ offset: 2, vertices: [4, 5], custom: 'keep' }] } } };
  const targets: GraphTarget[] = [
    { kind: 'bone', boneId: doc.bones[0].id, channel: 'translate', field: 'x' },
    { kind: 'slot', slotId: slot.id, field: 'g' }, { kind: 'ik', name: 'aim', field: 'mix' },
    { kind: 'transform', name: 'follow', field: 'rotateMix' },
    { kind: 'path', name: 'path', channel: 'position', field: 'position' },
    { kind: 'deform', skinName: 'default', slotId: slot.id, attachment: 'quad', coordinate: 2 },
  ];
  const curve: Curve = { type: 'bezier', cx1: .2, cy1: -.3, cx2: .8, cy2: 1.4 };
  let changed = doc; for (const target of targets) changed = setGraphTrackKeyCurve(changed, anim.id, target, 0, curve);
  expect(changed.animations[0].bones[doc.bones[0].id].translate![0]).toMatchObject({ x: 5, y: 8, curve });
  expect(changed.animations[0].slots[slot.id].color![0].curve).toEqual(curve);
  expect((changed.animations[0].preserved.ik as any).aim[0]).toEqual({ mix: .7, custom: 'keep', curve: .2, c2: -.3, c3: .8, c4: 1.4 });
  expect((changed.animations[0].preserved.deform as any).default.art.quad[0]).toMatchObject({ offset: 2, vertices: [4, 5], custom: 'keep', c4: 1.4 });
  changed = setGraphTrackKeyCurve(changed, anim.id, targets[2], 0, LINEAR);
  expect((changed.animations[0].preserved.ik as any).aim[0]).toEqual({ mix: .7, custom: 'keep' });
  expect((doc.animations[0].preserved.ik as any).aim[0]).not.toHaveProperty('curve');
  expect((setGraphTrackKeyValue(changed, anim.id, targets[2], 0, .9).animations[0].preserved.ik as any).aim[0].mix).toBe(.9);
  expect(() => setGraphTrackKeyCurve(doc, anim.id, targets[2], 3, curve)).toThrow('no longer exists');
  expect(() => setGraphTrackKeyCurve(doc, anim.id, targets[2], 0, { ...curve, cx1: .9, cx2: .1 })).toThrow('ordered');
});
