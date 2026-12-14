/** Optional reference check comparing Bonework animation mixing against Spine 3.8 AnimationState. */
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const runtimePath = process.env.SPINE_38_RUNTIME
  || 'C:/Users/LENOVO/Documents/Codex/mcp-integrations/spine-mcp-server/vendor/spine-ts/spine-core.js';
if (!existsSync(runtimePath)) {
  console.error(`Spine 3.8 runtime build missing: ${runtimePath}`);
  process.exit(2);
}
const sandbox = {};
runInNewContext(readFileSync(runtimePath, 'utf8'), sandbox, { filename: runtimePath, timeout: 10000 });
const spine = sandbox.spine;

const { parseColor } = require('../src/core/color.ts');
const { layeredPoseAt, mixedPoseAt, mixPreviewSample, playbackTimeInDuration } = require('../src/core/mix.ts');
const { animationDuration } = require('../src/core/animation.ts');
const { createAnimation, createBone, createDoc, createRegion, createSlot, LINEAR } = require('../src/core/model.ts');
const { readSpineJson } = require('../src/io/spine-json/read.ts');
const { writeSpineJson } = require('../src/io/spine-json/write.ts');

function stubAttachmentLoader() {
  const region = {
    x: 0, y: 0, width: 32, height: 32, u: 0, v: 0, u2: 1, v2: 1,
    offsetX: 0, offsetY: 0, originalWidth: 32, originalHeight: 32,
    rotate: false, degrees: 0, renderObject: null,
  };
  return {
    newRegionAttachment: (_skin, name) => { const a = new spine.RegionAttachment(name); a.region = region; return a; },
    newMeshAttachment: (_skin, name) => { const a = new spine.MeshAttachment(name); a.region = region; return a; },
    newBoundingBoxAttachment: (_skin, name) => new spine.BoundingBoxAttachment(name),
    newPathAttachment: (_skin, name) => new spine.PathAttachment(name),
    newPointAttachment: (_skin, name) => new spine.PointAttachment(name),
    newClippingAttachment: (_skin, name) => new spine.ClippingAttachment(name),
  };
}

function compareCrossfade(label, doc, fromName, toName, fromStartTime, mixDuration, sampleTimes) {
  const from = doc.animations.find(a => a.name === fromName);
  const to = doc.animations.find(a => a.name === toName);
  if (!from || !to) throw new Error(`Missing animations ${fromName} / ${toName}`);
  const raw = JSON.parse(writeSpineJson(doc));
  raw.skeleton.spine = '3.8.99';
  const data = new spine.SkeletonJson(stubAttachmentLoader(raw)).readSkeletonData(raw);

  let maxBoneDiff = 0;
  let maxColorDiff = 0;
  for (const previewTime of sampleTimes) {
    const sample = mixPreviewSample('crossfade', from, fromStartTime, to, previewTime, mixDuration, 1);
    const ours = mixedPoseAt(doc, { mode: 'crossfade', from, to, ...sample }, doc.skins[0]);

    const skeleton = new spine.Skeleton(data);
    const stateData = new spine.AnimationStateData(data);
    stateData.setMix(fromName, toName, mixDuration);
    const state = new spine.AnimationState(stateData);
    const first = state.setAnimation(0, fromName, true);
    first.trackTime = fromStartTime;
    state.apply(skeleton); // commit first entry so Spine 3.8 keeps it as mixingFrom
    const second = state.setAnimation(0, toName, true);
    second.mixDuration = mixDuration;
    if (previewTime > 0) state.update(previewTime);
    skeleton.setToSetupPose();
    state.apply(skeleton);
    skeleton.updateWorldTransform();

    for (let i = 0; i < doc.bones.length; i++) {
      const b = skeleton.bones[i];
      const w = ours.world[i];
      const diff = Math.max(
        Math.abs(w.worldX - b.worldX),
        Math.abs(w.worldY - b.worldY),
        Math.abs(w.a - b.a),
        Math.abs(w.b - b.b),
        Math.abs(w.c - b.c),
        Math.abs(w.d - b.d),
      );
      if (diff > maxBoneDiff) maxBoneDiff = diff;
    }
    for (let i = 0; i < doc.slots.length; i++) {
      const s = skeleton.slots[i];
      const c = ours.slots[i].color;
      const diff = Math.max(
        Math.abs(c.r - s.color.r),
        Math.abs(c.g - s.color.g),
        Math.abs(c.b - s.color.b),
        Math.abs(c.a - s.color.a),
      );
      if (diff > maxColorDiff) maxColorDiff = diff;
    }
  }
  return { label, samples: sampleTimes.length, maxBoneDiff, maxColorDiff };
}

function compareLayer(label, doc, baseName, overlayName, alphas, previewTime, blendMode = 'layer') {
  const from = doc.animations.find(a => a.name === baseName);
  const to = doc.animations.find(a => a.name === overlayName);
  const raw = JSON.parse(writeSpineJson(doc));
  raw.skeleton.spine = '3.8.99';
  const data = new spine.SkeletonJson(stubAttachmentLoader(raw)).readSkeletonData(raw);

  let maxBoneDiff = 0;
  let maxColorDiff = 0;
  for (const alpha of alphas) {
    const sample = mixPreviewSample(blendMode, from, 0, to, previewTime, 0, alpha);
    const ours = mixedPoseAt(doc, { mode: blendMode, from, to, ...sample }, doc.skins[0]);

    const skeleton = new spine.Skeleton(data);
    const state = new spine.AnimationState(new spine.AnimationStateData(data));
    state.setAnimation(0, baseName, true);
    const track1 = state.setAnimation(1, overlayName, true);
    track1.alpha = alpha;
    track1.mixBlend = blendMode === 'additive' ? spine.MixBlend.add : spine.MixBlend.replace;
    if (previewTime > 0) state.update(previewTime);
    skeleton.setToSetupPose();
    state.apply(skeleton);
    skeleton.updateWorldTransform();

    for (let i = 0; i < doc.bones.length; i++) {
      const b = skeleton.bones[i];
      const w = ours.world[i];
      const diff = Math.max(
        Math.abs(w.worldX - b.worldX),
        Math.abs(w.worldY - b.worldY),
        Math.abs(w.a - b.a),
        Math.abs(w.b - b.b),
        Math.abs(w.c - b.c),
        Math.abs(w.d - b.d),
      );
      if (diff > maxBoneDiff) maxBoneDiff = diff;
    }
    for (let i = 0; i < doc.slots.length; i++) {
      const s = skeleton.slots[i];
      const c = ours.slots[i].color;
      const diff = Math.max(
        Math.abs(c.r - s.color.r),
        Math.abs(c.g - s.color.g),
        Math.abs(c.b - s.color.b),
        Math.abs(c.a - s.color.a),
      );
      if (diff > maxColorDiff) maxColorDiff = diff;
    }
  }
  return { label, samples: alphas.length, maxBoneDiff, maxColorDiff };
}

function compareMultiTrack(label, doc, baseName, trackSpecs, sampleTimes) {
  const base = doc.animations.find(a => a.name === baseName);
  const raw = JSON.parse(writeSpineJson(doc));
  raw.skeleton.spine = '3.8.99';
  const data = new spine.SkeletonJson(stubAttachmentLoader(raw)).readSkeletonData(raw);

  let maxBoneDiff = 0;
  let maxColorDiff = 0;
  for (const previewTime of sampleTimes) {
    const layers = trackSpecs.map(spec => {
      const animation = doc.animations.find(a => a.name === spec.name);
      return {
        animation,
        time: playbackTimeInDuration(previewTime, animationDuration(animation)),
        alpha: spec.alpha,
        blend: spec.blend,
      };
    });
    const ours = layeredPoseAt(
      doc,
      { animation: base, time: playbackTimeInDuration(previewTime, animationDuration(base)) },
      layers,
      doc.skins[0],
    );

    const skeleton = new spine.Skeleton(data);
    const state = new spine.AnimationState(new spine.AnimationStateData(data));
    state.setAnimation(0, baseName, true);
    trackSpecs.forEach((spec, idx) => {
      const entry = state.setAnimation(idx + 1, spec.name, true);
      entry.alpha = spec.alpha;
      entry.mixBlend = spec.blend === 'add' ? spine.MixBlend.add : spine.MixBlend.replace;
    });
    if (previewTime > 0) state.update(previewTime);
    skeleton.setToSetupPose();
    state.apply(skeleton);
    skeleton.updateWorldTransform();

    for (let i = 0; i < doc.bones.length; i++) {
      const b = skeleton.bones[i];
      const w = ours.world[i];
      const diff = Math.max(
        Math.abs(w.worldX - b.worldX),
        Math.abs(w.worldY - b.worldY),
        Math.abs(w.a - b.a),
        Math.abs(w.b - b.b),
        Math.abs(w.c - b.c),
        Math.abs(w.d - b.d),
      );
      if (diff > maxBoneDiff) maxBoneDiff = diff;
    }
    for (let i = 0; i < doc.slots.length; i++) {
      const s = skeleton.slots[i];
      const c = ours.slots[i].color;
      const diff = Math.max(
        Math.abs(c.r - s.color.r),
        Math.abs(c.g - s.color.g),
        Math.abs(c.b - s.color.b),
        Math.abs(c.a - s.color.a),
      );
      if (diff > maxColorDiff) maxColorDiff = diff;
    }
  }
  return { label, samples: sampleTimes.length, maxBoneDiff, maxColorDiff };
}

// 1. Controlled synthetic rig (uniform-scale IK chain + separate scaled/sheared bone)
const doc = createDoc();
const root = doc.bones[0];
const body = createBone('body', root.id, { x: 12, y: 6, rotation: 15, length: 40 });
const arm = createBone('arm', body.id, { x: 40, y: 0, rotation: -10, length: 30 });
const tail = createBone('tail', root.id, { x: -15, y: 8, rotation: 5, length: 25 });
const target = createBone('target', root.id, { x: 65, y: 15 });
doc.bones.push(body, arm, tail, target);
const slot = createSlot('sprite', body.id, { attachmentName: 'paper' });
doc.slots.push(slot);
doc.skins[0].entries.push({ slotId: slot.id, key: 'paper', attachment: createRegion('paper') });
doc.extras.ik = [{ name: 'armIk', order: 0, bones: ['body', 'arm'], target: 'target', mix: 0.2, bendPositive: true }];

const a = createAnimation('A');
a.bones[body.id] = {
  rotate: [{ time: 0, angle: 25, curve: LINEAR }, { time: 1, angle: 65, curve: LINEAR }],
  translate: [{ time: 0, x: 5, y: 2, curve: LINEAR }, { time: 1, x: 15, y: -4, curve: LINEAR }],
  scale: [{ time: 0, x: 1.2, y: 0.9, curve: LINEAR }, { time: 1, x: 1.5, y: 1.1, curve: LINEAR }],
  shear: [{ time: 0, x: 4, y: 0, curve: LINEAR }, { time: 1, x: 8, y: 2, curve: LINEAR }],
};
a.bones[tail.id] = {
  scale: [{ time: 0, x: 1.2, y: 0.9, curve: LINEAR }, { time: 1, x: 1.5, y: 1.1, curve: LINEAR }],
  shear: [{ time: 0, x: 4, y: 0, curve: LINEAR }, { time: 1, x: 8, y: 2, curve: LINEAR }],
};
a.slots[slot.id] = { color: [{ time: 0, color: parseColor('ff2000'), curve: LINEAR }, { time: 1, color: parseColor('ffff00'), curve: LINEAR }] };
a.preserved.ik = { armIk: [{ time: 0, mix: 0.1 }, { time: 1, mix: 0.4 }] };

const b = createAnimation('B');
b.bones[body.id] = {
  rotate: [{ time: 0, angle: -30, curve: LINEAR }, { time: 1, angle: 10, curve: LINEAR }],
  translate: [{ time: 0, x: -8, y: 12, curve: LINEAR }, { time: 1, x: 4, y: 18, curve: LINEAR }],
};
b.bones[tail.id] = {
  scale: [{ time: 0, x: 0.8, y: 1.3, curve: LINEAR }, { time: 1, x: 1.0, y: 1.0, curve: LINEAR }],
};
b.bones[arm.id] = { rotate: [{ time: 0, angle: 40, curve: LINEAR }, { time: 1, angle: -20, curve: LINEAR }] };
b.slots[slot.id] = { color: [{ time: 0, color: parseColor('0044ff'), curve: LINEAR }, { time: 1, color: parseColor('00ffcc'), curve: LINEAR }] };
b.preserved.ik = { armIk: [{ time: 0, mix: 0.9 }, { time: 1, mix: 0.6 }] };

const overlay = createAnimation('Overlay');
overlay.bones[arm.id] = { rotate: [{ time: 0, angle: 50, curve: LINEAR }, { time: 1, angle: 20, curve: LINEAR }] };
doc.animations.push(a, b, overlay);

const times = Array.from({ length: 11 }, (_, i) => (i * 2) / 30);
const results = [
  compareCrossfade('synthetic crossfade (start=0.25s, dur=20f)', doc, 'A', 'B', 0.25, 20 / 30, times),
  compareCrossfade('synthetic crossfade instant (dur=0)', doc, 'A', 'B', 0.25, 0, [0, 0.2, 0.5]),
  compareLayer('synthetic layer (Overlay over A)', doc, 'A', 'Overlay', [0, 0.25, 0.5, 0.75, 1], 0.3, 'layer'),
  compareLayer('synthetic additive (B over A)', doc, 'A', 'B', [0, 0.25, 0.5, 0.75, 1], 0.3, 'additive'),
  compareMultiTrack(
    'synthetic 3-track stack (A + B replace 0.6 + Overlay add 0.75)',
    doc,
    'A',
    [{ name: 'B', alpha: 0.6, blend: 'replace' }, { name: 'Overlay', alpha: 0.75, blend: 'add' }],
    [0, 0.2, 0.45, 0.8],
  ),
];

// 2. Studio duck fixture (idle -> blobbing) if available
const duckPath = process.env.BONEWORK_MIX_STUDIO_JSON
  || 'C:/Users/LENOVO/Documents/Skills/bonework/work/spine3875-user-export/nuoc.json';
if (existsSync(duckPath)) {
  const duck = readSpineJson(readFileSync(duckPath, 'utf8')).doc;
  results.push(
    compareCrossfade('studio duck idle -> blobbing (start=0, dur=20f)', duck, 'idle', 'blobbing', 0, 20 / 30, times),
    compareCrossfade('studio duck idle -> blobbing (start=0.4s, dur=20f)', duck, 'idle', 'blobbing', 0.4, 20 / 30, times),
    compareLayer('studio duck blobbing over idle (replace)', duck, 'idle', 'blobbing', [0, 0.25, 0.5, 0.75, 1], 0.25, 'layer'),
    compareLayer('studio duck blobbing over idle (additive)', duck, 'idle', 'blobbing', [0, 0.25, 0.5, 0.75, 1], 0.25, 'additive'),
    compareMultiTrack(
      'studio duck 3-track stack (idle + blobbing replace 0.5 + blobbing add 0.4)',
      duck,
      'idle',
      [{ name: 'blobbing', alpha: 0.5, blend: 'replace' }, { name: 'blobbing', alpha: 0.4, blend: 'add' }],
      [0, 0.15, 0.35],
    ),
  );
}

console.log(JSON.stringify(results, null, 2));
if (results.some(r => r.maxBoneDiff > 1e-4 || r.maxColorDiff > 1e-4)) process.exitCode = 1;
