// Optional behavior comparison; the separately obtained public runtime is never packaged.
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createHash } from 'node:crypto';
import { poseAt } from '../src/core/animation.ts';
import { readSpineJson } from '../src/io/spine-json/read.ts';

const runtime = process.env.SPINE_38_RUNTIME || join(tmpdir(), 'bonework-spine-runtimes-3.8', 'spine-ts', 'build', 'spine-core.js');
const bytes = readFileSync(runtime), sandbox = {};
runInNewContext(bytes.toString('utf8'), sandbox, { filename: runtime, timeout: 10000 });
const spine = sandbox.spine;
const results = [];
for (const constraint of ['none', 'ik', 'transform', 'path']) {
  const raw = {
    skeleton: { spine: '3.8.99' },
    bones: [{ name: 'root' }, { name: 'branch', parent: 'root', x: 10, skin: true },
      { name: 'tip', parent: 'branch', x: 20, skin: true },
      { name: 'target', parent: 'root', x: 60, y: 20, skin: true },
      { name: 'follower', parent: 'root', length: 10 }, { name: 'unused', parent: 'root', skin: true }],
    slots: constraint === 'path' ? [{ name: 'track', bone: 'target', attachment: 'track' }] : [],
    skins: [
      { name: 'default', attachments: constraint === 'path' ? { track: { track: { type: 'path', closed: false,
        constantSpeed: true, vertexCount: 6, vertices: [-20, 0, 0, 0, 20, 0, 40, 0, 60, 0, 80, 0], lengths: [60] } } } : {} },
      { name: 'visible', bones: ['tip', 'target'], ...(constraint === 'none' ? {} : { [constraint]: ['follow'] }), attachments: {} },
      { name: 'hidden', ...(constraint === 'none' ? {} : { [constraint]: ['follow'] }), attachments: {} },
    ],
    animations: { move: { bones: { tip: { rotate: [{ angle: 0 }, { time: 1, angle: 30 }] },
      target: { translate: [{ x: 0, y: 0 }, { time: 1, x: 10, y: 5 }] } } } },
  };
  if (constraint !== 'none') raw[constraint] = [{ name: 'follow', bones: ['follower'], skin: true,
    target: constraint === 'path' ? 'track' : 'target',
    ...(constraint === 'transform' ? { rotateMix: 0, translateMix: 1, scaleMix: 0, shearMix: 0 } : {}),
    ...(constraint === 'path' ? { positionMode: 'fixed', spacingMode: 'fixed', rotateMode: 'tangent', position: 10 } : {}),
  }];
  const doc = readSpineJson(JSON.stringify(raw)).doc;
  const reference = new spine.Skeleton(new spine.SkeletonJson({ newPathAttachment: (_skin, name) => new spine.PathAttachment(name) }).readSkeletonData(raw));
  for (const skinName of ['default', 'visible', 'hidden', 'visible']) for (const time of [0, 0.5, 1]) {
    reference.setSkinByName(skinName); reference.setToSetupPose();
    reference.data.findAnimation('move').apply(reference, 0, time, false, [], 1, spine.MixBlend.replace, spine.MixDirection.mixIn);
    reference.updateWorldTransform();
    const actual = poseAt(doc, doc.animations[0], time, doc.skins.find(skin => skin.name === skinName));
    let maximumDifference = 0;
    for (let i = 0; i < doc.bones.length; i++) {
      if (actual.activeBones[i] !== reference.bones[i].active) throw new Error(`Active mismatch: ${constraint}/${skinName}/${doc.bones[i].name}`);
      if (!actual.activeBones[i]) continue; // Dormant setup matrices remain available to Bonework's numeric editors.
      for (const field of ['a', 'b', 'c', 'd', 'worldX', 'worldY']) maximumDifference = Math.max(maximumDifference,
        Math.abs(actual.world[i][field] - reference.bones[i][field]));
    }
    results.push({ constraint, skin: skinName, time, maximumDifference });
  }
}
const maximumDifference = Math.max(...results.map(result => result.maximumDifference));
console.log(JSON.stringify({ runtimeSha256: createHash('sha256').update(bytes).digest('hex'),
  cases: results.length, maximumDifference, results }, null, 2));
if (!Number.isFinite(maximumDifference) || maximumDifference > 0.001) process.exitCode = 1;
