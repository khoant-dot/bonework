/** Optional sample comparison with a separately obtained public Spine 3.8 runtime build. */
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const runtimePath = process.env.SPINE_38_RUNTIME || join(tmpdir(), 'bonework-spine-runtimes-3.8', 'spine-ts', 'build', 'spine-core.js');
if (!existsSync(runtimePath)) { console.error(`Spine 3.8 runtime build missing: ${runtimePath}`); process.exit(2); }
const sandbox = {};
runInNewContext(readFileSync(runtimePath, 'utf8'), sandbox, { filename: runtimePath, timeout: 10000 });
const spine = sandbox.spine;
const { createBone, createDoc } = require('../src/core/model.ts');
const { poseAt } = require('../src/core/animation.ts');
const { addPolygonSlot, bindPolygonToBone, addPolygonInfluence, changePolygonInfluence,
  removePolygonInfluence, movePolygonVertex, polygonWorldVertices } = require('../src/core/polygon-attachment.ts');
const { writeSpineJson } = require('../src/io/spine-json/write.ts');

function compare(type, stage) {
  const base = createDoc();
  base.bones[0] = { ...base.bones[0], x: 13, y: -7, rotation: 20, scaleX: 1.15, scaleY: 0.85 };
  const arm = createBone('arm', base.bones[0].id, { x: 25, y: 6, rotation: -34, scaleX: 0.9, scaleY: 1.2 });
  base.bones.push(arm);
  let doc = addPolygonSlot(base, base.bones[0].id, type);
  const args = [doc.skins[0].id, doc.slots[0].id, type];
  if (stage !== 'unweighted') doc = bindPolygonToBone(doc, ...args, arm.id);
  if (['added', 'changed', 'moved', 'removed'].includes(stage)) doc = addPolygonInfluence(doc, ...args, 1, doc.bones[0].id, 0.3);
  if (['changed', 'moved', 'removed'].includes(stage)) doc = changePolygonInfluence(doc, ...args, 1, doc.bones[0].id, { weight: 0.65 });
  if (stage === 'moved') {
    const before = polygonWorldVertices(doc, poseAt(doc, null, 0), doc.skins[0], 0);
    doc = movePolygonVertex(doc, ...args, 1, before[2] + 9, before[3] - 6);
  }
  if (stage === 'removed') doc = removePolygonInfluence(doc, ...args, 1, arm.id);
  const actual = polygonWorldVertices(doc, poseAt(doc, null, 0), doc.skins[0], 0);
  const raw = JSON.parse(writeSpineJson(doc)); raw.skeleton.spine = '3.8.99';
  const loader = {
    newBoundingBoxAttachment: (_skin, name) => new spine.BoundingBoxAttachment(name),
    newClippingAttachment: (_skin, name) => new spine.ClippingAttachment(name),
  };
  const skeleton = new spine.Skeleton(new spine.SkeletonJson(loader).readSkeletonData(raw));
  skeleton.updateWorldTransform();
  const slot = skeleton.findSlot(type), attachment = slot.getAttachment();
  const expected = new Float32Array(attachment.worldVerticesLength);
  attachment.computeWorldVertices(slot, 0, expected.length, expected, 0, 2);
  if (actual.length !== expected.length) throw new Error(`Vertex count mismatch: ${type}/${stage}`);
  let maxDifference = 0;
  for (let i = 0; i < expected.length; i++) maxDifference = Math.max(maxDifference, Math.abs(actual[i] - expected[i]));
  return { type, stage, maxDifference };
}

const stages = ['unweighted', 'bound', 'added', 'changed', 'moved', 'removed'];
const cases = ['clipping', 'boundingbox'].flatMap(type => stages.map(stage => compare(type, stage)));
console.log(JSON.stringify({ cases: cases.length, maximumDifference: Math.max(...cases.map(item => item.maxDifference)), results: cases }, null, 2));
if (cases.some(item => item.maxDifference > 1e-3)) process.exitCode = 1;
