/** Compare controlled setup poses with a locally supplied public Spine 3.8 runtime. */
import { readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const path = process.env.SPINE_38_RUNTIME || join(tmpdir(), 'bonework-spine-runtimes-3.8', 'spine-ts', 'build', 'spine-core.js');
if (!existsSync(path)) { console.error(`Spine 3.8 runtime build missing: ${path}`); process.exit(2); }
const sandbox = {}; runInNewContext(readFileSync(path, 'utf8'), sandbox, { filename: path, timeout: 10000 });
const { createBone, createDoc } = require('../src/core/model.ts');
const { poseAt } = require('../src/core/animation.ts');
const { writeSpineJson } = require('../src/io/spine-json/write.ts');
const modes = ['normal', 'onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection'];
const parents = [
  { rotation: 40 }, { rotation: 23, scaleX: 2.1, scaleY: 0.6, shearX: 12, shearY: -17 },
  { rotation: -70, scaleX: -1.4, scaleY: 2.3, shearY: 20 },
  { rotation: 12, scaleX: 0, scaleY: 1.8 }, { rotation: -34, scaleX: -2, scaleY: -1.2 },
  { rotation: 12, scaleX: 0.000001, scaleY: 0.000001 },
];
let maxError = 0, samples = 0;
for (const mode of modes) for (const parent of parents) for (const rotation of [-90, -17, 0, 58, 171]) {
  const doc = createDoc(); Object.assign(doc.bones[0], parent);
  const child = createBone('child', doc.bones[0].id, { x: 4, y: -3, rotation, scaleX: 1.2, scaleY: -0.8,
    shearX: 9, shearY: -13, transformMode: mode });
  const grandchild = createBone('grandchild', child.id, { x: 5, rotation: 35, transformMode: mode });
  doc.bones.push(child, grandchild);
  const raw = JSON.parse(writeSpineJson(doc)); raw.skeleton.spine = '3.8.99';
  const skeleton = new sandbox.spine.Skeleton(new sandbox.spine.SkeletonJson({}).readSkeletonData(raw));
  skeleton.updateWorldTransform(); const ours = poseAt(doc, null, 0);
  for (let i = 1; i < doc.bones.length; i++) {
    const a = ours.world[i], b = skeleton.findBone(doc.bones[i].name);
    for (const field of ['a', 'b', 'c', 'd', 'worldX', 'worldY']) {
      const error = Math.abs(a[field] - b[field]);
      if (!Number.isFinite(error) || error > 1e-6) {
        console.error({ mode, parent, rotation, bone: doc.bones[i].name, field, ours: a[field], reference: b[field], error });
        process.exitCode = 1;
      }
      maxError = Math.max(maxError, error); samples++;
    }
  }
}
console.log(JSON.stringify({ cases: modes.length * parents.length * 5, matrixValues: samples, maxError }, null, 2));
