import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { createAnimation, createRegion, createSkin, LINEAR } from '../../src/core/model';
import { setupBounds } from '../../src/core/bounds';
import { collectPreservedRefs } from '../../src/io/preserved-refs';
import { scaleDoc } from '../../src/io/scale';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { validateForExport } from '../../src/io/validate';
import { buildDoc } from '../helpers/build';

const all = { has: () => true };
const ok = () => buildDoc({ bones: [['root', null], ['arm', 'root', { x: 10, length: 20 }]], slots: [['s', 'arm', { attachmentName: 'face' }]], regions: [['s', 'face', { x: 4, width: 8, height: 6 }]] });

test('preserved references', () => {
  const doc = readSpineJson(readFileSync(new URL('../fixtures/mini-38.json', import.meta.url), 'utf8')).doc;
  const refs = collectPreservedRefs(doc);
  expect([...refs.bones].sort()).toEqual(['arm', 'constructor']); expect([...refs.slots]).toEqual(['arm']);
});
test('a clean doc passes', () => expect(validateForExport(ok(), { has: () => true, names: ['face'] })).toEqual({ errors: [], warnings: [] }));
test('structural errors', () => {
  const d = ok(); d.bones.push({ ...d.bones[1], id: 'dup' }); d.bones.push({ ...d.bones[1], id: 'r2', name: 'root2', parentId: null });
  d.slots.push({ ...d.slots[0], id: 's2', name: '' }); d.skins.push(createSkin('default'));
  const { errors } = validateForExport(d, all);
  for (const e of ['Skeleton must have exactly one root bone.', "Duplicate bone name 'arm'.", 'Slot with an empty name.', "Duplicate skin name 'default'."])
    expect(errors).toContain(e);
});
test('a local transform constraint on the root bone stops the export, because it stops the game', () => {
  const d = ok(), constraint = { name: 'follow', bones: ['root'], target: 'arm' };
  d.extras.transform = [constraint];
  expect(validateForExport(d, all).errors).toEqual([]);
  d.extras.transform = [{ ...constraint, local: true }];
  expect(validateForExport(d, all).errors).toEqual([expect.stringContaining("Transform constraint 'follow'")]);
});
test('missing image, dead references, bad draw order, preserved refs', () => {
  const d = ok(); const a = createAnimation('run');
  a.bones['ghost'] = { rotate: [{ time: 0, angle: 1, curve: LINEAR }] };
  a.drawOrder = [{ time: 0.5, order: ['nope'] }]; d.animations.push(a);
  d.extras.ik = [{ name: 'k', bones: ['leg'], target: 'root' }];
  const { errors } = validateForExport(d, { has: () => false });
  expect(errors).toEqual(expect.arrayContaining([
    "Missing image 'face' (attachment 'face' in slot 's', skin 'default').",
    "Animation 'run' has keys for a bone that no longer exists.",
    "Animation 'run' has an invalid draw order key at 0.5s.",
    "Kept constraint/skin data references missing bone 'leg'."]));
});
test('warnings', () => {
  const d = ok(); d.slots.push({ ...d.slots[0], id: 's2', name: 's2', attachmentName: null });
  const a = createAnimation('blink'); a.slots[d.slots[0].id] = { attachment: [{ time: 0, name: 'closed' }] }; d.animations.push(a);
  const { warnings } = validateForExport(d, { has: () => true, names: ['face', 'unused'] });
  expect(warnings).toEqual(expect.arrayContaining(["Image 'unused' is not used by any attachment.", "Slot 's2' has no attachments.",
    "Animation 'blink' shows attachment 'closed' in slot 's', which no skin defines."]));
});
test('scaleDoc scales lengths, not angles or scale keys', () => {
  const d = ok(); const a = createAnimation('m');
  a.bones[d.bones[1].id] = { translate: [{ time: 0, x: 8, y: 2, curve: LINEAR }], scale: [{ time: 0, x: 2, y: 2, curve: LINEAR }], rotate: [{ time: 0, angle: 30, curve: LINEAR }] };
  d.animations.push(a); d.bones[1].rotation = 45;
  const h = scaleDoc(d, 0.5);
  expect(h.bones[1]).toMatchObject({ x: 5, length: 10, rotation: 45 });
  expect(h.skins[0].entries[0].attachment).toMatchObject({ x: 2, width: 4, height: 3 });
  expect(h.animations[0].bones[h.bones[1].id]).toEqual({ translate: [{ time: 0, x: 4, y: 1, curve: LINEAR }], scale: [{ time: 0, x: 2, y: 2, curve: LINEAR }], rotate: [{ time: 0, angle: 30, curve: LINEAR }] });
  expect(d.bones[1].x).toBe(10);
  expect(setupBounds(h).width).toBeCloseTo(setupBounds(d).width / 2, 6);
});

// Beyond the brief: the scale warning, the other attachment kinds, and "does not touch its input".
test('supported constraint and skin data no longer produces an incomplete scale warning', () => {
  const d = ok(); const warn = (doc: typeof d, scale?: number) => validateForExport(doc, all, scale === undefined ? undefined : { scale }).warnings;
  expect(warn(d, 0.5)).toEqual([]);
  d.slots[0].boneId = d.bones[0].id;
  d.extras.path = [{ name: 'p', bones: ['arm'], target: 's' }];
  expect(warn(d, 0.5)).toEqual([]);
  expect(warn(d, 1)).toEqual([]); expect(warn(d)).toEqual([]);
  const e = ok(); e.skins[0].preserved = { bones: ['arm'] };
  expect(warn(e, 2)).toEqual([]);
});
test('kept data that names a missing slot is an error; slot names inside deform count', () => {
  const d = ok(); const a = createAnimation('wobble');
  a.preserved = { deform: { default: { ghost: { face: [{ time: 0 }] }, s: { face: [{ time: 0 }] } } } };
  d.animations.push(a); d.extras.path = [{ name: 'p', bones: ['arm'], target: 'gone' }];
  const refs = collectPreservedRefs(d);
  expect([...refs.slots].sort()).toEqual(['ghost', 'gone', 's']); expect([...refs.bones]).toEqual(['arm']);
  const { errors } = validateForExport(d, all);
  // "face" of slot "s" is a plain image, which a runtime cannot deform.
  expect([...errors].sort()).toEqual(["Kept constraint/skin data references missing slot 'ghost'.", "Kept constraint/skin data references missing slot 'gone'.",
    'Animation "wobble" has deform keys for "face" in slot "s", skin "default", which is no mesh there. Delete those keys in the dopesheet.'].sort());
});
test('attachments that draw no image need none; a linkedmesh needs its own', () => {
  const d = ok(); const slotId = d.slots[0].id;
  d.skins[0].entries.push({ slotId, key: 'box', attachment: { type: 'preserved', spineType: 'boundingbox', raw: { type: 'boundingbox' } } });
  d.skins[0].entries.push({ slotId, key: 'twin', attachment: { type: 'preserved', spineType: 'linkedmesh', raw: { type: 'linkedmesh', parent: 'face' } } });
  // "face" is a plain image here, so the link has no mesh to follow either.
  expect(validateForExport(d, { has: n => n === 'face' }).errors).toEqual(["Missing image 'twin' (attachment 'twin' in slot 's', skin 'default').",
    'The linked mesh "twin" in slot "s", skin "default" has no parent mesh "face" in that slot. Delete it, or link it again.']);
});
test('a draw order that lists every slot once is valid', () => {
  const d = ok(); d.slots.push({ ...d.slots[0], id: 's2', name: 's2' });
  const a = createAnimation('swap'); a.drawOrder = [{ time: 0, order: null }, { time: 1, order: [d.slots[1].id, d.slots[0].id] }, { time: 2, order: [d.slots[0].id, d.slots[0].id] }];
  d.animations.push(a);
  expect(validateForExport(d, all).errors).toEqual(["Animation 'swap' has an invalid draw order key at 2s."]);
});
test('a shared curve and kept data survive scaleDoc; weighted and unweighted meshes scale; the input is untouched', () => {
  const d = ok(); const slotId = d.slots[0].id; const arm = d.bones[1].id;
  d.skins[0].entries.push({ slotId, key: 'm', attachment: { type: 'mesh', name: 'm', color: { r: 1, g: 1, b: 1, a: 1 }, uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2],
    vertices: { weighted: false, xy: [0, 0, 10, 0, 10, 10] }, hull: 3, width: 10, height: 12 } });
  d.skins[0].entries.push({ slotId, key: 'w', attachment: { type: 'mesh', name: 'w', color: { r: 1, g: 1, b: 1, a: 1 }, uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2],
    vertices: { weighted: true, influences: [{ boneIds: [arm], xs: [4], ys: [6], weights: [1] }, { boneIds: [arm], xs: [2], ys: [2], weights: [0.5] }, { boneIds: [arm], xs: [0], ys: [8], weights: [1] }] }, hull: 3 } });
  d.skins[0].entries.push({ slotId, key: 'box', attachment: { type: 'preserved', spineType: 'boundingbox', raw: { type: 'boundingbox', vertices: [0, 0, 8, 8] } } });
  d.extras.ik = [{ name: 'k', bones: ['arm'], target: 'root' }];
  const a = createAnimation('t'); a.bones[arm] = { translate: [{ time: 0, x: 3, y: 4, curve: LINEAR }, { time: 1, x: 6, y: 8, curve: { type: 'bezier', cx1: 0.25, cy1: 0.1, cx2: 0.75, cy2: 0.9 } }] };
  d.animations.push(a);
  const freeze = (v: unknown): void => { if (typeof v === 'object' && v !== null) { Object.values(v).forEach(freeze); Object.freeze(v); } };
  freeze(d);
  const h = scaleDoc(d, 2);
  const [, m, w, box] = h.skins[0].entries.map(e => e.attachment);
  expect(m).toMatchObject({ vertices: { xy: [0, 0, 20, 0, 20, 20] }, width: 20, height: 24, uvs: [0, 0, 1, 0, 1, 1] });
  expect(w).toMatchObject({ vertices: { influences: [{ xs: [8], ys: [12], weights: [1] }, { xs: [4], ys: [4], weights: [0.5] }, { xs: [0], ys: [16], weights: [1] }] } });
  expect((w as { width?: number }).width).toBeUndefined();
  expect(box).toEqual({ type: 'preserved', spineType: 'boundingbox', raw: { type: 'boundingbox', vertices: [0, 0, 8, 8] } });
  expect(h.extras).toEqual(d.extras); expect(h.extras.ik).not.toBe(d.extras.ik);
  const keys = h.animations[0].bones[arm].translate!;
  expect(keys[0]).toEqual({ time: 0, x: 6, y: 8, curve: LINEAR }); expect(keys[0].curve).toBe(LINEAR);
  expect(keys[1]).toEqual({ time: 1, x: 12, y: 16, curve: { type: 'bezier', cx1: 0.25, cy1: 0.1, cx2: 0.75, cy2: 0.9 } });
  expect(h.bones.map(b => b.id)).toEqual(d.bones.map(b => b.id));
  expect(d.animations[0].bones[arm].translate![0]).toMatchObject({ x: 3, y: 4 });
  expect(d.skins[0].entries[1].attachment).toMatchObject({ vertices: { xy: [0, 0, 10, 0, 10, 10] }, width: 10 });
});

// Fix round 1: every reference the writer needs must be reported by the validator, not left to a plain Error.
const mesh = (name: string, boneId: string) => ({ type: 'mesh' as const, name, color: { r: 1, g: 1, b: 1, a: 1 }, uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2],
  vertices: { weighted: true as const, influences: [0, 1, 2].map(i => ({ boneIds: [boneId], xs: [i], ys: [i], weights: [1] })) }, hull: 3 });
const keepDrawOrderValid = (d: ReturnType<typeof ok>) => { d.animations[0].drawOrder = [{ time: 0, order: d.slots.map(sl => sl.id) }]; };
/** A doc that has a region, a weighted mesh and an animation, and passes validation. */
const rich = () => {
  const d = ok(); const slotId = d.slots[0].id; const arm = d.bones[1].id;
  d.skins[0].entries.push({ slotId, key: 'm', attachment: mesh('m', arm) });
  const a = createAnimation('walk'); a.bones[arm] = { translate: [{ time: 0, x: 1, y: 1, curve: LINEAR }] }; a.slots[slotId] = { attachment: [{ time: 0, name: 'face' }] };
  a.drawOrder = [{ time: 0, order: [slotId] }]; d.animations.push(a);
  return d;
};
test('a doc without findings passes validation and can be written', () => {
  const d = rich();
  expect(validateForExport(d, all)).toEqual({ errors: [], warnings: [] });
  expect(() => writeSpineJson(d)).not.toThrow();
});
test('duplicate attachment names in one slot and skin', () => {
  const d = rich(); const slotId = d.slots[0].id;
  d.skins[0].entries.push({ slotId, key: 'face', attachment: createRegion('face') }, { slotId, key: 'face', attachment: createRegion('face') });
  d.slots.push({ ...d.slots[0], id: 's2', name: 's2' }); keepDrawOrderValid(d);
  d.skins[0].entries.push({ slotId: 's2', key: 'face', attachment: createRegion('face') });   // same key in another slot is fine
  d.skins.push(createSkin('red')); d.skins[1].entries.push({ slotId, key: 'face', attachment: createRegion('face') });   // and in another skin
  expect(validateForExport(d, all).errors).toEqual(["Duplicate attachment name 'face' in slot 's', skin 'default'."]);
  d.skins[1].entries.push({ slotId, key: 'face', attachment: createRegion('face') });
  expect(validateForExport(d, all).errors).toEqual(["Duplicate attachment name 'face' in slot 's', skin 'default'.", "Duplicate attachment name 'face' in slot 's', skin 'red'."]);
});
test('a bone whose parent is not in the doc', () => {
  const d = rich(); d.bones.push({ ...d.bones[1], id: 'orphan', name: 'orphan', parentId: 'gone' });
  expect(validateForExport(d, all).errors).toEqual(["Bone 'orphan' has a parent that no longer exists."]);
  expect(() => writeSpineJson(d)).toThrow();
});
test('a slot whose bone is not in the doc', () => {
  const d = rich(); d.slots.push({ ...d.slots[0], id: 's2', name: 's2', boneId: 'gone', attachmentName: null }); keepDrawOrderValid(d);
  expect(validateForExport(d, all).errors).toEqual(["Slot 's2' is attached to a bone that no longer exists."]);
  expect(() => writeSpineJson(d)).toThrow();
});
test('a skin entry whose slot is not in the doc is reported once per skin, and alone', () => {
  const d = rich();
  d.skins[0].entries.push({ slotId: 'gone', key: 'x', attachment: createRegion('x') }, { slotId: 'gone', key: 'x', attachment: createRegion('x') }, { slotId: 'gone', key: 'w', attachment: mesh('w', 'nobody') });
  d.skins.push(createSkin('red')); d.skins[1].entries.push({ slotId: 'gone', key: 'x', attachment: createRegion('x') });
  const { errors } = validateForExport(d, { has: n => n === 'face' || n === 'm' });   // 'x' has no image, yet only the slot is reported
  expect(errors).toEqual(["Skin 'default' has an attachment for a slot that no longer exists.", "Skin 'red' has an attachment for a slot that no longer exists."]);
  expect(() => writeSpineJson(d)).toThrow();
});
test('a weighted mesh whose bone is not in the doc', () => {
  const d = rich(); const slotId = d.slots[0].id;
  d.skins[0].entries.push({ slotId, key: 'bad', attachment: mesh('bad', 'gone') });
  d.skins.push(createSkin('red')); d.skins[1].entries.push({ slotId, key: 'bad2', attachment: mesh('bad2', 'gone') });
  expect(validateForExport(d, all).errors).toEqual([
    "Mesh 'bad' in slot 's', skin 'default' is weighted to a bone that no longer exists.",
    "Mesh 'bad2' in slot 's', skin 'red' is weighted to a bone that no longer exists."]);
  expect(() => writeSpineJson(d)).toThrow();
});

test('duplicate and empty animation names are errors', () => {
  const d = ok(); d.animations.push(createAnimation('run'), createAnimation('run'), createAnimation('idle'), createAnimation(''), createAnimation(''));
  const { errors } = validateForExport(d, all);
  expect(errors).toContain("Duplicate animation name 'run'."); expect(errors).toContain('Animation with an empty name.');
  expect(errors.filter(e => e === "Duplicate animation name 'run'.")).toHaveLength(1);
  expect(errors.filter(e => e === 'Animation with an empty name.')).toHaveLength(1);
  expect(errors.some(e => e.includes("'idle'"))).toBe(false);
  expect(errors.some(e => e.startsWith('Duplicate animation name \'\''))).toBe(false);
  const fine = ok(); fine.animations.push(createAnimation('run'), createAnimation('idle'));
  expect(validateForExport(fine, all).errors).toEqual([]);
});
test('a bone that outlives its parent in some skin is named, because games hide it there', () => {
  const d = buildDoc({ bones: [['root', null], ['arm', 'root', { skinRequired: true }], ['hand', 'arm', {}], ['finger', 'hand', {}]], slots: [], regions: [] });
  const red = createSkin('red'); red.preserved.bones = ['arm']; d.skins.push(red);
  expect(validateForExport(d, all).warnings).toEqual([expect.stringMatching(/"hand".*"arm"/)]);
  // With the parent in every skin there is nothing to say.
  d.skins[0].preserved.bones = ['arm'];
  expect(validateForExport(d, all).warnings).toEqual([]);
});
