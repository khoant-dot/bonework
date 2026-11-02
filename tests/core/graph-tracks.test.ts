import { expect, test } from 'vitest';
import { graphTracks, setGraphTrackKeyValue } from '../../src/core/graph-tracks';
import { createAnimation, createBone, createDoc, createSlot } from '../../src/core/model';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { addImageSlot } from '../../src/core/edit-attachments';
import { addVertexInfluence, bindMeshToBone, convertRegionToMesh } from '../../src/core/edit-mesh';
import { deformAt } from '../../src/core/deform';

test('graph edits slot color and constraint values without losing curve or other key fields', () => {
  const doc = createDoc();
  const arm = createBone('arm', doc.bones[0].id, { length: 10 });
  const target = createBone('target', doc.bones[0].id, { x: 10 });
  doc.bones.push(arm, target);
  const slot = createSlot('art', arm.id);
  doc.slots.push(slot);
  doc.extras.ik = [{ name: 'aim', bones: ['arm'], target: 'target' }];
  doc.extras.transform = [{ name: 'follow', bones: ['arm'], target: 'target' }];
  const anim = createAnimation('move');
  anim.slots[slot.id] = { color: [{ time: 0.5,
    color: { r: 0.2, g: 0.3, b: 0.4, a: 0.5 }, curve: { type: 'stepped' } }] };
  anim.preserved.ik = { aim: [{ time: 0.5, mix: 0.8, softness: 2, bendPositive: false, curve: 'stepped' }] };
  anim.preserved.transform = { follow: [{ time: 0.5, rotateMix: 0.3, translateMix: 0.6,
    scaleMix: 0.7, shearMix: 0.8, curve: 'stepped' }] };
  doc.animations.push(anim);
  const tracks = graphTracks(doc, anim, arm.id, slot.id);
  const edit = (current: typeof doc, label: string, value: number) => {
    const track = graphTracks(current, current.animations[0], arm.id, slot.id).find(t => t.label === label)!;
    return setGraphTrackKeyValue(current, anim.id, track.target, 0.5, value);
  };
  const changed = edit(edit(edit(doc, 'art / color g', 0.9), 'IK aim / softness', 4),
    'Transform follow / translateMix', 0.25);
  expect(changed.animations[0].slots[slot.id].color![0]).toMatchObject({
    color: { r: 0.2, g: 0.9, b: 0.4, a: 0.5 }, curve: { type: 'stepped' },
  });
  expect((changed.animations[0].preserved.ik as any).aim[0]).toMatchObject({
    mix: 0.8, softness: 4, bendPositive: false, curve: 'stepped',
  });
  expect((changed.animations[0].preserved.transform as any).follow[0]).toMatchObject({
    rotateMix: 0.3, translateMix: 0.25, curve: 'stepped',
  });
  expect(JSON.parse(writeSpineJson(changed)).animations.move.ik.aim[0].softness).toBe(4);
  expect(tracks.some(t => t.label === 'arm / rotation')).toBe(true);
  expect(() => edit(changed, 'art / color g', 1.2)).toThrow('between 0 and 1');
  expect(() => setGraphTrackKeyValue(changed, anim.id, tracks.find(t => t.label === 'IK aim / mix')!.target,
    1, 0.4)).toThrow('no longer exists');
});

test('graph exposes one deform vertex at a time and edits sparse weighted influence offsets', () => {
  const base = createDoc();
  const arm = createBone('arm', base.bones[0].id, { x: 5 });
  base.bones.push(arm);
  const image = addImageSlot(base, base.bones[0].id, 'quad', 20, 20);
  const meshDoc = convertRegionToMesh(image, image.skins[0].id, image.slots[0].id, 'quad');
  const bound = bindMeshToBone(meshDoc, meshDoc.skins[0].id, meshDoc.slots[0].id, 'quad', arm.id);
  const doc = addVertexInfluence(bound, bound.skins[0].id, bound.slots[0].id, 'quad', 0, base.bones[0].id, 0.4);
  const anim = createAnimation('warp');
  anim.preserved.deform = { default: { quad: { quad: [{ time: 0.5, offset: 2,
    vertices: [3, -4], curve: 'stepped' }] } } };
  doc.animations.push(anim);
  const tracks = graphTracks(doc, anim, null, doc.slots[0].id, doc.skins[0], 'quad', 0);
  const target = tracks.find(track => track.label === 'quad / deform vertex 1 influence 2 / x')!;
  expect(target.keys).toMatchObject([{ time: 0.5, value: 3, curve: { type: 'stepped' } }]);
  const changed = setGraphTrackKeyValue(doc, anim.id, target.target, 0.5, 9);
  const mesh = changed.skins[0].entries[0].attachment;
  if (mesh.type !== 'mesh') throw new Error('Expected weighted mesh');
  expect(deformAt(changed.animations[0], 'default', 'quad', 'quad', mesh, 0.5).slice(0, 4)).toEqual([0, 0, 9, -4]);
  const key = (changed.animations[0].preserved.deform as any).default.quad.quad[0];
  expect(key.curve).toBe('stepped');
  expect(JSON.parse(writeSpineJson(changed)).animations.warp.deform.default.quad.quad[0].vertices[2]).toBe(9);
  expect(graphTracks(doc, anim, null, doc.slots[0].id, doc.skins[0], 'quad', 1)
    .filter(track => track.target.kind === 'deform')).toHaveLength(2);
});
