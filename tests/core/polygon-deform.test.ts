import { expect, test } from 'vitest';
import { createAnimation, createDoc } from '../../src/core/model';
import { addPolygonSlot, polygonWorldVertices } from '../../src/core/polygon-attachment';
import { deformAt, removeDeformKey, setDeformKey, setUnweightedDeformVertexKey } from '../../src/core/deform';
import { deformAttachment } from '../../src/core/deform-attachment';
import { graphTracks, setGraphTrackKeyValue } from '../../src/core/graph-tracks';
import { poseAt } from '../../src/core/animation';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { readSpineJson } from '../../src/io/spine-json/read';

test('polygon deform interpolates, edits in graph, and round trips through Spine JSON', () => {
  const base = createDoc(); let doc = addPolygonSlot(base, base.bones[0].id, 'clipping');
  const animation = createAnimation('warp'); doc.animations.push(animation);
  const skinId = doc.skins[0].id, slotId = doc.slots[0].id;
  doc = setDeformKey(doc, animation.id, skinId, slotId, 'clipping', 0);
  doc = setUnweightedDeformVertexKey(doc, animation.id, skinId, slotId, 'clipping', 1, 0, -20, -40);
  let mesh = deformAttachment(doc, doc.skins[0].entries[0].attachment)!;
  expect(deformAt(doc.animations[0], 'default', 'clipping', 'clipping', mesh, 0.5)[0]).toBeCloseTo(10);
  expect(polygonWorldVertices(doc, poseAt(doc, doc.animations[0], 0.5), doc.skins[0], 0)?.[0]).toBeCloseTo(-30);
  const track = graphTracks(doc, doc.animations[0], null, slotId, doc.skins[0], 'clipping', 0)
    .find(item => item.target.kind === 'deform' && item.target.coordinate === 0)!;
  expect(track.keys.map(k => k.value)).toEqual([0, 20]);
  doc = setGraphTrackKeyValue(doc, animation.id, track.target, 1, 12);
  mesh = deformAttachment(doc, doc.skins[0].entries[0].attachment)!;
  expect(deformAt(doc.animations[0], 'default', 'clipping', 'clipping', mesh, 1)[0]).toBe(12);
  const imported = readSpineJson(writeSpineJson(doc)).doc;
  const importedMesh = deformAttachment(imported, imported.skins[0].entries[0].attachment)!;
  expect(deformAt(imported.animations[0], 'default', 'clipping', 'clipping', importedMesh, 1)[0]).toBe(12);
  const removed = removeDeformKey(doc, animation.id, skinId, slotId, 'clipping', 1);
  expect(deformAt(removed.animations[0], 'default', 'clipping', 'clipping', mesh, 1)[0]).toBe(0);
});

test('legacy FFD data is preserved and cannot be silently overwritten', () => {
  const base = createDoc(), doc = addPolygonSlot(base, base.bones[0].id, 'boundingbox');
  const animation = createAnimation('old'); animation.preserved.ffd = { default: { boundingbox: { boundingbox: [{ time: 0 }] } } };
  doc.animations.push(animation);
  expect(() => setDeformKey(doc, animation.id, doc.skins[0].id, doc.slots[0].id, 'boundingbox', 0)).toThrow('Legacy FFD');
  expect(animation.preserved.ffd).toEqual({ default: { boundingbox: { boundingbox: [{ time: 0 }] } } });
});

test('a deform key without time means frame zero and can be edited or replaced', () => {
  const base = createDoc(), doc = addPolygonSlot(base, base.bones[0].id, 'clipping');
  const anim = createAnimation('warp');
  anim.preserved.deform = { default: { clipping: { clipping: [{ vertices: [4] }] } } };
  doc.animations.push(anim);
  const mesh = deformAttachment(doc, doc.skins[0].entries[0].attachment)!;
  expect(deformAt(anim, 'default', 'clipping', 'clipping', mesh, 0)[0]).toBe(4);
  const track = graphTracks(doc, anim, null, doc.slots[0].id, doc.skins[0], 'clipping')
    .find(item => item.target.kind === 'deform' && item.target.coordinate === 0)!;
  expect(track.keys[0]).toMatchObject({ time: 0, value: 4 });
  const edited = setGraphTrackKeyValue(doc, anim.id, track.target, 0, 9);
  expect(deformAt(edited.animations[0], 'default', 'clipping', 'clipping', mesh, 0)[0]).toBe(9);
  const replaced = setDeformKey(edited, anim.id, doc.skins[0].id, doc.slots[0].id, 'clipping', 0);
  const keys = (replaced.animations[0].preserved.deform as any).default.clipping.clipping;
  expect(keys).toHaveLength(1);
  expect(keys[0].time).toBe(0);
});
