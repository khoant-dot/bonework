/** Optional comparison with a separately obtained public Spine 3.8 runtime build. */
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const runtimePath = process.env.SPINE_38_RUNTIME
  || (existsSync('C:/Users/LENOVO/Documents/Codex/mcp-integrations/spine-mcp-server/vendor/spine-ts/spine-core.js')
    ? 'C:/Users/LENOVO/Documents/Codex/mcp-integrations/spine-mcp-server/vendor/spine-ts/spine-core.js'
    : join(tmpdir(), 'bonework-spine-runtimes-3.8', 'spine-ts', 'build', 'spine-core.js'));
if (!existsSync(runtimePath)) { console.error(`Spine 3.8 runtime build missing: ${runtimePath}`); process.exit(2); }
const sandbox = {};
runInNewContext(readFileSync(runtimePath, 'utf8'), sandbox, { filename: runtimePath, timeout: 10000 });
const spine = sandbox.spine;
const { createAnimation, createBone, createDoc } = require('../src/core/model.ts');
const { addPathConstraint, addPathSlot, changePathConstraint } = require('../src/core/path-constraint.ts');
const { addPathInfluence, bindPathToBone, changePathTopology, movePathVertex } = require('../src/core/edit-path.ts');
const { setDeformKey } = require('../src/core/deform.ts');
const { poseAt } = require('../src/core/animation.ts');
const { writeSpineJson } = require('../src/io/spine-json/write.ts');

function compare(position, weighted, edited = false, mode = 'percent', multi = false, authored = false, split = false) {
  const base = createDoc();
  const follower = createBone('follower', base.bones[0].id, { length: 10, x: 100 });
  base.bones.push(follower);
  if (multi) base.bones.push(createBone('anchor', base.bones[0].id, { x: 10 }));
  const withPath = addPathSlot(base, base.bones[0].id);
  const path = withPath.skins[0].entries[0].attachment.raw;
  const points = [0, -10, -10, 0, 0, 10, 10, 10, 10, 0, 10, -10];
  Object.assign(path, { closed: true, constantSpeed: true, vertexCount: 6, lengths: [30, 60],
    vertices: weighted && !authored ? Array.from({ length: 6 }, (_, i) => multi
      ? [2, 0, points[i * 2], points[i * 2 + 1], 0.4, 2, points[i * 2] - 10, points[i * 2 + 1], 0.6]
      : [1, 0, points[i * 2], points[i * 2 + 1], 1]).flat() : points });
  let setup = withPath;
  if (authored) {
    setup = bindPathToBone(setup, setup.skins[0].id, setup.slots[0].id, 'path', setup.bones[0].id);
    setup = addPathInfluence(setup, setup.skins[0].id, setup.slots[0].id, 'path', 2, setup.bones[2].id, 0.6);
  }
  if (edited) setup = movePathVertex(setup, setup.skins[0].id, setup.slots[0].id, 'path', 2, 0, 15);
  if (split) setup = changePathTopology(setup, setup.skins[0].id, setup.slots[0].id, 'path', 4, 'insert');
  const doc = changePathConstraint(addPathConstraint(setup, [follower.id], setup.slots[0].id),
    'pathConstraint', { positionMode: mode, position });
  const world = poseAt(doc, null, 0).world[1];
  const raw = JSON.parse(writeSpineJson(doc)); raw.skeleton.spine = '3.8.99';
  const loader = { newPathAttachment: (_skin, name) => new spine.PathAttachment(name) };
  const skeleton = new spine.Skeleton(new spine.SkeletonJson(loader).readSkeletonData(raw));
  skeleton.updateWorldTransform();
  const ref = skeleton.findBone('follower');
  const distance = Math.hypot(world.worldX - ref.worldX, world.worldY - ref.worldY);
  const angle = Math.atan2(world.c, world.a) - Math.atan2(ref.c, ref.a);
  return { position, weighted, edited, mode, multi, authored, split, distance, angleDegrees: Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)) * 180 / Math.PI),
    actual: [world.worldX, world.worldY], reference: [ref.worldX, ref.worldY] };
}

const cases = [false, true].flatMap(weighted => [-0.25, 0, 0.125, 0.25, 0.5, 0.75, 1, 1.25]
  .map(position => compare(position, weighted)));
cases.push(...[0, 0.2, 0.5, 1.2].map(position => compare(position, false, true)));
cases.push(...[0, 10, 25].map(position => compare(position, false, true, 'fixed')));
cases.push(...[0, 0.2, 0.5, 1.2].map(position => compare(position, true, true, 'percent', true)));
cases.push(...[0, 0.2, 0.5, 1.2].map(position => compare(position, true, true, 'percent', true, true)));
function compareDeformed(closed, position, time) {
  const base = createDoc();
  const follower = createBone('follower', base.bones[0].id, { length: 10, x: 100 });
  base.bones.push(follower);
  let doc = addPathSlot(base, base.bones[0].id, closed);
  const anim = createAnimation('bend');
  doc = { ...doc, animations: [anim] };
  const offsets0 = Array(12).fill(0);
  const offsets1 = [0, 0, 0, 8, 4, 12, -4, 14, 0, 10, 6, 4];
  doc = setDeformKey(doc, anim.id, doc.skins[0].id, doc.slots[0].id, 'path', 0, offsets0);
  doc = setDeformKey(doc, anim.id, doc.skins[0].id, doc.slots[0].id, 'path', 1, offsets1);
  doc = changePathConstraint(addPathConstraint(doc, [follower.id], doc.slots[0].id),
    'pathConstraint', { positionMode: 'percent', position });
  const world = poseAt(doc, doc.animations[0], time, doc.skins[0]).world[1];
  const raw = JSON.parse(writeSpineJson(doc)); raw.skeleton.spine = '3.8.99';
  const loader = { newPathAttachment: (_skin, name) => new spine.PathAttachment(name) };
  const data = new spine.SkeletonJson(loader).readSkeletonData(raw);
  const skeleton = new spine.Skeleton(data);
  const state = new spine.AnimationState(new spine.AnimationStateData(data));
  state.setAnimation(0, 'bend', false);
  if (time > 0) state.update(time);
  skeleton.setToSetupPose();
  state.apply(skeleton);
  skeleton.updateWorldTransform();
  const ref = skeleton.findBone('follower');
  const distance = Math.hypot(world.worldX - ref.worldX, world.worldY - ref.worldY);
  const angle = Math.atan2(world.c, world.a) - Math.atan2(ref.c, ref.a);
  return { deformed: true, closed, position, time, distance,
    angleDegrees: Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)) * 180 / Math.PI),
    actual: [world.worldX, world.worldY], reference: [ref.worldX, ref.worldY] };
}

cases.push(...[-0.25, 0.2, 0.5, 1.2].map(position => compare(position, false, false, 'percent', false, false, true)));
cases.push(...[false, true].flatMap(closed => [0.25, 0.5, 0.75].map(pos => compareDeformed(closed, pos, 0.5))));
console.log(JSON.stringify(cases, null, 2));
if (cases.some(item => item.distance > (item.split ? 0.16 : 0.12) || item.angleDegrees > 2)) process.exitCode = 1;
