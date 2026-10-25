/**
 * Compares Bonework's own poseAt with spine-csharp (spine-unity 3.8), frame by frame, using dumps written by
 * tools/unity/BoneworkDump.cs. Skipped unless BONEWORK_UNITY_DUMPS points at the dump folder.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { findAttachment } from '../../src/core/lookup';
import { readSpineJson } from '../../src/io/spine-json/read';

interface Sample {
  skin: string; animation: string; time: number;
  bones?: { name: string; a: number; b: number; c: number; d: number; x: number; y: number }[];
  slots: { name: string; attachment: string }[];
  drawOrder: string[];
}
interface Dump { skeleton: string; file: string; samples: Sample[] }

const dumpDir = process.env.BONEWORK_UNITY_DUMPS ?? '';
const exportDir = join(import.meta.dirname, '..', '..', 'out', 'unity-check');

describe.skipIf(!dumpDir)('Bonework poses match spine-csharp', () => {
  const dumps = dumpDir ? readdirSync(dumpDir).filter(f => f.endsWith('.json')) : [];
  test('found the dumps', () => expect(dumps.length).toBeGreaterThanOrEqual(29));

  test.each(dumps)('%s', (file) => {
    const dump = JSON.parse(readFileSync(join(dumpDir, file), 'utf8')) as Dump;
    const doc = readSpineJson(readFileSync(join(exportDir, dump.skeleton, dump.file), 'utf8')).doc;
    let maxPos = 0, maxMatrix = 0;
    for (const s of dump.samples) {
      const where = `${dump.skeleton} ${s.skin}/${s.animation}@${s.time}`;
      const skin = doc.skins.find(k => k.name === s.skin);
      const anim = doc.animations.find(a => a.name === s.animation);
      expect(skin, where).toBeDefined(); expect(anim, where).toBeDefined();
      const pose = poseAt(doc, anim!, s.time);
      if (s.bones) {
        expect(s.bones.map(b => b.name), where).toEqual(doc.bones.map(b => b.name));
        s.bones.forEach((b, i) => {
          const w = pose.world[i];
          maxPos = Math.max(maxPos, Math.abs(w.worldX - b.x), Math.abs(w.worldY - b.y));
          maxMatrix = Math.max(maxMatrix, Math.abs(w.a - b.a), Math.abs(w.b - b.b), Math.abs(w.c - b.c), Math.abs(w.d - b.d));
        });
        expect(maxPos, where).toBeLessThanOrEqual(0.01);
        expect(maxMatrix, where).toBeLessThanOrEqual(1e-4);
      }
      const attachments = doc.slots.map((slot, i) => {
        const key = pose.slots[i].attachmentKey;
        if (key === null) return '';
        const att = findAttachment(doc, skin!, slot.id, key);
        if (!att) return '';
        return att.type === 'preserved' ? String(att.raw.name ?? key) : att.name;
      });
      expect(attachments, where).toEqual(s.slots.map(x => x.attachment));
      expect(pose.drawOrder.map(i => doc.slots[i].name), where).toEqual(s.drawOrder);
    }
    console.log(`${dump.skeleton}: ${dump.samples.length} samples, max position diff ${maxPos}, max matrix diff ${maxMatrix}`);
  });
});
