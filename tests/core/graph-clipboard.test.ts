import { expect, test } from 'vitest';
import { copyGraphKeys, deleteGraphKeys, pasteGraphKeys } from '../../src/core/graph-clipboard';
import { createAnimation, createDoc, createSlot, LINEAR, type Curve } from '../../src/core/model';
import { writeSpineJson } from '../../src/io/spine-json/write';
import type { GraphTarget } from '../../src/core/graph-tracks';

const ease: Curve = { type: 'bezier', cx1: .2, cy1: -.2, cx2: .8, cy2: 1.2 };

function fixture() {
  const doc = createDoc(), animation = createAnimation('move'), boneId = doc.bones[0].id;
  doc.extras.ik = [{ name: 'aim', bones: ['root'], target: 'root', mix: 1 }];
  doc.animations.push(animation);
  animation.bones[boneId] = { translate: [
    { time: 0, x: 5, y: 8, curve: ease },
    { time: 1, x: 9, y: 3, curve: LINEAR },
  ] };
  animation.preserved.ik = { aim: [
    { time: 0, mix: .3, softness: 4, curve: .2, c2: -.2, c3: .8, c4: 1.2, custom: { keep: true } },
  ] };
  const x: GraphTarget = { kind: 'bone', boneId, channel: 'translate', field: 'x' };
  const y: GraphTarget = { ...x, field: 'y' };
  const mix: GraphTarget = { kind: 'ik', name: 'aim', field: 'mix' };
  return { doc, animation, boneId, x, y, mix };
}

test('copying selected channel keys keeps paired axes, curves and unknown constraint fields', () => {
  const { doc, animation, boneId, x, y, mix } = fixture();
  const original = JSON.stringify(doc);
  const clipboard = copyGraphKeys(doc, animation.id, [
    { target: x, time: 0 }, { target: y, time: 0 }, { target: x, time: 1 }, { target: mix, time: 0 },
  ]);
  expect(clipboard.items).toHaveLength(3); // X and Y at one frame are one Spine key.
  const result = pasteGraphKeys(doc, animation.id, clipboard, 2);
  expect(result.doc.animations[0].bones[boneId].translate).toEqual([
    ...animation.bones[boneId].translate!,
    { time: 2, x: 5, y: 8, curve: ease },
    { time: 3, x: 9, y: 3, curve: LINEAR },
  ]);
  expect((result.doc.animations[0].preserved.ik as any).aim[1]).toEqual({
    time: 2, mix: .3, softness: 4, curve: .2, c2: -.2, c3: .8, c4: 1.2, custom: { keep: true },
  });
  expect(JSON.stringify(doc)).toBe(original);
  expect(result.selection).toHaveLength(3);
});

test('paste rejects any destination collision without partially changing a timeline', () => {
  const { doc, animation, x, mix } = fixture();
  const clipboard = copyGraphKeys(doc, animation.id, [{ target: x, time: 0 }, { target: mix, time: 0 }]);
  expect(() => pasteGraphKeys(doc, animation.id, clipboard, 1)).toThrow('already exists');
  expect(animation.bones[doc.bones[0].id].translate).toHaveLength(2);
  expect((animation.preserved.ik as any).aim).toHaveLength(1);
});

test('replace overwrites destination keys while preserving other frames and copied curves', () => {
  const { doc, animation, boneId, x, mix } = fixture();
  const clipboard = copyGraphKeys(doc, animation.id, [{ target: x, time: 0 }, { target: mix, time: 0 }]);
  const next = pasteGraphKeys(doc, animation.id, clipboard, 1, 'replace').doc.animations[0];
  expect(next.bones[boneId].translate).toEqual([
    animation.bones[boneId].translate![0],
    { ...animation.bones[boneId].translate![0], time: 1 },
  ]);
  expect((next.preserved.ik as any).aim[1]).toMatchObject({ time: 1, mix: .3, softness: 4, custom: { keep: true } });
  expect(animation.bones[boneId].translate![1].x).toBe(9);
});

test('insert shifts later keys by copied duration across affected timelines', () => {
  const { doc, animation, boneId, x, mix } = fixture();
  (animation.preserved.ik as any).aim.push({ time: 1, mix: .8, custom: 'later' });
  const clipboard = copyGraphKeys(doc, animation.id, [
    { target: x, time: 0 }, { target: x, time: 1 }, { target: mix, time: 0 },
  ]);
  const next = pasteGraphKeys(doc, animation.id, clipboard, 1, 'insert').doc.animations[0];
  const shifted = 2 + 1 / doc.fps;
  expect(next.bones[boneId].translate!.map(key => [key.time, key.x, key.y])).toEqual([
    [0, 5, 8], [1, 5, 8], [2, 9, 3], [shifted, 9, 3],
  ]);
  expect((next.preserved.ik as any).aim.map((key: { time: number }) => key.time)).toEqual([0, 1, shifted]);
  const spine = JSON.parse(writeSpineJson({ ...doc, animations: [next] }));
  expect(spine.animations.move.bones.root.translate.map((key: { time?: number }) => key.time ?? 0))
    .toEqual([0, 1, 2, Math.round(shifted * 1e6) / 1e6]);
  expect(animation.bones[boneId].translate!.map(key => key.time)).toEqual([0, 1]);
});

test('delete removes selected shared keys once and retains other timeline keys', () => {
  const { doc, animation, boneId, x, y, mix } = fixture();
  const next = deleteGraphKeys(doc, animation.id, [
    { target: x, time: 0 }, { target: y, time: 0 }, { target: mix, time: 0 },
  ]);
  expect(next.animations[0].bones[boneId].translate).toEqual([{ time: 1, x: 9, y: 3, curve: LINEAR }]);
  expect(next.animations[0].preserved.ik).toBeUndefined();
  expect(animation.bones[boneId].translate).toHaveLength(2);
  expect(() => deleteGraphKeys(doc, animation.id, [{ target: x, time: .5 }])).toThrow('no longer exists');
});

test('cutting the last path/deform/color keys prunes empty timelines and pastes intact into another animation', () => {
  const { doc, animation } = fixture(), slot = createSlot('art', doc.bones[0].id);
  doc.slots.push(slot);
  doc.extras.path = [{ name: 'rail', bones: ['root'], target: 'art', positionMode: 'fixed', spacingMode: 'fixed', rotateMode: 'tangent' }];
  const color = { r: .3, g: .4, b: .5, a: .6 };
  animation.slots[slot.id] = { color: [{ time: 0, color, curve: ease }] };
  animation.preserved.path = { rail: { position: [{ position: 7, custom: 'keep' }], mix: [{ time: 2, rotateMix: .5 }] } };
  animation.preserved.deform = { default: { art: { shape: [{ offset: 2, vertices: [3, 4], custom: 'keep' }] } } };
  const selections: { target: GraphTarget; time: number }[] = [
    { target: { kind: 'slot', slotId: slot.id, field: 'a' }, time: 0 },
    { target: { kind: 'path', name: 'rail', channel: 'position', field: 'position' }, time: 0 },
    { target: { kind: 'deform', skinName: 'default', slotId: slot.id, attachment: 'shape', coordinate: 2 }, time: 0 },
  ];
  const clipboard = copyGraphKeys(doc, animation.id, selections);
  const cut = deleteGraphKeys(doc, animation.id, selections);
  expect(cut.animations[0].slots).toEqual({});
  expect(cut.animations[0].preserved.deform).toBeUndefined();
  expect(cut.animations[0].preserved.path).toEqual({ rail: { mix: [{ time: 2, rotateMix: .5 }] } });
  const exported = JSON.parse(writeSpineJson(cut));
  expect(exported.animations.move.deform).toBeUndefined();
  expect(exported.animations.move.path.rail.position).toBeUndefined();
  const other = createAnimation('other'); cut.animations = [...cut.animations, other];
  const pasted = pasteGraphKeys(cut, other.id, clipboard, 1.01).doc.animations[1];
  expect(pasted.slots[slot.id].color).toEqual([{ time: 1, color, curve: ease }]);
  expect(pasted.preserved.deform).toEqual({ default: { art: { shape: [{ time: 1, offset: 2, vertices: [3, 4], custom: 'keep' }] } } });
  expect(pasted.preserved.path).toEqual({ rail: { position: [{ time: 1, position: 7, custom: 'keep' }] } });
});
