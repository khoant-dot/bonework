import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { DEFAULT_BONE_COLOR, formatColor, WHITE } from '../../src/core/color';
import { findAttachment } from '../../src/core/lookup';
import { LINEAR } from '../../src/core/model';
import { SpineFormatError } from '../../src/io/spine-json/errors';
import { readSpineJson } from '../../src/io/spine-json/read';
const fx = (n: string) => readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8');

test('reads a 3.8 skeleton', () => {
  const { doc, warnings, version, imagesPath } = readSpineJson(fx('mini-38.json'));
  expect(version).toBe('3.8.75'); expect(imagesPath).toBe('./images/'); expect(doc.fps).toBe(24);
  expect(doc.bones.map(b => b.name)).toEqual(['root', 'body', 'arm', 'constructor']);
  const [root, body, arm, ctor] = doc.bones;
  expect(body).toMatchObject({ parentId: root.id, length: 40, rotation: 15, x: 10, y: 20, scaleX: 0.9, scaleY: 1 });
  expect(arm.transformMode).toBe('noScale'); expect(formatColor(arm.color)).toBe('ff0000ff'); expect(ctor.skinRequired).toBe(true);
  expect(formatColor(doc.slots[0].color)).toBe('ffffff80');
  expect(doc.slots[1]).toMatchObject({ blend: 'additive' }); expect(formatColor(doc.slots[1].darkColor!, false)).toBe('ff0000');
  const [def, red] = doc.skins;
  expect(findAttachment(doc, def, doc.slots[0].id, 'body2')).toMatchObject({ type: 'region', name: 'alt/body2', path: 'parts/body2' });
  expect(findAttachment(doc, def, doc.slots[0].id, '__proto__')).toMatchObject({ type: 'region', width: 8 });
  const mesh = findAttachment(doc, def, doc.slots[1].id, 'arm');
  expect(mesh).toMatchObject({ type: 'mesh', hull: 3, vertices: { weighted: true } });
  if (mesh?.type === 'mesh' && mesh.vertices.weighted) expect(mesh.vertices.influences[1].boneIds).toEqual([body.id, arm.id]);
  expect(findAttachment(doc, def, doc.slots[1].id, 'box')).toMatchObject({ type: 'preserved', spineType: 'boundingbox' });
  expect(red.preserved).toEqual({ bones: ['constructor'] });
  expect(doc.extras.ik).toHaveLength(1); expect(doc.extras.events).toEqual({ hit: { int: 1 } });
  for (const w of ['noScale', 'IK constraints', 'Events', "'box' (boundingbox)", "Skin 'red'", 'deform timelines', 'event timelines'])
    expect(warnings.some(x => x.includes(w)), w).toBe(true);
});
test('reads 3.8 keys with defaults and curves', () => {
  const { doc } = readSpineJson(fx('mini-38.json'));
  const idle = doc.animations[0]; const body = doc.bones[1].id;
  expect(idle.bones[body].rotate).toEqual([
    { time: 0, angle: 0, curve: { type: 'bezier', cx1: 0.25, cy1: 0, cx2: 0.75, cy2: 1 } },
    { time: 0.5, angle: 30, curve: { type: 'linear' } }]);
  expect(idle.bones[body].translate![0]).toEqual({ time: 0, x: 0, y: 0, curve: { type: 'linear' } });
  expect(idle.bones[body].translate![1].curve).toEqual({ type: 'stepped' });
  expect(idle.bones[body].scale![0]).toMatchObject({ x: 2, y: 1 });
  const slotBody = doc.slots[0].id;
  expect(idle.slots[slotBody].attachment).toEqual([{ time: 0.5, name: 'body2' }, { time: 1, name: null }]);
  expect(idle.slots[doc.slots[1].id].preserved).toEqual({ twoColor: [{ light: 'ffffffff', dark: '000000' }] });
  expect(idle.drawOrder).toEqual([{ time: 0.5, order: [doc.slots[1].id, doc.slots[2].id, slotBody] }, { time: 1, order: null }]);
  expect(Object.keys(idle.preserved).sort()).toEqual(['deform', 'events']);
});
test('reads a 3.6 skeleton', () => {
  const { doc } = readSpineJson(fx('mini-36.json'));
  expect(doc.skins).toHaveLength(1); expect(doc.skins[0].entries).toHaveLength(2);
  const blink = doc.animations[0]; const rot = blink.bones[doc.bones[1].id].rotate!;
  expect(rot[0].curve).toEqual({ type: 'bezier', cx1: 0.25, cy1: 0, cx2: 0.75, cy2: 1 }); expect(rot[1].curve).toEqual({ type: 'stepped' });
  expect(blink.drawOrder![0].order).toEqual([doc.slots[1].id, doc.slots[0].id]);
});
test('versions, BOM and errors', () => {
  const base = (spine?: string) => JSON.stringify({ skeleton: spine ? { spine } : {}, bones: [{ name: 'root' }] });
  expect(() => readSpineJson(base('4.0.64'))).toThrow('Spine 4.0.64 is not supported (3.6–3.8 only).');
  expect(() => readSpineJson(base('3.5.51'))).toThrow('Spine 3.5.51 is not supported');
  expect(readSpineJson(base()).warnings).toContain('No Spine version in file; reading it as 3.8.');
  expect(readSpineJson(String.fromCharCode(0xfeff) + base('3.8.75')).doc.bones).toHaveLength(1);
  expect(() => readSpineJson('{oops')).toThrow('Invalid JSON');
  expect(() => readSpineJson(JSON.stringify({ skeleton: {}, bones: [{ name: 'root', x: 'abc' }] }))).toThrow('Expected a number at bones[0].x');
  expect(() => readSpineJson(JSON.stringify({ skeleton: {}, bones: [{ name: 'root' }, { name: 'b', parent: 'nope' }] })))
    .toThrow("Bone 'b' has unknown parent 'nope'.");
});
test('sorts out-of-order keys with a warning', () => {
  const text = JSON.stringify({ skeleton: { spine: '3.8.75' }, bones: [{ name: 'root' }],
    animations: { a: { bones: { root: { rotate: [{ time: 1, angle: 10 }, { angle: 0 }] } } } } });
  const { doc, warnings } = readSpineJson(text);
  expect(doc.animations[0].bones[doc.bones[0].id].rotate!.map(k => k.time)).toEqual([0, 1]);
  expect(warnings).toContain("Animation 'a': keys out of order on bone 'root' rotate; sorted by time.");
});

// ---- beyond the brief's tests ----

/** The error `readSpineJson` throws for `text`; fails the test when it does not throw. */
function thrown(text: string): unknown {
  try { readSpineJson(text); } catch (e) { return e; }
  throw new Error('readSpineJson did not throw');
}
/** A minimal 3.8 file: one root bone, plus whatever `extra` adds or overrides. */
const file = (extra: Record<string, unknown> = {}, skeleton: Record<string, unknown> = { spine: '3.8.75' }) =>
  JSON.stringify({ skeleton, bones: [{ name: 'root' }], ...extra });
/** A file whose only attachment is the mesh `s/m`; `mesh` overrides its fields. */
const withMesh = (mesh: Record<string, unknown>) => file({
  slots: [{ name: 's', bone: 'root' }],
  skins: [{ name: 'default', attachments: { s: { m: {
    type: 'mesh', uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], vertices: [0, 0, 1, 0, 1, 1], hull: 3, ...mesh } } } }],
});

test('the 3.8 fixture produces exactly the documented warnings', () => {
  expect([...readSpineJson(fx('mini-38.json')).warnings].sort()).toEqual([
    "Animation 'idle': deform timelines are preserved; mesh deformation previews and unweighted vertex keys can be edited.",
    "Animation 'idle': event timelines are preserved and can be edited.",
    "Animation 'idle': twoColor timelines on slot 'arm' are kept on export but cannot be edited in this version.",
    "Attachment 'box' (boundingbox) in slot 'arm' is preserved; unweighted polygon points can be edited in setup.",
    "Bone 'arm' uses transform mode 'noScale'; constraint interactions may not preview exactly.",
    'Events are preserved and can be edited in the Events panel.',
    'IK constraints are preserved; supported one/two bone IK can be previewed and edited.',
    "Skin 'red' bones/constraints are preserved; skin-dependent constraints preview where supported.",
  ].sort());
  expect(readSpineJson(fx('mini-36.json')).warnings).toEqual([]);
});
test('reads regions, meshes and preserved attachments in full', () => {
  const { doc } = readSpineJson(fx('mini-38.json'));
  const def = doc.skins[0];
  const region = findAttachment(doc, def, doc.slots[0].id, 'body')!;
  expect(region).toMatchObject({ type: 'region', name: 'body', x: 5, y: -3, rotation: 90, scaleX: 1, scaleY: 1, width: 64, height: 32 });
  expect('path' in region).toBe(false);
  expect(formatColor((region as { color: typeof WHITE }).color)).toBe('ffffffff');
  const mesh = findAttachment(doc, def, doc.slots[1].id, 'arm')!;
  expect(mesh).toMatchObject({ type: 'mesh', name: 'arm', uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], width: 20, height: 20 });
  expect('path' in mesh).toBe(false); expect('edges' in mesh).toBe(false);
  expect(findAttachment(doc, def, doc.slots[1].id, 'box')).toEqual({
    type: 'preserved', spineType: 'boundingbox', raw: { type: 'boundingbox', vertexCount: 3, vertices: [0, 0, 1, 0, 0, 1] } });
  // 'red' has its own body attachment and falls back to the default skin for nothing else here
  expect(doc.skins[1].entries).toHaveLength(1);
  expect(doc.skins[1].entries[0]).toMatchObject({ slotId: doc.slots[0].id, key: 'body', attachment: { type: 'region', path: 'red/body' } });
});
test('optional mesh fields and an unweighted mesh', () => {
  const { doc } = readSpineJson(withMesh({ path: 'p/m', edges: [0, 1, 1, 2], width: 4, height: 5, color: '11223344' }));
  const mesh = doc.skins[0].entries[0].attachment;
  expect(mesh).toMatchObject({ type: 'mesh', path: 'p/m', edges: [0, 1, 1, 2], width: 4, height: 5, vertices: { weighted: false, xy: [0, 0, 1, 0, 1, 1] } });
  expect(formatColor((mesh as { color: typeof WHITE }).color)).toBe('11223344');
});
test('defaults for a bare file', () => {
  const { doc, warnings, version, imagesPath } = readSpineJson(JSON.stringify({ skeleton: { images: '' }, bones: [{ name: 'root' }] }));
  expect(version).toBeNull(); expect(imagesPath).toBeNull(); expect(doc.fps).toBe(30);
  expect(warnings).toEqual(['No Spine version in file; reading it as 3.8.']);
  expect(doc.skins).toHaveLength(1); expect(doc.skins[0]).toMatchObject({ name: 'default', entries: [], preserved: {} });
  expect(doc.slots).toEqual([]); expect(doc.animations).toEqual([]); expect(doc.extras).toEqual({});
  expect(doc.bones[0]).toMatchObject({ name: 'root', parentId: null, length: 0, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1,
    shearX: 0, shearY: 0, transformMode: 'normal', skinRequired: false });
  expect(formatColor(doc.bones[0].color)).toBe('989898ff');
});
test('version handling', () => {
  for (const v of ['3.6', '3.6.50', '3.7.0', '3.8.99']) expect(readSpineJson(file({}, { spine: v })).version).toBe(v);
  for (const v of ['3.9.0', '3.10.1', '2.1.25', '4.1.24', 'beta'])
    expect(() => readSpineJson(file({}, { spine: v })), v).toThrow(`Spine ${v} is not supported (3.6–3.8 only).`);
  expect(thrown(file({}, { spine: 38 }))).toMatchObject({ message: 'Expected a string at skeleton.spine' });
  expect(readSpineJson(file({}, { spine: '' })).version).toBeNull();
});
test('input shape errors are SpineFormatErrors with the documented text', () => {
  const missing = 'Not a Spine skeleton file (missing "skeleton" or "bones").';
  for (const text of ['null', '[]', '3', '{}', '{"skeleton":{}}', '{"bones":[]}', '{"skeleton":{},"bones":{}}', '{"skeleton":"x","bones":[]}'])
    expect(thrown(text), text).toMatchObject({ message: missing });
  expect(thrown('{oops')).toBeInstanceOf(SpineFormatError);
  expect(thrown('{oops')).toMatchObject({ message: expect.stringMatching(/^Invalid JSON: ./) });
  expect(thrown(file({ bones: [{ name: 'root' }, { name: 'b' }] }))).toMatchObject({
    message: "Bone 'b' has no parent; only the first bone can be the root." });
});
test('a parent must be listed before its children', () => {
  const late = file({ bones: [{ name: 'root' }, { name: 'child', parent: 'late' }, { name: 'late', parent: 'root' }] });
  expect(thrown(late)).toMatchObject({ message: "Bone 'child' has unknown parent 'late'." });
  expect(thrown(file({ bones: [{ name: 'a', parent: 'a' }] }))).toMatchObject({ message: "Bone 'a' has unknown parent 'a'." });
  const { doc } = readSpineJson(file({ bones: [{ name: 'root' }, { name: 'b', parent: 'root' }, { name: 'c', parent: 'b' }] }));
  expect(doc.bones.map(b => b.parentId)).toEqual([null, doc.bones[0].id, doc.bones[1].id]);
});
test('wrong types, bad enum values and bad colors', () => {
  const msg = (extra: Record<string, unknown>) => (thrown(file(extra)) as Error).message;
  expect(msg({ bones: [{ name: 'root', scaleX: null }] })).toBe('Expected a number at bones[0].scaleX');
  expect((thrown('{"skeleton":{},"bones":[{"name":"root","length":1e999}]}') as Error).message).toBe('Expected a number at bones[0].length');
  expect(msg({ bones: [{ name: 'root' }, { name: 'b', parent: 3 }] })).toBe('Expected a string at bones[1].parent');
  expect(msg({ bones: [{ name: 5 }] })).toBe('Expected a string at bones[0].name');
  expect(msg({ bones: [{}] })).toBe('Expected a string at bones[0].name');
  expect(msg({ bones: [7] })).toBe('Expected an object at bones[0]');
  expect(msg({ bones: [{ name: 'root', skin: 'yes' }] })).toBe('Expected a boolean at bones[0].skin');
  expect(msg({ bones: [{ name: 'root', transform: 'weird' }] })).toBe("Invalid transform mode 'weird' at bones[0].transform");
  expect(msg({ bones: [{ name: 'root', color: 'zz' }] })).toBe("Invalid color 'zz' at bones[0].color");
  expect(msg({ bones: [{ name: 'root', color: 12 }] })).toBe('Expected a string at bones[0].color');
  expect(msg({ slots: {} })).toBe('Expected an array at slots');
  expect(msg({ slots: [{ name: 's', bone: 'root', blend: 'weird' }] })).toBe("Invalid blend mode 'weird' at slots[0].blend");
  expect(msg({ slots: [{ name: 's', bone: 'root', dark: 'abc' }] })).toBe("Invalid color 'abc' at slots[0].dark");
  expect(msg({ slots: [{ name: 's', bone: 'root', attachment: 5 }] })).toBe('Expected a string at slots[0].attachment');
  expect(msg({ slots: [{ name: 's' }] })).toBe('Expected a string at slots[0].bone');
  expect(msg({ slots: [{ name: 's', bone: 'nope' }] })).toBe("Slot 's' has unknown bone 'nope'.");
  expect(thrown(JSON.stringify({ skeleton: { fps: 'x' }, bones: [{ name: 'root' }] }))).toMatchObject({ message: 'Expected a number at skeleton.fps' });
  expect(thrown(JSON.stringify({ skeleton: { images: 3 }, bones: [{ name: 'root' }] }))).toMatchObject({ message: 'Expected a string at skeleton.images' });
  for (const err of [thrown(file({ bones: [7] })), thrown(file({ slots: {} }))]) expect(err).toBeInstanceOf(SpineFormatError);
});
test('slot attachment names, blend modes and dark colors', () => {
  const { doc } = readSpineJson(file({ slots: [
    { name: 'a', bone: 'root', attachment: null, color: 'ff000080', dark: '112233' },
    { name: 'b', bone: 'root', blend: 'multiply', attachment: 'x' },
    { name: 'c', bone: 'root', blend: 'screen' }] }));
  expect(doc.slots.map(s => s.attachmentName)).toEqual([null, 'x', null]);
  expect(doc.slots.map(s => s.blend)).toEqual(['normal', 'multiply', 'screen']);
  expect(formatColor(doc.slots[0].color)).toBe('ff000080'); expect(formatColor(doc.slots[0].darkColor!, false)).toBe('112233');
  expect(doc.slots[1].darkColor).toBeNull(); expect(formatColor(doc.slots[1].color)).toBe('ffffffff');
});
test('skins: unknown slots, number arrays, mesh codec errors', () => {
  const skinFile = (skins: unknown) => file({ slots: [{ name: 's', bone: 'root' }], skins });
  expect(thrown(skinFile([{ name: 'default', attachments: { nope: {} } }]))).toMatchObject({
    message: "Skin 'default' references unknown slot 'nope'." });
  expect(thrown(skinFile({ extra: { nope: {} } }))).toMatchObject({ message: "Skin 'extra' references unknown slot 'nope'." });
  expect(thrown(skinFile({ default: [] }))).toMatchObject({ message: 'Expected an object at skins.default' });
  expect(thrown(skinFile('x'))).toMatchObject({ message: 'Expected an array or an object at skins' });
  expect(thrown(skinFile([{ attachments: {} }]))).toMatchObject({ message: 'Expected a string at skins[0].name' });
  expect(thrown(skinFile([{ name: 'default', attachments: [] }]))).toMatchObject({ message: 'Expected an object at skins[0].attachments' });
  expect(thrown(skinFile([{ name: 'default', attachments: { s: { k: { type: 5 } } } }]))).toMatchObject({
    message: 'Expected a string at skins[0].attachments.s.k.type' });
  expect(thrown(skinFile([{ name: 'default', attachments: { s: { k: { width: 'big' } } } }]))).toMatchObject({
    message: 'Expected a number at skins[0].attachments.s.k.width' });
  expect(thrown(skinFile({ default: { s: { k: { height: {} } } } }))).toMatchObject({
    message: 'Expected a number at skins.default.s.k.height' });
  expect(thrown(withMesh({ vertices: [0, 0, 1, 'x', 1, 1] }))).toMatchObject({
    message: 'Expected a number at skins[0].attachments.s.m.vertices[3]' });
  expect(thrown(withMesh({ uvs: [0, 0, 1, null, 1, 1] }))).toMatchObject({ message: 'Expected a number at skins[0].attachments.s.m.uvs[3]' });
  expect(thrown(withMesh({ triangles: [0, 1, '2'] }))).toMatchObject({
    message: 'Expected a number at skins[0].attachments.s.m.triangles[2]' });
  expect(thrown(withMesh({ edges: [0, 'y'] }))).toMatchObject({ message: 'Expected a number at skins[0].attachments.s.m.edges[1]' });
  expect(thrown(withMesh({ uvs: undefined }))).toMatchObject({ message: 'Expected an array at skins[0].attachments.s.m.uvs' });
  expect(thrown(withMesh({ vertices: 'abc' }))).toMatchObject({ message: 'Expected an array at skins[0].attachments.s.m.vertices' });
  expect(thrown(withMesh({ hull: undefined }))).toMatchObject({ message: 'Expected a number at skins[0].attachments.s.m.hull' });
  // codec errors pass through unchanged
  expect(thrown(withMesh({ uvs: [0, 0], vertices: [1, 9, 0, 0, 1] }))).toMatchObject({
    message: 'Mesh vertex references bone index 9, but the skeleton has 1 bones' });
  expect(thrown(withMesh({ vertices: [0, 0, 1] }))).toBeInstanceOf(SpineFormatError);
});
test('the object skin form (3.6/3.7) and extra skins', () => {
  const { doc } = readSpineJson(file({ slots: [{ name: 's', bone: 'root' }], skins: {
    default: { s: { a: { width: 1, height: 1 } } }, alt: { s: { a: { path: 'alt/a', width: 2, height: 2 } } } } }, { spine: '3.7.0' }));
  expect(doc.skins.map(k => k.name)).toEqual(['default', 'alt']);
  expect(doc.skins.map(k => k.entries.length)).toEqual([1, 1]);
  expect(doc.skins[1].preserved).toEqual({});
  expect(new Set(doc.skins.map(k => k.id)).size).toBe(2);
});
test('the default skin is always skins[0]: moved first by name, or added when the file has none', () => {
  const slots = [{ name: 's', bone: 'root' }, { name: 'u', bone: 'root' }];
  const region = { width: 1, height: 1 };
  // 3.6/3.7 object form: JS lists integer-like keys first, so the skin called "1" would become skins[0]
  const objectForm = readSpineJson(file({ slots, skins: { default: { s: { a: region } }, '1': { u: { b: region } } } }, { spine: '3.6.50' }));
  expect(objectForm.doc.skins.map(k => k.name)).toEqual(['default', '1']);
  const [def, one] = objectForm.doc.skins; const [s, u] = objectForm.doc.slots;
  expect(findAttachment(objectForm.doc, def, u.id, 'b')).toBeNull();            // default no longer finds skin "1"'s attachment
  expect(findAttachment(objectForm.doc, one, s.id, 'a')).toMatchObject({ type: 'region', name: 'a' });   // skin "1" falls back to default
  expect(findAttachment(objectForm.doc, one, u.id, 'b')).toMatchObject({ type: 'region', name: 'b' });

  // 3.8 array form without a skin called "default": an empty one comes first, the named skins keep their order
  const noDefault = readSpineJson(file({ slots, skins: [
    { name: 'A', attachments: { s: { a: region } } }, { name: 'B', attachments: { u: { b: region } } }] }));
  expect(noDefault.doc.skins.map(k => k.name)).toEqual(['default', 'A', 'B']);
  const [base, a, b] = noDefault.doc.skins; const [s2, u2] = noDefault.doc.slots;
  expect(base.entries).toEqual([]); expect(base.preserved).toEqual({});
  expect(findAttachment(noDefault.doc, b, s2.id, 'a')).toBeNull();              // B no longer finds A's attachment
  expect(findAttachment(noDefault.doc, a, u2.id, 'b')).toBeNull();
  expect(findAttachment(noDefault.doc, a, s2.id, 'a')).toMatchObject({ type: 'region' });
  expect(new Set(noDefault.doc.skins.map(k => k.id)).size).toBe(3);

  // a "default" skin that is not listed first is moved to the front; the others keep their order
  const late = readSpineJson(file({ slots, skins: [
    { name: 'A', attachments: { s: { a: region } } }, { name: 'default', attachments: { u: { b: region } } }, { name: 'C' }] }));
  expect(late.doc.skins.map(k => k.name)).toEqual(['default', 'A', 'C']);
  expect(late.doc.skins[0].entries).toHaveLength(1);
  expect(findAttachment(late.doc, late.doc.skins[1], late.doc.slots[1].id, 'b')).toMatchObject({ type: 'region' });
});
test('preserved attachments and skin sections warn once each', () => {
  const { doc, warnings } = readSpineJson(file({ slots: [{ name: 's', bone: 'root' }], skins: [{ name: 'default',
    attachments: { s: { clip: { type: 'clipping', end: 's', vertexCount: 3, vertices: [0, 0, 1, 0, 0, 1] },
      lm: { type: 'linkedmesh', parent: 'm', width: 1, height: 1 } } },
    ik: ['x'], transform: ['y'], path: ['z'] }] }));
  expect(doc.skins[0].preserved).toEqual({ ik: ['x'], transform: ['y'], path: ['z'] });
  expect(doc.skins[0].entries.map(e => [e.key, e.attachment.type === 'preserved' && e.attachment.spineType])).toEqual([['clip', 'clipping'], ['lm', 'linkedmesh']]);
  expect([...warnings].sort()).toEqual([
    "Attachment 'clip' (clipping) in slot 's' is preserved; unweighted polygon points can be edited in setup.",
    "Attachment 'lm' (linkedmesh) in slot 's' is preserved and rendered when its source mesh is available.",
    "Skin 'default' bones/constraints are preserved; skin-dependent constraints preview where supported.",
  ]);
});
test('root-level sections are preserved with one warning each; empty ones are dropped', () => {
  const { doc, warnings } = readSpineJson(file({ ik: [{ name: 'i' }], transform: [{ name: 't' }], path: [{ name: 'p' }], events: { e: {} } }));
  expect(doc.extras).toEqual({ ik: [{ name: 'i' }], transform: [{ name: 't' }], path: [{ name: 'p' }], events: { e: {} } });
  expect(warnings).toEqual([
    'IK constraints are preserved; supported one/two bone IK can be previewed and edited.',
    'Transform constraints are preserved; supported constraints can be previewed and edited.',
    'Path constraints are preserved; supported constraints can be previewed and edited.',
    'Events are preserved and can be edited in the Events panel.']);
  const empty = readSpineJson(file({ ik: [], transform: [], path: [], events: {} }));
  expect(empty.doc.extras).toEqual({}); expect(empty.warnings).toEqual([]);
  expect(thrown(file({ ik: {} }))).toMatchObject({ message: 'Expected an array at ik' });
  expect(thrown(file({ events: [] }))).toMatchObject({ message: 'Expected an object at events' });
});
test('animations: unknown targets and bad keys', () => {
  const anim = (a: Record<string, unknown>) => file({ slots: [{ name: 's', bone: 'root' }], animations: { a } });
  expect(thrown(anim({ bones: { nope: {} } }))).toMatchObject({ message: "Animation 'a' references unknown bone 'nope'." });
  expect(thrown(anim({ slots: { nope: {} } }))).toMatchObject({ message: "Animation 'a' references unknown slot 'nope'." });
  expect(thrown(anim({ drawOrder: [{ offsets: [{ slot: 'nope', offset: 1 }] }] }))).toMatchObject({
    message: "Animation 'a' references unknown slot 'nope'." });
  expect(thrown(anim({ bones: { root: { rotate: [{ angle: 'x' }] } } }))).toMatchObject({
    message: 'Expected a number at animations.a.bones.root.rotate[0].angle' });
  expect(thrown(anim({ bones: { root: { translate: [{ time: 'x' }] } } }))).toMatchObject({
    message: 'Expected a number at animations.a.bones.root.translate[0].time' });
  expect(thrown(anim({ bones: { root: { scale: [{ y: [] }] } } }))).toMatchObject({
    message: 'Expected a number at animations.a.bones.root.scale[0].y' });
  expect(thrown(anim({ bones: { root: { rotate: {} } } }))).toMatchObject({ message: 'Expected an array at animations.a.bones.root.rotate' });
  expect(thrown(anim({ bones: { root: { rotate: [5] } } }))).toMatchObject({ message: 'Expected an object at animations.a.bones.root.rotate[0]' });
  expect(thrown(anim({ bones: { root: { rotate: [{ curve: true }] } } }))).toMatchObject({
    message: 'Invalid curve at animations.a.bones.root.rotate[0]' });
  expect(thrown(anim({ slots: { s: { attachment: [{ name: 4 }] } } }))).toMatchObject({
    message: 'Expected a string at animations.a.slots.s.attachment[0].name' });
  expect(thrown(anim({ slots: { s: { color: [{ time: 1 }] } } }))).toMatchObject({
    message: 'Expected a string at animations.a.slots.s.color[0].color' });
  expect(thrown(anim({ slots: { s: { color: [{ color: 'nope' }] } } }))).toMatchObject({
    message: "Invalid color 'nope' at animations.a.slots.s.color[0].color" });
  expect(thrown(anim({ drawOrder: [{ offsets: [{ slot: 's' }] }] }))).toMatchObject({
    message: 'Expected a number at animations.a.drawOrder[0].offsets[0].offset' });
  expect(thrown(anim({ drawOrder: [{ offsets: {} }] }))).toMatchObject({ message: 'Expected an array at animations.a.drawOrder[0].offsets' });
  expect(thrown(anim({ bones: [] }))).toMatchObject({ message: 'Expected an object at animations.a.bones' });
  expect(thrown(file({ animations: { a: 5 } }))).toMatchObject({ message: 'Expected an object at animations.a' });
  expect(thrown(file({ animations: [] }))).toMatchObject({ message: 'Expected an object at animations' });
  // draw order codec errors pass through
  expect(thrown(anim({ drawOrder: [{ offsets: [{ slot: 's', offset: 5 }] }] }))).toMatchObject({
    message: 'Draw order moves slot index 0 to invalid position 5' });
  expect(thrown(anim({ drawOrder: [{ offsets: [{ slot: 's', offset: 0 }, { slot: 's', offset: 0 }] }] }))).toBeInstanceOf(SpineFormatError);
});
test('a bone timeline other than rotate/translate/scale/shear is dropped with a warning', () => {
  const { doc, warnings } = readSpineJson(file({ animations: { a: { bones: { root: { rotate: [{ angle: 1 }], translatex: [{ x: 1 }] } } } } }));
  expect(Object.keys(doc.animations[0].bones[doc.bones[0].id])).toEqual(['rotate']);
  expect(warnings).toEqual(["Animation 'a': translatex timelines on bone 'root' are not supported and were dropped."]);
});
test('key defaults, stable sorting and sorted-key warnings for slots and draw order', () => {
  const text = file({ slots: [{ name: 's', bone: 'root' }, { name: 't', bone: 'root' }], animations: { a: {
    bones: { root: {
      rotate: [{ time: 1, angle: 1 }, { time: 0, angle: 2 }, { time: 1, angle: 3 }],
      scale: [{ time: 2 }, { time: 1, x: 3 }], shear: [{ time: 0.5, x: 1 }, { time: 1 }] } },
    slots: {
      s: { attachment: [{ time: 2, name: 'b' }, { name: 'a' }, { time: 1 }], color: [{ time: 1, color: 'ffffff' }, { color: '00000000' }] },
      t: { attachment: [{ name: 'a' }, { time: 1, name: 'b' }] } },
    drawOrder: [{ time: 2, offsets: [{ slot: 's', offset: 1 }] }, { time: 1 }] } } });
  const { doc, warnings } = readSpineJson(text);
  const a = doc.animations[0]; const [s, t] = doc.slots;
  expect(a.bones[doc.bones[0].id].rotate!.map(k => k.angle)).toEqual([2, 1, 3]);   // equal times keep their order
  expect(a.bones[doc.bones[0].id].scale!.map(k => [k.time, k.x, k.y])).toEqual([[1, 3, 1], [2, 1, 1]]);
  expect(a.bones[doc.bones[0].id].shear!.map(k => [k.time, k.x, k.y])).toEqual([[0.5, 1, 0], [1, 0, 0]]);
  expect(a.slots[s.id].attachment).toEqual([{ time: 0, name: 'a' }, { time: 1, name: null }, { time: 2, name: 'b' }]);
  expect(a.slots[s.id].color!.map(k => formatColor(k.color))).toEqual(['00000000', 'ffffffff']);
  expect(a.slots[t.id].attachment!.map(k => k.time)).toEqual([0, 1]);
  expect(a.drawOrder).toEqual([{ time: 1, order: null }, { time: 2, order: [t.id, s.id] }]);
  expect([...warnings].sort()).toEqual([
    "Animation 'a': keys out of order on bone 'root' rotate; sorted by time.",
    "Animation 'a': keys out of order on bone 'root' scale; sorted by time.",
    "Animation 'a': keys out of order on slot 's' attachment; sorted by time.",
    "Animation 'a': keys out of order on slot 's' color; sorted by time.",
    "Animation 'a': keys out of order on drawOrder; sorted by time.",
  ].sort());
});
test('draw order keys: no offsets or an empty array mean the setup order', () => {
  const { doc } = readSpineJson(file({ slots: [{ name: 's', bone: 'root' }], animations: { a: {
    drawOrder: [{ time: 0, offsets: [] }, { time: 1 }, { time: 2, offsets: [{ slot: 's', offset: 0 }] }] } } }));
  expect(doc.animations[0].drawOrder).toEqual([{ time: 0, order: null }, { time: 1, order: null }, { time: 2, order: [doc.slots[0].id] }]);
});
test('slot timelines other than attachment/color are preserved, and only then', () => {
  const { doc, warnings } = readSpineJson(file({ slots: [{ name: 's', bone: 'root' }, { name: 't', bone: 'root' }], animations: { a: { slots: {
    s: { attachment: [{ name: 'a' }] }, t: { twoColor: [{ time: 1 }], rgb: [] } } } } }));
  const [s, t] = doc.slots;
  expect([...warnings].sort()).toEqual([
    "Animation 'a': rgb timelines on slot 't' are kept on export but cannot be edited in this version.",
    "Animation 'a': twoColor timelines on slot 't' are kept on export but cannot be edited in this version.",
  ]);
  expect('preserved' in doc.animations[0].slots[s.id]).toBe(false);
  expect(doc.animations[0].slots[t.id]).toEqual({ preserved: { twoColor: [{ time: 1 }], rgb: [] } });
});
test('colors are per-object copies and curves are the shared frozen constants', () => {
  const { doc } = readSpineJson(file({ bones: [{ name: 'root' }, { name: 'b', parent: 'root' }],
    slots: [{ name: 's', bone: 'root' }, { name: 't', bone: 'root' }],
    skins: [{ name: 'default', attachments: { s: { r1: { width: 1, height: 1 }, r2: { width: 1, height: 1 } } } }],
    animations: { a: { bones: { root: { rotate: [{ angle: 1 }, { time: 1, angle: 2 }] } } } } }));
  const colors = [...doc.bones.map(b => b.color), ...doc.slots.map(s => s.color),
    ...doc.skins[0].entries.map(e => (e.attachment as { color: typeof WHITE }).color)];
  expect(new Set(colors).size).toBe(colors.length);
  expect(colors.includes(WHITE)).toBe(false); expect(colors.includes(DEFAULT_BONE_COLOR)).toBe(false);
  const rotate = doc.animations[0].bones[doc.bones[0].id].rotate!;
  expect(rotate[0].curve).toBe(LINEAR); expect(rotate[1].curve).toBe(LINEAR);
  expect(Object.isFrozen(LINEAR)).toBe(true); expect(LINEAR).toEqual({ type: 'linear' });
});
test('names that clash with Object.prototype members are plain data', () => {
  const text = '{"skeleton":{},"bones":[{"name":"root"},{"name":"__proto__","parent":"root"},{"name":"toString","parent":"__proto__"}],'
    + '"slots":[{"name":"__proto__","bone":"__proto__"},{"name":"constructor","bone":"toString"}],'
    + '"skins":[{"name":"__proto__","attachments":{"constructor":{"__proto__":{"width":1,"height":2},"valueOf":{"width":3,"height":4}}},"__proto__":{"k":1}}],'
    + '"events":{"__proto__":{"int":1}},'
    + '"animations":{"__proto__":{"bones":{"__proto__":{"rotate":[{"angle":5}]},"toString":{"shear":[{"x":1}]}},'
    + '"slots":{"constructor":{"__proto__":[{"time":1}]}},"__proto__":[{"time":2}]}}}';
  const { doc } = readSpineJson(text);
  expect(doc.bones.map(b => b.name)).toEqual(['root', '__proto__', 'toString']);
  expect(doc.bones[2].parentId).toBe(doc.bones[1].id);
  expect(doc.slots.map(s => [s.name, s.boneId])).toEqual([['__proto__', doc.bones[1].id], ['constructor', doc.bones[2].id]]);
  expect(doc.skins.map(k => k.name)).toEqual(['default', '__proto__']);   // no skin is called default, so an empty one is added first
  const skin = doc.skins[1];
  expect(Object.keys(skin.preserved)).toEqual(['__proto__']); expect(Object.getPrototypeOf(skin.preserved)).toBe(Object.prototype);
  expect(skin.entries.map(e => [e.slotId, e.key])).toEqual([[doc.slots[1].id, '__proto__'], [doc.slots[1].id, 'valueOf']]);
  expect(Object.keys(doc.extras.events!)).toEqual(['__proto__']);
  const anim = doc.animations[0];
  expect(anim.name).toBe('__proto__');
  expect(Object.keys(anim.preserved)).toEqual(['__proto__']); expect(Object.getPrototypeOf(anim.preserved)).toBe(Object.prototype);
  expect(anim.preserved['__proto__']).toEqual([{ time: 2 }]);
  expect(anim.bones[doc.bones[1].id].rotate![0].angle).toBe(5); expect(anim.bones[doc.bones[2].id].shear![0].x).toBe(1);
  expect(Object.keys(anim.bones).sort()).toEqual([doc.bones[1].id, doc.bones[2].id].sort());
  const preserved = anim.slots[doc.slots[1].id].preserved!;
  expect(Object.keys(preserved)).toEqual(['__proto__']); expect(Object.getPrototypeOf(preserved)).toBe(Object.prototype);
});
test('duplicate names resolve to the first match, like core lookups', () => {
  const { doc } = readSpineJson(file({ bones: [{ name: 'root' }, { name: 'x', parent: 'root' }, { name: 'x', parent: 'root' }, { name: 'y', parent: 'x' }],
    slots: [{ name: 's', bone: 'x' }] }));
  expect(doc.bones[3].parentId).toBe(doc.bones[1].id); expect(doc.slots[0].boneId).toBe(doc.bones[1].id);
});
