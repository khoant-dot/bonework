import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { readSpineJson } from '../../src/io/spine-json/read';

interface Rig { name: string; time: number | null; json: unknown; bones: number[][] }

// Random rigs with the bone matrices [a, b, c, d, worldX, worldY] that the official Spine 3.8 runtime gives for them, with
// the rules of its C# (Unity) build. The preview has to show what the game will show.
const rigs = JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures/constraint-rigs.json'), 'utf8')) as Rig[];

describe('constraints pose bones as the Spine 3.8 runtime does', () => {
  test.each(rigs.map(rig => [rig.name, rig] as const))('%s', (_name, rig) => {
    const { doc } = readSpineJson(JSON.stringify(rig.json));
    const pose = poseAt(doc, rig.time === null ? null : doc.animations[0], rig.time ?? 0);
    const wrong = rig.bones.flatMap((want, i) => {
      const w = pose.world[i], got = [w.a, w.b, w.c, w.d, w.worldX, w.worldY];
      const moved = Math.hypot(got[4] - want[4], got[5] - want[5]), turned = Math.max(...[0, 1, 2, 3].map(k => Math.abs(got[k] - want[k])));
      return moved < 0.02 && turned < 0.002 ? [] : [`${doc.bones[i].name}: off by ${moved.toFixed(3)}, matrix by ${turned.toFixed(4)}`];
    });
    expect(wrong).toEqual([]);
  });
});
