import { animationDuration, poseAt } from '../../src/core/animation';
import type { Animation, Attachment, SkeletonDoc } from '../../src/core/model';
import type { Pose } from '../../src/core/pose';
import { attachmentWorldVertices } from '../../src/core/vertices';

/**
 * How far apart two documents pose. `maxPos`: the largest difference of a bone's worldX/worldY or of an
 * attachment vertex (every skin, preserved attachments skipped). `maxMatrix`: of a bone's a, b, c, d.
 * `drawOrderMismatches`: the frames whose draw order differs. `worst` names where the largest difference was.
 */
export interface PoseDiff { maxPos: number; maxMatrix: number; drawOrderMismatches: number; worst: string }

interface Frame { label: string; anim: [Animation, Animation] | null; time: number }

/** The times sampled for an animation: f / fps for f = 0..ceil(duration * fps), then the duration itself. */
function sampleTimes(duration: number, fps: number): number[] {
  const times: number[] = [];
  const frames = Math.ceil(duration * fps);
  for (let f = 0; f <= frames; f++) times.push(f / fps);
  if (!times.includes(duration)) times.push(duration);
  return times;
}

/** `slotIndex / key` -> attachment for every non-preserved attachment of a skin, so both docs are matched the same way. */
function attachmentsOf(doc: SkeletonDoc, skinIndex: number): Map<string, { slot: number; att: Attachment }> {
  const slotIndex = new Map(doc.slots.map((s, i) => [s.id, i]));
  const map = new Map<string, { slot: number; att: Attachment }>();
  for (const e of doc.skins[skinIndex]?.entries ?? []) {
    const slot = slotIndex.get(e.slotId);
    if (slot === undefined || e.attachment.type === 'preserved') continue;
    const k = `${slot}/${e.key}`;
    if (!map.has(k)) map.set(k, { slot, att: e.attachment });
  }
  return map;
}

/**
 * Samples the setup pose and every animation of `a` (matched by name in `b`) at `fps` (default `a.fps`) and
 * compares the two poses frame by frame. Bones and slots are matched by index.
 */
export function comparePoses(a: SkeletonDoc, b: SkeletonDoc, fps: number = a.fps): PoseDiff {
  if (a.bones.length !== b.bones.length) throw new Error(`Bone count differs: ${a.bones.length} vs ${b.bones.length}`);
  if (a.slots.length !== b.slots.length) throw new Error(`Slot count differs: ${a.slots.length} vs ${b.slots.length}`);
  if (a.skins.length !== b.skins.length) throw new Error(`Skin count differs: ${a.skins.length} vs ${b.skins.length}`);

  const frames: Frame[] = [{ label: 'setup', anim: null, time: 0 }];
  for (const animA of a.animations) {
    const animB = b.animations.find(x => x.name === animA.name);
    if (animB === undefined) throw new Error(`Animation '${animA.name}' is missing from the second document`);
    const duration = Math.max(animationDuration(animA), animationDuration(animB));
    for (const time of sampleTimes(duration, fps)) frames.push({ label: `${animA.name}@${time}`, anim: [animA, animB], time });
  }
  if (b.animations.length !== a.animations.length) throw new Error(`Animation count differs: ${a.animations.length} vs ${b.animations.length}`);

  const skins = a.skins.map((_, i) => ({ a: attachmentsOf(a, i), b: attachmentsOf(b, i) }));
  skins.forEach((s, i) => {
    for (const k of s.a.keys()) if (!s.b.has(k)) throw new Error(`Attachment ${k} of skin ${a.skins[i].name} is missing from the second document`);
  });

  const diff: PoseDiff = { maxPos: 0, maxMatrix: 0, drawOrderMismatches: 0, worst: 'none' };
  let worstPos = '';
  let worstMatrix = '';
  const pos = (d: number, where: () => string) => {
    if (d > diff.maxPos || Number.isNaN(d)) { diff.maxPos = Number.isNaN(d) ? Infinity : d; worstPos = where(); }
  };
  const mat = (d: number, where: () => string) => {
    if (d > diff.maxMatrix || Number.isNaN(d)) { diff.maxMatrix = Number.isNaN(d) ? Infinity : d; worstMatrix = where(); }
  };

  for (const frame of frames) {
    const pa: Pose = poseAt(a, frame.anim?.[0] ?? null, frame.time);
    const pb: Pose = poseAt(b, frame.anim?.[1] ?? null, frame.time);
    pa.world.forEach((wa, i) => {
      const wb = pb.world[i];
      const where = () => `${frame.label} bone ${a.bones[i].name}`;
      pos(Math.max(Math.abs(wa.worldX - wb.worldX), Math.abs(wa.worldY - wb.worldY)), where);
      mat(Math.max(Math.abs(wa.a - wb.a), Math.abs(wa.b - wb.b), Math.abs(wa.c - wb.c), Math.abs(wa.d - wb.d)), where);
    });
    if (pa.drawOrder.length !== pb.drawOrder.length || pa.drawOrder.some((s, i) => s !== pb.drawOrder[i])) diff.drawOrderMismatches++;
    skins.forEach((s, skinIndex) => {
      for (const [k, ea] of s.a) {
        const eb = s.b.get(k)!;
        const va = attachmentWorldVertices(a, pa, ea.slot, ea.att);
        const vb = attachmentWorldVertices(b, pb, eb.slot, eb.att);
        const where = () => `${frame.label} skin ${a.skins[skinIndex].name} attachment ${a.slots[ea.slot].name}/${k.slice(k.indexOf('/') + 1)}`;
        if (va === null || vb === null || va.length !== vb.length) {
          if (va !== vb) pos(Infinity, where);
          continue;
        }
        let d = 0;
        for (let i = 0; i < va.length; i++) d = Math.max(d, Math.abs(va[i] - vb[i]));
        pos(d, where);
      }
    });
  }
  diff.worst = `position ${diff.maxPos} at ${worstPos || 'none'}; matrix ${diff.maxMatrix} at ${worstMatrix || 'none'}`;
  return diff;
}
