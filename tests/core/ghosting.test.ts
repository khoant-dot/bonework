import { describe, expect, test } from 'vitest';
import { animationKeyframeTimes, DEFAULT_GHOSTING, ghostSamples, normalizeGhosting } from '../../src/core/ghosting';
import { createAnimation, createBone, createDoc, LINEAR } from '../../src/core/model';

function makeAnimDoc() {
  const doc = createDoc();
  const body = createBone('body', doc.bones[0].id, { length: 40 });
  doc.bones.push(body);
  const anim = createAnimation('move');
  anim.bones[body.id] = {
    translate: [
      { time: 0, x: 0, y: 0, curve: LINEAR },
      { time: 0.5, x: 30, y: 0, curve: LINEAR },
      { time: 1.0, x: 60, y: 0, curve: LINEAR },
    ],
  };
  doc.animations.push(anim);
  return { doc, anim };
}

describe('ghosting samples', () => {
  test('returns empty when disabled or no animation', () => {
    const { doc, anim } = makeAnimDoc();
    expect(ghostSamples(doc, anim, 0.5, DEFAULT_GHOSTING)).toEqual([]);
    expect(ghostSamples(doc, null, 0.5, { ...DEFAULT_GHOSTING, enabled: true })).toEqual([]);
  });

  test('computes fixed-step before/after samples farthest first with monotonic alpha falloff', () => {
    const { doc, anim } = makeAnimDoc();
    const samples = ghostSamples(doc, anim, 0.5, {
      ...DEFAULT_GHOSTING,
      enabled: true,
      before: 2,
      after: 2,
      step: 3, // 0.1s at 30fps
      loopWrap: false,
      opacity: 0.5,
    });
    expect(samples).toHaveLength(4);
    expect(samples[0].distance).toBe(2);
    expect(samples[1].distance).toBe(2);
    expect(samples[2].distance).toBe(1);
    expect(samples[3].distance).toBe(1);
    const before = samples.filter(s => s.side === 'before').sort((a, b) => a.distance - b.distance);
    expect(before.map(s => Number(s.time.toFixed(3)))).toEqual([0.4, 0.3]);
    expect(before[0].alpha).toBeGreaterThan(before[1].alpha);
    const after = samples.filter(s => s.side === 'after').sort((a, b) => a.distance - b.distance);
    expect(after.map(s => Number(s.time.toFixed(3)))).toEqual([0.6, 0.7]);
    expect(after[0].alpha).toBeGreaterThan(after[1].alpha);
    // Distinct color coding: before is blue-dominant, after is red/orange-dominant
    expect(before[0].tint.b).toBeGreaterThan(before[0].tint.r);
    expect(after[0].tint.r).toBeGreaterThan(after[0].tint.b);
  });

  test('respects loopWrap at frame 0 and avoids duplicate times', () => {
    const { doc, anim } = makeAnimDoc();
    const clamped = ghostSamples(doc, anim, 0, { ...DEFAULT_GHOSTING, enabled: true, before: 2, after: 1, step: 3, loopWrap: false });
    expect(clamped.filter(s => s.side === 'before')).toHaveLength(0);
    expect(clamped.filter(s => s.side === 'after')).toHaveLength(1);

    const wrapped = ghostSamples(doc, anim, 0, { ...DEFAULT_GHOSTING, enabled: true, before: 2, after: 1, step: 3, loopWrap: true });
    const beforeTimes = wrapped.filter(s => s.side === 'before').map(s => Number(s.time.toFixed(3))).sort();
    expect(beforeTimes).toEqual([0.8, 0.9]);

    // A farther wrapped before-ghost must not steal a closer direct after-ghost timestamp on short loops.
    const symmetric = ghostSamples(doc, anim, 0.5, { ...DEFAULT_GHOSTING, enabled: true, before: 2, after: 2, step: 10, loopWrap: true });
    expect(symmetric.filter(s => s.side === 'before').map(s => Number(s.time.toFixed(3)))).toEqual([0.167]);
    expect(symmetric.filter(s => s.side === 'after').map(s => Number(s.time.toFixed(3)))).toEqual([0.833]);
  });

  test('keyframesOnly picks neighboring keyframes across tracks', () => {
    const { doc, anim } = makeAnimDoc();
    expect(animationKeyframeTimes(anim)).toEqual([0, 0.5, 1]);
    const atMid = ghostSamples(doc, anim, 0.5, {
      ...DEFAULT_GHOSTING,
      enabled: true,
      before: 2,
      after: 2,
      keyframesOnly: true,
      loopWrap: false,
    });
    expect(atMid.filter(s => s.side === 'before').map(s => s.time)).toEqual([0]);
    expect(atMid.filter(s => s.side === 'after').map(s => s.time)).toEqual([1]);
  });

  test('normalizeGhosting clamps out-of-range inputs cleanly', () => {
    const n = normalizeGhosting({ enabled: true, before: 99, after: -3, step: 0, opacity: 5 });
    expect(n).toMatchObject({ enabled: true, before: 10, after: 0, step: 1, opacity: 0.85 });
  });
});
