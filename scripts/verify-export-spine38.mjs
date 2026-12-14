// Opt-in integration check against a separately installed official Spine 3.8 runtime.
// The reference runtime is never shipped with Bonework.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { poseAt } from '../src/core/animation.ts';
import { buildDrawList } from '../src/render/draw-list.ts';
import { DEFAULT_EXPORT_SETTINGS, exportSkeleton } from '../src/io/export.ts';
import { loadSpineSkeleton } from '../src/io/load-spine.ts';
import { readSpineJson } from '../src/io/spine-json/read.ts';
import { decodePng } from '../src/io/png.ts';
import { createNodeFs } from '../src/cli/node-fs.ts';
import { solidPng } from '../tests/helpers/images.ts';
import { convertRegionToMesh } from '../src/core/edit-mesh.ts';
import { replaceMeshUvHull } from '../src/core/mesh-authoring.ts';
import { traceAlpha } from '../src/core/mesh-trace.ts';
import { imageNameOf } from '../src/core/model.ts';

if (!process.env.SPINE_38_RUNTIME) throw new Error('Set SPINE_38_RUNTIME to the official 3.8 spine-core.js');
const runtimeBytes = readFileSync(process.env.SPINE_38_RUNTIME), sandbox = {};
runInNewContext(runtimeBytes.toString('utf8'), sandbox, { timeout: 10000 });
const spine = sandbox.spine;
class Texture extends spine.Texture {
  setFilters() {} setWraps() {} dispose() {}
}
const raw = {
  skeleton: { spine: '3.8.99' },
  bones: [{ name: 'root' }, { name: 'target', parent: 'root', x: 15, y: 8 },
    { name: 'arm', parent: 'root', length: 10 }, { name: 'follow', parent: 'root', x: 4 }],
  slots: [{ name: 'mesh', bone: 'arm', attachment: 'mesh' }, { name: 'region', bone: 'follow', attachment: 'a' }],
  ik: [{ name: 'aim', order: 4, bones: ['arm'], target: 'target', mix: 0.5 }],
  transform: [{ name: 'follow', order: 4, bones: ['follow'], target: 'target', x: 8, y: -3, rotateMix: 0, translateMix: 0.25, scaleMix: 0, shearMix: 0 }],
  skins: [{ name: 'default', attachments: {
    mesh: { mesh: { type: 'mesh', path: 'a', width: 10, height: 10, hull: 4, uvs: [0, 1, 1, 1, 1, 0, 0, 0],
      triangles: [0, 1, 2, 2, 3, 0], edges: [0, 2],
      vertices: [1, 2, -5, -5, 1, 1, 2, 5, -5, 1, 1, 2, 5, 5, 1, 1, 2, -5, 5, 1] } },
    region: { a: { width: 10, height: 10 } },
  } }, { name: 'linked', attachments: { mesh: { mesh: { type: 'linkedmesh', skin: 'default', parent: 'mesh', path: 'a', deform: true } } } }],
  animations: { move: {
    bones: { target: { translate: [{ x: 0, y: 0 }, { time: 1, x: 5, y: 3 }] } },
    slots: { region: { attachment: [{ name: 'a' }, { time: 0.5, name: null }, { time: 1, name: 'a' }], twoColor: [] } },
    ik: { aim: [] }, transform: { follow: [] }, path: {}, events: [],
    deform: { default: { mesh: { mesh: [{ vertices: [] }, { time: 1, vertices: [0, 0, 2, 0, 2, 2, 0, 2] }], deleted: [] } } },
  } },
};
const fixtures = [{ name: 'mixed', doc: readSpineJson(JSON.stringify(raw)).doc, images: new Map([['a', solidPng(10, 10, [200, 100, 50, 128])]]) }];
if (process.env.BONEWORK_NUOC_FIXTURE) {
  const loaded = await loadSpineSkeleton(createNodeFs(), process.env.BONEWORK_NUOC_FIXTURE, { atlasPremultiplied: true });
  assert.equal(loaded.missing.length, 0, loaded.warnings.join('\n'));
  fixtures.push({ ...loaded, name: 'nuoc' });
  const skin = loaded.doc.skins[0], entry = skin.entries.find(e => e.key === 'Layer 1' && e.attachment.type === 'region')
    ?? skin.entries.find(e => e.attachment.type === 'region');
  assert.ok(entry, 'Expected a region to trace');
  const trace = traceAlpha(decodePng(loaded.images.get(imageNameOf(entry.key, entry.attachment))));
  const meshDoc = convertRegionToMesh(loaded.doc, skin.id, entry.slotId, entry.key);
  fixtures.push({ ...loaded, name: 'nuoc-traced', doc: replaceMeshUvHull(meshDoc, skin.id, entry.slotId, entry.key, trace.uvs) });
}
const output = resolve(process.env.BONEWORK_RUNTIME_EXPORT_DIR || 'work/export-check-0.28.21');
const results = [];
for (const fixture of fixtures) for (const variant of [
  { label: 'pma', pma: true, scale: 1 },
  { label: 'straight', pma: false, scale: 1 },
  { label: 'half-runtime', pma: true, scale: 0.5, nonessential: false },
]) {
  const name = `${fixture.name}-${variant.label}`;
  const settings = { ...DEFAULT_EXPORT_SETTINGS, ...variant, name, unityGuide: true };
  const result = await exportSkeleton(fixture.doc, async key => fixture.images.get(key) ?? null, settings);
  const folder = join(output, name); mkdirSync(folder, { recursive: true });
  for (const file of result.files) writeFileSync(join(folder, file.path), file.data);
  const pages = new Map(result.files.filter(f => f.path.endsWith('.png')).map(f => [f.path, decodePng(f.data)]));
  const atlas = new spine.TextureAtlas(result.files[1].data, path => {
    const page = pages.get(path); assert.ok(page, `Missing page ${path}`);
    return new Texture({ width: page.width, height: page.height });
  });
  const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(result.files[0].data);
  const reimported = await loadSpineSkeleton(createNodeFs(), join(folder, `${name}.json`), { atlasPremultiplied: true });
  assert.equal(reimported.missing.length, 0);
  let samples = 0, maxPositionDifference = 0, maxMatrixDifference = 0, maxMeshDifference = 0, renderedVertices = 0;
  for (const skin of data.skins) for (const animation of data.animations) {
    for (let frame = 0; frame <= 12; frame++) {
      const time = animation.duration * frame / 12;
      const skeleton = new spine.Skeleton(data); skeleton.setSkin(skin); skeleton.setToSetupPose();
      animation.apply(skeleton, 0, time, false, [], 1, spine.MixBlend.replace, spine.MixDirection.mixIn);
      skeleton.updateWorldTransform();
      const doc = reimported.doc, ours = poseAt(doc, doc.animations.find(a => a.name === animation.name), time, doc.skins.find(s => s.name === skin.name));
      const sourceSkin = fixture.doc.skins.find(s => s.name === skin.name);
      const sourcePose = poseAt(fixture.doc, fixture.doc.animations.find(a => a.name === animation.name), time, sourceSkin);
      for (let i = 0; i < skeleton.bones.length; i++) {
        const bone = skeleton.bones[i];
        assert.equal(ours.activeBones[i], bone.active);
        if (!bone.active) continue;
        for (const field of ['a', 'b', 'c', 'd', 'worldX', 'worldY']) {
          assert.ok(Number.isFinite(bone[field]), `${name}/${bone.data.name}/${field}`);
          const delta = Math.abs(ours.world[i][field] - bone[field]);
          if (field.startsWith('world')) maxPositionDifference = Math.max(maxPositionDifference, delta);
          else maxMatrixDifference = Math.max(maxMatrixDifference, delta);
          const sourceValue = sourcePose.world[i][field] * (field.startsWith('world') ? variant.scale : 1);
          assert.ok(Math.abs(sourceValue - bone[field]) < 0.01, `${name} changed source pose at ${bone.data.name}/${field}`);
        }
      }
      assert.deepEqual(Array.from(skeleton.drawOrder, s => s.data.name), ours.drawOrder.map(i => doc.slots[i].name));
      for (const slot of skeleton.slots) {
        const att = slot.getAttachment(); if (!att || !slot.bone.active) continue;
        let vertices;
        if (att instanceof spine.MeshAttachment) {
          vertices = new Float32Array(att.worldVerticesLength);
          att.computeWorldVertices(slot, 0, vertices.length, vertices, 0, 2);
          const sourceSlot = fixture.doc.slots.find(s => s.name === slot.data.name);
          const commands = buildDrawList(fixture.doc, sourcePose, sourceSkin, () => true, sourceSlot.id);
          const xy = commands.flatMap(cmd => Array.from(cmd.vertices).filter((_, i) => i % 8 < 2));
          assert.equal(xy.length, vertices.length);
          vertices.forEach((v, i) => { maxMeshDifference = Math.max(maxMeshDifference, Math.abs(v - xy[i] * variant.scale)); });
        } else if (att instanceof spine.RegionAttachment) {
          vertices = new Float32Array(8); att.computeWorldVertices(slot.bone, vertices, 0, 2);
        }
        if (vertices) { assert.ok(vertices.every(Number.isFinite)); renderedVertices += vertices.length / 2; }
      }
      samples++;
    }
  }
  assert.ok(maxPositionDifference < 0.01, `${name} position delta ${maxPositionDifference}`);
  assert.ok(maxMatrixDifference < 0.0001, `${name} matrix delta ${maxMatrixDifference}`);
  assert.ok(maxMeshDifference < 0.01, `${name} mesh delta ${maxMeshDifference}`);
  results.push({ name, samples, renderedVertices, maxPositionDifference, maxMatrixDifference, maxMeshDifference, files: result.files.map(f => f.path), warnings: result.warnings });
}
const report = { runtimeSha256: createHash('sha256').update(runtimeBytes).digest('hex'), results };
writeFileSync(join(output, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
