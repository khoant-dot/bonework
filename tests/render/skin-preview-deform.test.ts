import { expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { setUnweightedDeformVertexKey } from '../../src/core/deform';
import { resolveDeformTarget } from '../../src/core/deform-attachment';
import { graphTracks } from '../../src/core/graph-tracks';
import { polygonWorldVertices } from '../../src/core/polygon-attachment';
import { composeSkinPreview, skinAttachmentSource } from '../../src/core/skin-preview';
import { setWeightedDeformWorldVertexKey } from '../../src/core/weighted-deform';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { buildDrawList } from '../../src/render/draw-list';

const mesh = { type: 'mesh', uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2], vertices: [0, 0, 20, 0, 0, 20], hull: 3 };
const bones = [{ name: 'root' }];

test('pinned direct, independent and nested linked meshes draw and edit the correct document timeline', () => {
  const raw = {
    skeleton: { spine: '3.8.99' }, bones, slots: [{ name: 'banner', bone: 'root', attachment: 'badge' }],
    skins: [
      { name: 'default', attachments: { banner: { badge: { ...mesh, path: 'base' } } } },
      { name: 'cloth', attachments: { banner: { badge: { ...mesh, path: 'cloth' } } } },
      { name: 'gold', attachments: { banner: { badge: { type: 'linkedmesh', skin: 'cloth', parent: 'badge', path: 'gold', deform: false } } } },
      { name: 'trim', attachments: { banner: { badge: { type: 'linkedmesh', skin: 'gold', parent: 'badge', path: 'trim' } } } },
      { name: 'active', attachments: {} },
    ],
    animations: { flutter: { deform: {
      default: { banner: { badge: [{ vertices: [2] }] } }, cloth: { banner: { badge: [{ vertices: [6] }] } },
      gold: { banner: { badge: [{ vertices: [14] }] } },
    } } },
  };
  const doc = readSpineJson(JSON.stringify(raw)).doc;
  const [base, cloth, gold, trim, active] = doc.skins;
  const slot = doc.slots[0], anim = doc.animations[0];
  const original = writeSpineJson(doc);
  for (const [pins, supplier, timeline, x] of [
    [[], base, base, 2], [[cloth.id, gold.id], cloth, cloth, 6],
    [[gold.id, cloth.id], gold, gold, 14], [[trim.id, gold.id, cloth.id], trim, gold, 14],
  ] as const) {
    const skin = composeSkinPreview(doc, active, pins);
    const draw = buildDrawList(doc, poseAt(doc, anim, 0, skin), skin, () => true)[0];
    expect(draw.texture).toBe(supplier === base ? 'base' : supplier.name);
    expect(draw.vertices[0]).toBe(x);
    expect(skinAttachmentSource(doc, skin, slot.id, 'badge')).toBe(supplier);
    const target = resolveDeformTarget(doc, skin, slot.id, 'badge')!;
    expect(target.skin).toBe(timeline);
    const graph = graphTracks(doc, anim, null, slot.id, skin, 'badge').find(track =>
      track.target.kind === 'deform' && track.target.coordinate === 0)!;
    expect(graph.target).toMatchObject({ skinName: timeline.name, attachment: 'badge' });
    expect(graph.keys[0].value).toBe(x);
    const keyed = setUnweightedDeformVertexKey(doc, anim.id, target.skin.id, slot.id, target.key, 1, 0, 27, 3);
    const edited = buildDrawList(keyed, poseAt(keyed, keyed.animations[0], 1, skin), skin, () => true)[0];
    expect(Array.from(edited.vertices.slice(0, 2))).toEqual([27, 3]);
    expect(keyed.animations[0].preserved.deform).toHaveProperty(timeline.name);
  }
  expect(writeSpineJson(doc)).toBe(original);
});

test('a pinned path supplies its own deform to a constraint and a pinned clipping polygon draws its animated shape', () => {
  const path = { type: 'path', closed: false, constantSpeed: true, vertexCount: 6,
    vertices: [-20, 0, 0, 0, 20, 0, 40, 0, 60, 0, 80, 0], lengths: [60] };
  const clip = { type: 'clipping', end: 'flag', vertexCount: 4, vertices: [0, 0, 15, 0, 15, 15, 0, 15] };
  const yShift = (count: number, y: number) => Array.from({ length: count * 2 }, (_, i) => i % 2 ? y : 0);
  const xShift = (count: number, x: number) => Array.from({ length: count * 2 }, (_, i) => i % 2 ? 0 : x);
  const raw = {
    skeleton: { spine: '3.8.99' }, bones: [...bones, { name: 'follow', parent: 'root', x: -30, length: 10 }],
    slots: [{ name: 'track', bone: 'root', attachment: 'curve' }, { name: 'mask', bone: 'root', attachment: 'area' },
      { name: 'flag', bone: 'root', attachment: 'image' }],
    path: [{ name: 'follow-path', bones: ['follow'], target: 'track', skin: true, position: 0, rotateMode: 'tangent' }],
    skins: [
      { name: 'default', attachments: { track: { curve: path }, mask: { area: clip }, flag: { image: { width: 100, height: 100 } } } },
      { name: 'art', attachments: { track: { curve: path }, mask: { area: clip } } },
      { name: 'rig', path: ['follow-path'], attachments: {} },
    ],
    animations: { slide: { deform: {
      default: { track: { curve: [{ vertices: yShift(6, -8) }] }, mask: { area: [{ vertices: xShift(4, -10) }] } },
      art: { track: { curve: [{ vertices: yShift(6, 20) }] }, mask: { area: [{ vertices: xShift(4, 15) }] } },
    } } },
  };
  const doc = readSpineJson(JSON.stringify(raw)).doc, [, art, rig] = doc.skins;
  for (const [pins, expectedY, expectedX, owner] of [[[], -8, -10, 'default'], [[art.id], 20, 15, 'art']] as const) {
    const preview = composeSkinPreview(doc, rig, pins);
    const pose = poseAt(doc, doc.animations[0], 0, preview);
    expect(pose.world[1].worldY).toBeCloseTo(expectedY);
    expect(polygonWorldVertices(doc, pose, preview, 1)?.[0]).toBeCloseTo(expectedX);
    const [flag] = buildDrawList(doc, pose, preview, () => true);
    const xs = Array.from(flag.vertices).filter((_, i) => i % 8 === 0);
    expect(Math.min(...xs)).toBeCloseTo(expectedX);
    expect(Math.max(...xs)).toBeCloseTo(expectedX + 15);
    for (const [index, key] of [[0, 'curve'], [1, 'area']] as const) {
      const graph = graphTracks(doc, doc.animations[0], null, doc.slots[index].id, preview, key);
      expect(graph.find(track => track.target.kind === 'deform')?.target).toMatchObject({ skinName: owner });
    }
  }
});

test('a weighted drag uses the combined animated pose while storing the key on the mesh owner', () => {
  const raw = {
    skeleton: { spine: '3.8.99' }, bones: [...bones, { name: 'handle', parent: 'root', skin: true }],
    slots: [{ name: 'art', bone: 'root', attachment: 'quad' }],
    skins: [{ name: 'default', attachments: {} }, { name: 'fabric', attachments: { art: { quad: { ...mesh,
      vertices: [1, 1, 0, 0, 1, 1, 1, 20, 0, 1, 1, 1, 0, 20, 1] } } } },
      { name: 'rig', bones: ['handle'], attachments: {} }],
    animations: { pull: { bones: { handle: { translate: [{ x: 10, y: 5 }] } } } },
  };
  const doc = readSpineJson(JSON.stringify(raw)).doc, [, fabric, rig] = doc.skins;
  const preview = composeSkinPreview(doc, fabric, [rig.id]);
  const anim = doc.animations[0], slot = doc.slots[0];
  const before = buildDrawList(doc, poseAt(doc, anim, 0, preview), preview, () => true)[0];
  expect(Array.from(before.vertices.slice(0, 2))).toEqual([10, 5]);
  const changed = setWeightedDeformWorldVertexKey(doc, anim.id, fabric.id, slot.id, 'quad', 0, 0, 16, 8, preview);
  const after = buildDrawList(changed, poseAt(changed, changed.animations[0], 0, preview), preview, () => true)[0];
  expect(Array.from(after.vertices.slice(0, 2))).toEqual([16, 8]);
  expect(Array.from(after.vertices.slice(8))).toEqual(Array.from(before.vertices.slice(8)));
  expect(Object.keys(changed.animations[0].preserved.deform as object)).toEqual(['fabric']);
  expect(anim.preserved.deform).toBeUndefined();
});
