/** Optional reference check against a local public Spine 3.8 runtime build. No runtime code is bundled. */
import { readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const runtimePath = process.env.SPINE_38_RUNTIME
  || (existsSync('C:/Users/LENOVO/Documents/Codex/mcp-integrations/spine-mcp-server/vendor/spine-ts/spine-core.js')
    ? 'C:/Users/LENOVO/Documents/Codex/mcp-integrations/spine-mcp-server/vendor/spine-ts/spine-core.js'
    : join(tmpdir(), 'bonework-spine-runtimes-3.8', 'spine-ts', 'build', 'spine-core.js'));
if (!existsSync(runtimePath)) {
  console.error(`Spine 3.8 runtime build missing: ${runtimePath}`);
  process.exit(2);
}
const sandbox = {};
runInNewContext(readFileSync(runtimePath, 'utf8'), sandbox, { filename: runtimePath, timeout: 10000 });
const spine = sandbox.spine;
const { createBone, createDoc } = require('../src/core/model.ts');
const { poseAt } = require('../src/core/animation.ts');
const { transformPoint } = require('../src/core/pose.ts');
const { writeSpineJson } = require('../src/io/spine-json/write.ts');

function sample(label, setup) {
  const doc = createDoc();
  const root = doc.bones[0];
  const upper = createBone('upper', root.id, { length: 10 });
  const lower = createBone('lower', upper.id, { x: 10, length: 10 });
  const target = createBone('target', root.id, { x: 10, y: 10 });
  doc.bones.push(upper, lower, target);
  doc.extras.ik = [{ name: 'armIK', bones: ['upper', 'lower'], target: 'target', mix: 1, bendPositive: true }];
  setup(doc);
  const pose = poseAt(doc, null, 0);
  const ours = transformPoint(pose.world[2], 10, 0);
  const raw = JSON.parse(writeSpineJson(doc));
  raw.skeleton.spine = '3.8.99';
  const data = new spine.SkeletonJson({}).readSkeletonData(raw);
  const skeleton = new spine.Skeleton(data);
  skeleton.updateWorldTransform();
  const bone = skeleton.findBone('lower');
  const reference = [bone.a * 10 + bone.worldX, bone.c * 10 + bone.worldY];
  const delta = Math.hypot(ours[0] - reference[0], ours[1] - reference[1]);
  const jointDelta = Math.hypot(pose.world[2].worldX - bone.worldX, pose.world[2].worldY - bone.worldY);
  const angleA = Math.atan2(pose.world[2].c, pose.world[2].a);
  const angleB = Math.atan2(bone.c, bone.a);
  const angleDelta = Math.abs(Math.atan2(Math.sin(angleA - angleB), Math.cos(angleA - angleB)) * 180 / Math.PI);
  return { label, ours, reference, tipDelta: delta, jointDelta, angleDelta,
    oursJoint: [pose.world[2].worldX, pose.world[2].worldY], referenceJoint: [bone.worldX, bone.worldY] };
}

const cases = [
  sample('basic', () => {}),
  sample('opposite bend', doc => { doc.extras.ik[0].bendPositive = false; }),
  sample('half mix', doc => { doc.extras.ik[0].mix = 0.5; }),
  sample('uniform child offset', doc => { doc.bones[2].y = 3; doc.bones[3].x = 12; doc.bones[3].y = 8; }),
  sample('nonuniform child offset', doc => { doc.bones[1].scaleX = 1.8; doc.bones[1].scaleY = 0.7;
    doc.bones[2].y = 2; doc.bones[3].x = 14; doc.bones[3].y = 8; }),
  sample('nonuniform opposite bend', doc => { doc.bones[1].scaleX = 1.8; doc.bones[1].scaleY = 0.7;
    doc.bones[3].x = 14; doc.bones[3].y = 8; doc.extras.ik[0].bendPositive = false; }),
  sample('reflected scale', doc => { doc.bones[1].scaleX = -1; doc.bones[3].x = -12; doc.bones[3].y = 8; }),
  sample('stretch', doc => { doc.bones[3].x = 30; doc.bones[3].y = 0;
    doc.extras.ik[0].stretch = true; }),
  sample('softness', doc => { doc.bones[3].x = 19; doc.bones[3].y = 0;
    doc.extras.ik[0].softness = 5; }),
  sample('sheared parent', doc => { doc.bones[1].shearX = 18; doc.bones[1].shearY = -12; doc.bones[3].x = 12; doc.bones[3].y = 9; }),
  sample('sheared nonuniform parent + half mix', doc => {
    doc.bones[1].scaleX = 1.4; doc.bones[1].scaleY = 0.8; doc.bones[1].shearX = 14;
    doc.bones[3].x = 15; doc.bones[3].y = 8; doc.extras.ik[0].mix = 0.5;
  }),
  sample('sheared child + negative scale', doc => {
    doc.bones[2].shearX = 22; doc.bones[2].scaleX = -1.2; doc.bones[3].x = 11; doc.bones[3].y = 10;
  }),
  sample('scaled rotated grandparent', doc => {
    doc.bones[0].rotation = 30; doc.bones[0].scaleX = 1.5; doc.bones[0].scaleY = 1.5;
    doc.bones[3].x = 14; doc.bones[3].y = 7;
  }),
];
console.log(JSON.stringify(cases, null, 2));
if (cases.some(item => item.tipDelta > 0.005 || item.jointDelta > 0.005 || item.angleDelta > 0.05)) process.exitCode = 1;
