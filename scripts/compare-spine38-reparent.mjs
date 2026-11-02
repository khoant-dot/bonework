/** Independent public-runtime comparison of setup placement after hierarchy edits. */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createBone, createDoc } from '../src/core/model.ts';
import { reparentBone } from '../src/core/edit-bones.ts';
import { writeSpineJson } from '../src/io/spine-json/write.ts';
const path = process.env.SPINE_38_RUNTIME || join(tmpdir(), 'bonework-spine-runtimes-3.8', 'spine-ts', 'build', 'spine-core.js');
if (!existsSync(path)) throw new Error(`Public runtime build missing: ${path}`);
const sandbox = {}; runInNewContext(readFileSync(path, 'utf8'), sandbox, { filename: path, timeout: 10000 });
const runtime = doc => {
  const raw = JSON.parse(writeSpineJson(doc)); raw.skeleton.spine = '3.8.99';
  const result = new sandbox.spine.Skeleton(new sandbox.spine.SkeletonJson({}).readSkeletonData(raw));
  result.updateWorldTransform(); return result;
};
const modes = ['normal', 'onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection'];
let maxError = 0, cases = 0, matrixValues = 0;
for (const mode of modes) for (let sample = 0; sample < 20; sample++) {
  const doc = createDoc(), root = doc.bones[0];
  Object.assign(root, { rotation: -23, x: 9, scaleY: 1.4 });
  const old = createBone('old', root.id, { rotation: 35 + sample * 9, scaleX: -1.4, scaleY: .8, shearY: 17 });
  const arm = createBone('arm', old.id, { transformMode: mode, x: 23, y: -31, rotation: 61,
    scaleX: (sample % 2 ? -1 : 1) * .6, scaleY: -1.8, shearX: 8, shearY: -21 });
  const tip = createBone('tip', arm.id, { x: 42, rotation: 19, transformMode: modes[sample % 5] });
  const parent = createBone('new', root.id, { x: -68, y: 29, rotation: -81 + sample * 11,
    scaleX: (sample % 2 ? -1 : 1) * 2.1, scaleY: .7, shearX: -12, shearY: 22 });
  doc.bones.push(old, arm, tip, parent);
  const before = runtime(doc), after = runtime(reparentBone(doc, arm.id, parent.id));
  for (const bone of doc.bones) for (const field of ['a', 'b', 'c', 'd', 'worldX', 'worldY']) {
    const error = Math.abs(before.findBone(bone.name)[field] - after.findBone(bone.name)[field]);
    if (!Number.isFinite(error) || error > .0001) throw new Error(`${mode} ${sample} ${bone.name}.${field}: ${error}`);
    maxError = Math.max(maxError, error); matrixValues++;
  }
  cases++;
}
const report = { cases, matrixValues, maxError, tolerance: .0001, runtime: path, note: 'Setup transforms only; JSON rounds to six decimals.' };
writeFileSync('work/compare-reparent-0287.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
