import { expect, test } from 'vitest';
import { addPathThroughBones, editablePath, movePathVertex, pathEditorData } from '../../src/core/edit-path';
import { addPathSlot } from '../../src/core/path-constraint';
import { createBone, createDoc } from '../../src/core/model';
import { setupBounds } from '../../src/core/bounds';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { createSetupPose, inverseTransformPoint, updateWorldTransforms } from '../../src/core/pose';
import { decodeMeshVertices } from '../../src/io/spine-json/mesh';

test('editing an open path preserves the source and exports recalculated setup lengths', () => {
  const base = createDoc();
  const parent = createBone('parent', base.bones[0].id, { scaleX: 2, scaleY: 2 });
  base.bones.push(parent);
  const doc = addPathSlot(base, parent.id);
  const attachment = doc.skins[0].entries[0].attachment;
  const path = editablePath(attachment)!;
  const changed = movePathVertex(doc, doc.skins[0].id, doc.slots[0].id, 'path', 2, 20, 20);
  expect(path.xy[5]).toBe(0);
  const edited = changed.skins[0].entries[0].attachment;
  if (edited.type !== 'preserved') throw new Error('Expected path');
  expect((edited.raw.vertices as number[])[5]).toBe(20);
  expect((edited.raw.lengths as number[])[0]).toBeGreaterThan(120);
  const reopened = readSpineJson(writeSpineJson(changed)).doc;
  expect(editablePath(reopened.skins[0].entries[0].attachment)?.xy[5]).toBe(20);
  expect(setupBounds(reopened).height).toBeGreaterThan(0);
  expect(() => movePathVertex(doc, doc.skins[0].id, doc.slots[0].id, 'path', 0, 0, 0)).toThrow('Invalid path point');
});

test('a new path has one length per knot too', () => {
  const base = createDoc(), bone = createBone('bone', base.bones[0].id, { length: 90 });
  base.bones.push(bone);
  for (const closed of [false, true]) for (const doc of [addPathSlot(base, bone.id, closed), addPathThroughBones(base, [bone.id], closed)]) {
    const { attachment } = doc.skins[0].entries[0];
    if (attachment.type !== 'preserved') throw new Error('Expected path');
    expect(attachment.raw.lengths).toHaveLength(Number(attachment.raw.vertexCount) / 3);
  }
});

test('closed paths accept their seam handles and reject invalid weights', () => {
  const base = createDoc();
  const doc = addPathSlot(base, base.bones[0].id, true);
  const changed = movePathVertex(doc, doc.skins[0].id, doc.slots[0].id, 'path', 0, 5, -25);
  const edited = changed.skins[0].entries[0].attachment;
  if (edited.type !== 'preserved') throw new Error('Expected path');
  expect((edited.raw.vertices as number[]).slice(0, 2)).toEqual([5, -25]);
  expect((edited.raw.lengths as number[])).toHaveLength(2);
  const original = doc.skins[0].entries[0].attachment;
  if (original.type !== 'preserved') throw new Error('Expected path');
  original.raw.vertices = Array.from({ length: 6 }, (_, i) => [1, 0, i, i, 0]).flat();
  expect(editablePath(original)).toBeNull();
  expect(() => movePathVertex(doc, doc.skins[0].id, doc.slots[0].id, 'path', 0, 1, 2)).toThrow('weights');
});

test('moving a weighted point preserves influence weights and leaves other points in place', () => {
  const base = createDoc();
  const arm = createBone('arm', base.bones[0].id, { x: 10, y: -3, rotation: 50, scaleX: 1.5, scaleY: 0.7 });
  base.bones.push(arm);
  const doc = addPathSlot(base, base.bones[0].id, true);
  const attachment = doc.skins[0].entries[0].attachment;
  if (attachment.type !== 'preserved') throw new Error('Expected path');
  const setup = createSetupPose(doc); updateWorldTransforms(doc, setup);
  const xy = (attachment.raw.vertices as number[]).slice();
  attachment.raw.vertices = Array.from({ length: 6 }, (_, i) => {
    const x = xy[i * 2], y = xy[i * 2 + 1];
    const [ax, ay] = inverseTransformPoint(setup.world[1], x, y);
    return [2, 0, x, y, 0.25, 1, ax, ay, 0.75];
  }).flat();
  const old = pathEditorData(doc, doc.slots[0].id, attachment, setup)!;
  const changed = movePathVertex(doc, doc.skins[0].id, doc.slots[0].id, 'path', 1, -15, 4);
  const result = changed.skins[0].entries[0].attachment;
  const moved = pathEditorData(changed, changed.slots[0].id, result, setup)!;
  expect(moved.weighted).toBe(true);
  expect(moved.xy[2]).toBeCloseTo(-15); expect(moved.xy[3]).toBeCloseTo(4);
  for (let i = 0; i < old.xy.length; i++) if (i !== 2 && i !== 3) expect(moved.xy[i]).toBeCloseTo(old.xy[i]);
  if (result.type !== 'preserved') throw new Error('Expected path');
  const decoded = decodeMeshVertices(result.raw.vertices as number[], 12, doc.bones.map(b => b.id));
  if (!decoded.weighted) throw new Error('Expected weighted path');
  expect(decoded.influences[1].weights).toEqual([0.25, 0.75]);
  expect(decoded.influences[1].boneIds).toEqual([doc.bones[0].id, arm.id]);
  expect(pathEditorData(doc, doc.slots[0].id, attachment, setup)!.xy[2]).toBeCloseTo(-20);
  const reopened = readSpineJson(writeSpineJson(changed)).doc;
  const reopenedPose = createSetupPose(reopened); updateWorldTransforms(reopened, reopenedPose);
  expect(pathEditorData(reopened, reopened.slots[0].id, reopened.skins[0].entries[0].attachment, reopenedPose)!.xy[2]).toBeCloseTo(-15);
  const originalBytes = JSON.stringify(attachment.raw.vertices);
  doc.bones[1].scaleX = 0;
  expect(() => movePathVertex(doc, doc.skins[0].id, doc.slots[0].id, 'path', 1, -15, 4)).toThrow('zero scale');
  expect(JSON.stringify(attachment.raw.vertices)).toBe(originalBytes);
});
