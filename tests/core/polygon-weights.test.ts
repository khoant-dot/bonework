import { expect, test } from 'vitest';
import { createAnimation, createBone, createDoc } from '../../src/core/model';
import { poseAt } from '../../src/core/animation';
import { addPolygonSlot, addPolygonInfluence, bindPolygonToBone, changePolygonInfluence, editPolygon,
  movePolygonVertex, polygonEditorData, polygonInfluences, polygonWorldVertices, removePolygonInfluence } from '../../src/core/polygon-attachment';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

function fixture(type: 'clipping' | 'boundingbox' = 'clipping') {
  const base = createDoc();
  base.bones[0] = { ...base.bones[0], x: 9, y: -12, rotation: 25, scaleX: 1.3, scaleY: 0.9 };
  const arm = createBone('arm', base.bones[0].id, { x: 12, y: 4, rotation: -41, scaleX: 1.2, scaleY: 0.8 });
  base.bones.push(arm);
  const doc = addPolygonSlot(base, base.bones[0].id, type);
  const args = [doc.skins[0].id, doc.slots[0].id, type] as const;
  return { doc, args, arm, root: doc.bones[0] };
}

function world(doc: ReturnType<typeof createDoc>): number[] {
  return Array.from(polygonWorldVertices(doc, poseAt(doc, null, 0), doc.skins[0], 0) ?? []);
}

function sameWorld(a: number[], b: number[]) {
  expect(b.length).toBe(a.length);
  b.forEach((value, i) => expect(value).toBeCloseTo(a[i], 5));
}

test.each(['clipping', 'boundingbox'] as const)('%s setup shape survives binding, adding, removal, and JSON roundtrip', type => {
  const { doc, args, arm, root } = fixture(type), before = world(doc);
  const bound = bindPolygonToBone(doc, ...args, arm.id);
  sameWorld(before, world(bound));
  const added = addPolygonInfluence(bound, ...args, 1, root.id, 0.3);
  sameWorld(before, world(added));
  expect(polygonInfluences(added, added.skins[0].entries[0].attachment)![1].weights).toEqual([0.7, 0.3]);
  const reopened = readSpineJson(writeSpineJson(added)).doc;
  sameWorld(before, world(reopened));
  expect(polygonInfluences(reopened, reopened.skins[0].entries[0].attachment)![1].weights).toEqual([0.7, 0.3]);
  const removed = removePolygonInfluence(added, ...args, 1, root.id);
  sameWorld(before, world(removed));
  expect(polygonInfluences(removed, removed.skins[0].entries[0].attachment)![1].boneIds).toEqual([arm.id]);
  expect(polygonInfluences(doc, doc.skins[0].entries[0].attachment)).toBeNull();
});

test('changing a weighted polygon point and its influence updates the rendered shape', () => {
  const { doc, args, arm, root } = fixture();
  const bound = bindPolygonToBone(doc, ...args, arm.id);
  const added = addPolygonInfluence(bound, ...args, 1, root.id, 0.4);
  const changed = changePolygonInfluence(added, ...args, 1, root.id, { weight: 0.75 });
  expect(polygonInfluences(changed, changed.skins[0].entries[0].attachment)![1].weights).toEqual([0.25, 0.75]);
  const before = world(changed), moved = movePolygonVertex(changed, ...args, 1, before[2] + 17, before[3] - 11);
  expect(world(moved)[2]).toBeCloseTo(before[2] + 17, 5);
  expect(world(moved)[3]).toBeCloseTo(before[3] - 11, 5);
  const editor = polygonEditorData(moved, args[1], moved.skins[0].entries[0].attachment, poseAt(moved, null, 0));
  expect(editor?.weighted).toBe(true);
  expect(editor?.xy).toHaveLength(8);
  const clipped = editPolygon(moved, ...args, { end: moved.slots[0].name });
  expect((clipped.skins[0].entries[0].attachment as { raw: Record<string, unknown> }).raw.end).toBe(moved.slots[0].name);
  sameWorld(world(moved), world(clipped));
});

test('deform keys block changes to influence counts; invalid weights and missing bones are rejected', () => {
  const { doc, args, arm, root } = fixture();
  const anim = createAnimation('warp');
  anim.preserved.deform = { default: { clipping: { clipping: [{ time: 0, vertices: [2, 3] }] } } };
  const withDeform = { ...doc, animations: [anim] };
  expect(() => bindPolygonToBone(withDeform, ...args, root.id)).toThrow('deform keys');
  const bound = bindPolygonToBone(doc, ...args, arm.id);
  expect(() => addPolygonInfluence({ ...bound, animations: [anim] }, ...args, 1, root.id)).toThrow('deform keys');
  const legacy = createAnimation('old');
  legacy.preserved.ffd = { default: { clipping: { clipping: [{ time: 0, vertices: [1, 2] }] } } };
  expect(() => removePolygonInfluence({ ...bound, animations: [legacy] }, ...args, 1, arm.id)).toThrow('deform keys');
  expect(() => addPolygonInfluence(bound, ...args, 1, root.id, 0)).toThrow('Weight');
  expect(() => addPolygonInfluence(bound, ...args, 1, 'missing')).toThrow('existing bone');
  expect(() => changePolygonInfluence(bound, ...args, 1, arm.id, { weight: 0.4 })).toThrow('single influence');
  expect(() => removePolygonInfluence(bound, ...args, 1, arm.id)).toThrow('at least one influence');
  expect(() => movePolygonVertex(bound, ...args, 1, NaN, 3)).toThrow('finite');
});

test('singular influence bones cannot bind or drag a polygon point', () => {
  const { doc, args, arm, root } = fixture('boundingbox');
  const singular = { ...doc, bones: doc.bones.map(bone => bone.id === arm.id ? { ...bone, scaleX: 0 } : bone) };
  expect(() => bindPolygonToBone(singular, ...args, arm.id)).toThrow();
  const bound = bindPolygonToBone(doc, ...args, root.id);
  const weighted = { ...bound, bones: bound.bones.map(bone => bone.id === root.id ? { ...bone, scaleY: 0 } : bone) };
  expect(() => movePolygonVertex(weighted, ...args, 0, 3, 4)).toThrow();
});
