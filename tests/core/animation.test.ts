import { expect, test } from 'vitest';
import { animationDuration, applyAnimation, poseAt } from '../../src/core/animation';
import { setupBounds } from '../../src/core/bounds';
import { parseColor } from '../../src/core/color';
import { curvePercent } from '../../src/core/curve';
import { wrapDeg } from '../../src/core/math';
import { createAnimation, createRegion, createSkin, LINEAR, STEPPED, WHITE, type Curve, type MeshAttachment } from '../../src/core/model';
import { createSetupPose, transformPoint } from '../../src/core/pose';
import { buildDoc } from '../helpers/build';

const doc = buildDoc({
  bones: [['root', null, { rotation: 10, x: 1, y: 2, scaleX: 2, scaleY: 3 }]],
  slots: [['s1', 'root', { attachmentName: 'a' }], ['s2', 'root'], ['s3', 'root']],
  regions: [['s1', 'a'], ['s1', 'b']],
});
const root = doc.bones[0];
const at = (setup: (a: ReturnType<typeof createAnimation>) => void, t: number) => {
  const anim = createAnimation('t'); setup(anim); const p = createSetupPose(doc); applyAnimation(doc, p, anim, t); return p;
};

test('rotate: setup before first key, interpolated, held after last', () => {
  const keys = (a: any) => { a.bones[root.id] = { rotate: [{ time: 0.5, angle: 20, curve: LINEAR }, { time: 1.5, angle: 40, curve: LINEAR }] }; };
  expect(at(keys, 0).locals[0].rotation).toBe(10);
  expect(at(keys, 1).locals[0].rotation).toBeCloseTo(40, 9);
  expect(at(keys, 2).locals[0].rotation).toBeCloseTo(50, 9);
});
test('rotate takes the shortest path', () => {
  const p = at(a => { a.bones[root.id] = { rotate: [{ time: 0, angle: 170, curve: LINEAR }, { time: 1, angle: -170, curve: LINEAR }] }; }, 0.5);
  expect(wrapDeg(p.locals[0].rotation - 190)).toBeCloseTo(0, 9);
});
test('translate stepped adds to setup', () => {
  const keys = (a: any) => { a.bones[root.id] = { translate: [{ time: 0, x: 0, y: 0, curve: STEPPED }, { time: 1, x: 10, y: 20, curve: LINEAR }] }; };
  expect(at(keys, 0.5).locals[0]).toMatchObject({ x: 1, y: 2 });
  expect(at(keys, 1).locals[0]).toMatchObject({ x: 11, y: 22 });
});
test('scale multiplies setup, shear adds', () => {
  const p = at(a => { a.bones[root.id] = {
    scale: [{ time: 0, x: 1, y: 1, curve: LINEAR }, { time: 1, x: 2, y: 0.5, curve: LINEAR }],
    shear: [{ time: 0, x: 0, y: 0, curve: LINEAR }, { time: 1, x: 10, y: 0, curve: LINEAR }] }; }, 0.5);
  expect(p.locals[0].scaleX).toBeCloseTo(3, 9); expect(p.locals[0].scaleY).toBeCloseTo(2.25, 9); expect(p.locals[0].shearX).toBeCloseTo(5, 9);
});
test('color and attachment', () => {
  const s1 = doc.slots[0].id;
  const keys = (a: any) => { a.slots[s1] = {
    color: [{ time: 0, color: parseColor('ffffffff'), curve: LINEAR }, { time: 1, color: parseColor('ff000000'), curve: LINEAR }],
    attachment: [{ time: 0.25, name: 'b' }, { time: 0.75, name: null }] }; };
  const p = at(keys, 0.5);
  expect(p.slots[0].color).toEqual({ r: 1, g: 0.5, b: 0.5, a: 0.5 });
  expect(p.slots[0].attachmentKey).toBe('b');
  expect(at(keys, 0).slots[0].attachmentKey).toBe('a');
  expect(at(keys, 1).slots[0].attachmentKey).toBeNull();
});
test('draw order keys', () => {
  const [a, b, c] = doc.slots.map(s => s.id);
  const keys = (an: any) => { an.drawOrder = [{ time: 1, order: [c, a, b] }, { time: 2, order: null }]; };
  expect(at(keys, 0.5).drawOrder).toEqual([0, 1, 2]);
  expect(at(keys, 1.5).drawOrder).toEqual([2, 0, 1]);
  expect(at(keys, 2.5).drawOrder).toEqual([0, 1, 2]);
});
test('duration includes preserved timelines', () => {
  const an = createAnimation('d');
  an.bones[root.id] = { rotate: [{ time: 1.5, angle: 0, curve: LINEAR }] };
  an.preserved = { events: [{ time: 2, name: 'hit' }] };
  expect(animationDuration(an)).toBe(2);
  expect(animationDuration(createAnimation('empty'))).toBe(0);
});
test('poseAt updates world transforms', () => {
  const an = createAnimation('w'); an.bones[root.id] = { rotate: [{ time: 0, angle: 80, curve: LINEAR }] };
  const [x, y] = transformPoint(poseAt(doc, an, 0).world[0], 1, 0);
  expect(x).toBeCloseTo(1, 6); expect(y).toBeCloseTo(4, 6);
});
test('setupBounds', () => {
  const d = buildDoc({ bones: [['root', null]], slots: [['s', 'root', { attachmentName: 'r' }]], regions: [['s', 'r', { x: 5, width: 10, height: 20 }]] });
  // cos(90 deg) is 6e-17 in floating point, so the world matrix is not exactly the identity: compare with a tolerance.
  const b = setupBounds(d);
  expect(b.x).toBeCloseTo(0, 6); expect(b.y).toBeCloseTo(-10, 6); expect(b.width).toBeCloseTo(10, 6); expect(b.height).toBeCloseTo(20, 6);
});

// Beyond the brief: segment search over many keys, curve choice, bezier wiring, color ownership, tolerance of dangling ids,
// draw order completion, duration through nested preserved data, poseAt purity, and setupBounds over several attachments.
test('the right segment is found among many keys, including at key times', () => {
  const keys = (a: any) => { a.bones[root.id] = { rotate: [0, 1, 2, 3, 4].map(time => ({ time, angle: time * time * 10, curve: LINEAR })) }; };
  // angles 0, 10, 40, 90, 160 at t = 0..4, so each segment has a different slope; setup rotation is 10
  const want = (t: number, angle: number) => expect(at(keys, t).locals[0].rotation).toBeCloseTo(10 + angle, 9);
  want(0, 0); want(0.5, 5); want(1, 10); want(1.5, 25); want(2, 40); want(2.5, 65); want(3, 90); want(3.75, 142.5); want(4, 160); want(99, 160);
});
test('the left key decides the curve of its segment', () => {
  const p = at(a => { a.bones[root.id] = { translate: [{ time: 0, x: 0, y: 0, curve: LINEAR }, { time: 1, x: 10, y: 20, curve: STEPPED }] }; }, 0.5);
  expect(p.locals[0]).toMatchObject({ x: 6, y: 12 });   // setup (1, 2) + half of (10, 20)
});
test('a bezier curve eases the segment', () => {
  const bezier: Curve = { type: 'bezier', cx1: 0, cy1: 1, cx2: 1, cy2: 0 };
  const eased = curvePercent(bezier, 0.25);
  expect(Math.abs(eased - 0.25)).toBeGreaterThan(0.05);   // the curve really differs from linear here
  const p = at(a => { a.bones[root.id] = { rotate: [{ time: 0, angle: 0, curve: bezier }, { time: 4, angle: 100, curve: LINEAR }] }; }, 1);
  expect(p.locals[0].rotation).toBeCloseTo(10 + 100 * eased, 9);
});
test('the pose gets its own copy of every color', () => {
  const s1 = doc.slots[0].id;
  const first = { time: 0, color: parseColor('336699ff'), curve: LINEAR };
  const second = { time: 1, color: parseColor('ffffffff'), curve: LINEAR };
  const held = at(a => { a.slots[s1] = { color: [first, second] }; }, 5);   // after the last key
  expect(held.slots[0].color).toEqual(second.color);
  expect(held.slots[0].color).not.toBe(second.color);
  const atFirst = at(a => { a.slots[s1] = { color: [first, second] }; }, 0);   // exactly on the first key
  expect(atFirst.slots[0].color).toEqual(first.color);
  expect(atFirst.slots[0].color).not.toBe(first.color);
  expect(doc.slots[0].color).toEqual(WHITE);   // the doc's setup color is untouched
});
test('timelines for bones and slots that are not in the doc are ignored', () => {
  const p = at(a => {
    a.bones['ghost-bone'] = { rotate: [{ time: 0, angle: 99, curve: LINEAR }] };
    a.slots['ghost-slot'] = { attachment: [{ time: 0, name: 'b' }] };
  }, 1);
  expect(p).toEqual(createSetupPose(doc));
});
test('a draw order that is not a full permutation is completed in setup order', () => {
  const [a, , c] = doc.slots.map(s => s.id);
  // c twice, an id that is not a slot, and a; the missing slot (index 1) goes last
  const p = at(an => { an.drawOrder = [{ time: 0, order: [c, 'ghost-slot', c, a] }]; }, 0);
  expect(p.drawOrder).toEqual([2, 0, 1]);
});
test('duration counts every keyed timeline and any numeric time nested in preserved data', () => {
  const an = createAnimation('d');
  const s1 = doc.slots[0].id;
  expect(animationDuration(an)).toBe(0);
  an.bones[root.id] = { rotate: [{ time: 1, angle: 0, curve: LINEAR }] };
  expect(animationDuration(an)).toBe(1);
  an.bones[root.id].translate = [{ time: 0, x: 0, y: 0, curve: LINEAR }, { time: 2, x: 0, y: 0, curve: LINEAR }];
  expect(animationDuration(an)).toBe(2);
  an.bones[root.id].scale = [{ time: 3, x: 1, y: 1, curve: LINEAR }];
  expect(animationDuration(an)).toBe(3);
  an.bones[root.id].shear = [{ time: 4, x: 0, y: 0, curve: LINEAR }];
  expect(animationDuration(an)).toBe(4);
  an.slots[s1] = { color: [{ time: 5, color: parseColor('ffffffff'), curve: LINEAR }] };
  expect(animationDuration(an)).toBe(5);
  an.slots[s1].attachment = [{ time: 6, name: null }];
  expect(animationDuration(an)).toBe(6);
  an.drawOrder = [{ time: 7, order: null }];
  expect(animationDuration(an)).toBe(7);
  an.slots[s1].preserved = { twoColor: [{ time: 8, light: 'ffffffff', dark: '000000' }] };
  expect(animationDuration(an)).toBe(8);
  an.preserved = { deform: { default: { s1: { a: [{ time: 9, vertices: [0, 1] }] } } }, ik: { arm: [{ time: '99', mix: 1 }, { time: null }] } };
  expect(animationDuration(an)).toBe(9);   // a time that is not a number does not count
});
test('poseAt leaves the doc alone, returns a new pose each call, and without an animation is the setup pose', () => {
  const an = createAnimation('w'); an.bones[root.id] = { rotate: [{ time: 0, angle: 80, curve: LINEAR }] };
  const animated = poseAt(doc, an, 1);
  expect(animated.locals[0].rotation).toBe(90);
  expect(root.rotation).toBe(10);
  const setup = poseAt(doc, null, 1);
  expect(setup).not.toBe(poseAt(doc, null, 1));
  expect(setup.locals[0]).toMatchObject({ rotation: 10, x: 1, y: 2, scaleX: 2, scaleY: 3 });
  expect(setup.world[0].worldX).toBe(1);
  expect(setup.world[0].a).toBeCloseTo(2 * Math.cos(10 * Math.PI / 180), 9);
});

const close = (got: number, want: number) => expect(got).toBeCloseTo(want, 6);
test('setupBounds unions regions and meshes in world space and skips what has no vertices', () => {
  const d = buildDoc({
    bones: [['root', null], ['arm', 'root', { x: 20, y: 30 }]],
    slots: [
      ['body', 'root', { attachmentName: 'box' }], ['hand', 'arm', { attachmentName: 'box' }],
      ['m', 'root', { attachmentName: 'tri' }], ['bb', 'root', { attachmentName: 'bbox' }],
      ['empty', 'root'], ['ghost', 'root', { attachmentName: 'missing' }],
    ],
    regions: [['body', 'box', { width: 10, height: 10 }], ['hand', 'box', { width: 10, height: 10 }]],
  });
  const tri: MeshAttachment = { type: 'mesh', name: 'tri', color: WHITE, uvs: [], triangles: [], hull: 0, vertices: { weighted: false, xy: [-40, 0, -40, 8, -30, 8] } };
  d.skins[0].entries.push({ slotId: d.slots[2].id, key: 'tri', attachment: tri });
  d.skins[0].entries.push({ slotId: d.slots[3].id, key: 'bbox', attachment: { type: 'preserved', spineType: 'boundingbox', raw: {} } });
  const b = setupBounds(d);
  // body: x -5..5, y -5..5; hand: x 15..25, y 25..35; mesh: x -40..-30, y 0..8
  close(b.x, -40); close(b.y, -5); close(b.width, 65); close(b.height, 40);
});
test('setupBounds is all zero when nothing is visible', () => {
  const none = { x: 0, y: 0, width: 0, height: 0 };
  expect(setupBounds(buildDoc({ bones: [['root', null]] }))).toEqual(none);
  const d = buildDoc({ bones: [['root', null]], slots: [['s', 'root', { attachmentName: 'r' }]] });   // names an attachment that does not exist
  expect(setupBounds(d)).toEqual(none);
  const other = createSkin('alt');   // an attachment that lives only outside the default skin does not count
  other.entries.push({ slotId: d.slots[0].id, key: 'r', attachment: createRegion('r') });
  d.skins.push(other);
  expect(setupBounds(d)).toEqual(none);
});
