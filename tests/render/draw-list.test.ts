import { expect, test } from 'vitest';
import { createSetupPose, updateWorldTransforms } from '../../src/core/pose';
import { parseColor } from '../../src/core/color';
import { WHITE, type MeshAttachment } from '../../src/core/model';
import { buildDrawList, FLOATS_PER_VERTEX, PLACEHOLDER_TINT } from '../../src/render/draw-list';
import { buildDoc } from '../helpers/build';

const make = () => {
  const doc = buildDoc({
    bones: [['root', null]],
    slots: [['s1', 'root', { attachmentName: 'a', color: parseColor('ff000080') }], ['s2', 'root', { attachmentName: 'b' }], ['s3', 'root', { attachmentName: 'a' }]],
    regions: [['s1', 'a', { width: 2, height: 2 }], ['s2', 'b', { width: 2, height: 2 }], ['s3', 'a', { width: 2, height: 2 }]],
  });
  const pose = createSetupPose(doc); updateWorldTransforms(doc, pose);
  return { doc, pose };
};

test('first vertex carries position, uv and premultiplied tint', () => {
  const { doc, pose } = make();
  const [cmd] = buildDrawList(doc, pose, doc.skins[0], n => n === 'a');
  const a = 128 / 255;
  expect(Array.from(cmd.vertices.slice(0, FLOATS_PER_VERTEX))).toEqual([-1, -1, 0, 1, a, 0, 0, a].map(Math.fround));
  expect(Array.from(cmd.indices.slice(0, 6))).toEqual([0, 1, 2, 2, 3, 0]);
});

test('missing texture becomes a placeholder; commands split on texture change', () => {
  const { doc, pose } = make();
  const cmds = buildDrawList(doc, pose, doc.skins[0], n => n === 'a');
  expect(cmds.map(c => c.texture)).toEqual(['a', null, 'a']);
  expect(Array.from(cmds[1].vertices.slice(4, 8))).toEqual(PLACEHOLDER_TINT.map(Math.fround));
});

test('consecutive slots with the same texture merge with offset indices', () => {
  const { doc, pose } = make();
  pose.drawOrder = [0, 2, 1];
  const cmds = buildDrawList(doc, pose, doc.skins[0], () => true);
  expect(cmds.map(c => c.texture)).toEqual(['a', 'b']);
  expect(Array.from(cmds[0].indices)).toEqual([0, 1, 2, 2, 3, 0, 4, 5, 6, 6, 7, 4]);
});

test('blend change splits, hidden and preserved attachments are skipped, meshes use their own uvs', () => {
  const { doc, pose } = make();
  doc.slots[2].blend = 'additive';
  pose.slots[1].attachmentKey = null;
  const mesh: MeshAttachment = { type: 'mesh', name: 'm', color: WHITE, uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2], vertices: { weighted: false, xy: [0, 0, 1, 0, 0, 1] }, hull: 3 };
  doc.skins[0].entries.push({ slotId: doc.slots[1].id, key: 'm', attachment: mesh });
  doc.skins[0].entries.push({ slotId: doc.slots[0].id, key: 'box', attachment: { type: 'preserved', spineType: 'boundingbox', raw: {} } });
  const cmds = buildDrawList(doc, pose, doc.skins[0], () => true);
  expect(cmds.map(c => [c.texture, c.blend])).toEqual([['a', 'normal'], ['a', 'additive']]);
  pose.slots[1].attachmentKey = 'm';
  pose.slots[0].attachmentKey = 'box';
  const withMesh = buildDrawList(doc, pose, doc.skins[0], () => true);
  expect(withMesh.map(c => c.texture)).toEqual(['m', 'a']);
  const m = withMesh[0];
  expect(Array.from(m.indices)).toEqual([0, 1, 2]);
  expect(Array.from(m.vertices.slice(2, 4))).toEqual([0, 0]);
});

test('a command never holds more than 65535 vertices', () => {
  const slots: [string, string, object?][] = [];
  const regions: [string, string, object?][] = [];
  for (let i = 0; i < 16400; i++) { slots.push([`s${i}`, 'root', { attachmentName: 'a' }]); regions.push([`s${i}`, 'a', { width: 1, height: 1 }]); }
  const doc = buildDoc({ bones: [['root', null]], slots: slots as any, regions: regions as any });
  const pose = createSetupPose(doc); updateWorldTransforms(doc, pose);
  const cmds = buildDrawList(doc, pose, doc.skins[0], () => true);
  expect(cmds.length).toBe(2);
  for (const c of cmds) expect(c.vertices.length / FLOATS_PER_VERTEX).toBeLessThanOrEqual(65535);
  expect(cmds.reduce((n, c) => n + c.vertices.length / FLOATS_PER_VERTEX, 0)).toBe(16400 * 4);
});
