import { describe, expect, it } from 'vitest';
import { tangentCurves, type TangentKey } from '../../src/core/graph-tangents';
import { LINEAR, STEPPED, type Curve } from '../../src/core/model';

const custom: Curve = { type: 'bezier', cx1: 0.2, cy1: 0.7, cx2: 0.9, cy2: 0.1 };
const keys = (...points: [number, number, Curve?][]): TangentKey[] => points.map(([time, value, curve]) => ({ time, value, curve: curve ?? custom }));
const bezier = (curve: Curve | undefined) => { if (curve?.type !== 'bezier') throw new Error(`expected bezier, got ${curve?.type}`); return curve; };

describe('Maya-style tangents on Spine segment curves', () => {
  it('flat only touches the ends that belong to the key, keeping each neighbour\'s own tangent', () => {
    const result = tangentCurves(keys([0, 0], [1, 10], [2, 30], [3, 0]), [1], 'flat');
    expect([...result.keys()].sort()).toEqual([0, 1]);
    const before = bezier(result.get(0)), after = bezier(result.get(1));
    expect([before.cx1, before.cy1]).toEqual([0.2, 0.7]); // key 0's outgoing tangent is untouched
    expect(before.cx2).toBeCloseTo(2 / 3); expect(before.cy2).toBe(1);
    expect(after.cx1).toBeCloseTo(1 / 3); expect(after.cy1).toBe(0);
    expect([after.cx2, after.cy2]).toEqual([0.9, 0.1]); // key 2's incoming tangent is untouched
  });

  it('linear on every key makes every segment a straight line, stored as linear', () => {
    const result = tangentCurves(keys([0, 0], [1, 10, STEPPED], [2, 30], [3, 5, LINEAR]), [0, 1, 2, 3], 'linear');
    expect([0, 1, 2].map(i => result.get(i) ?? 'unchanged')).toEqual([LINEAR, LINEAR, LINEAR]);
  });

  it('auto uses the neighbours\' slope through a rising key, so both sides meet smoothly', () => {
    const result = tangentCurves(keys([0, 0], [1, 10], [2, 30]), [1], 'auto');
    // slope = (30 - 0) / (2 - 0) = 15 per second; incoming: 1 - 15/3/10, outgoing: 15/3/20
    expect(bezier(result.get(0)).cy2).toBeCloseTo(0.5);
    expect(bezier(result.get(1)).cy1).toBeCloseTo(0.25);
    // Same slope on both sides in value-per-second terms: handle rise / handle run match.
    const inSlope = (1 - bezier(result.get(0)).cy2) * 10 / (1 / 3), outSlope = bezier(result.get(1)).cy1 * 20 / (1 / 3);
    expect(inSlope).toBeCloseTo(outSlope);
  });

  it('auto is flat at a peak or valley and at the first and last key, so curves do not overshoot', () => {
    const peak = tangentCurves(keys([0, 0], [1, 10], [2, 0]), [1], 'auto');
    expect(bezier(peak.get(0)).cy2).toBe(1); expect(bezier(peak.get(1)).cy1).toBe(0);
    const ends = tangentCurves(keys([0, 0], [1, 10], [2, 20]), [0, 2], 'auto');
    expect(bezier(ends.get(0)).cy1).toBe(0); expect(bezier(ends.get(1)).cy2).toBe(1);
  });

  it('step makes the outgoing segment stepped, ignores the last key, and later tangents leave a stepped incoming segment alone', () => {
    const stepped = tangentCurves(keys([0, 0], [1, 10], [2, 30]), [0, 2], 'step');
    expect([...stepped.entries()]).toEqual([[0, STEPPED]]);
    const after = tangentCurves(keys([0, 0, STEPPED], [1, 10], [2, 30]), [1], 'flat');
    expect(after.has(0)).toBe(false);
    expect(bezier(after.get(1)).cy1).toBe(0);
  });

  it('a change that keeps a segment as it is is not reported, and odd input is tolerated', () => {
    expect(tangentCurves(keys([0, 0, LINEAR], [1, 10, LINEAR]), [0, 1], 'linear').size).toBe(0);
    expect(tangentCurves(keys([0, 0], [1, 10]), [5, -1], 'flat').size).toBe(0);
    expect(tangentCurves(keys([0, 4], [1, 4]), [0], 'auto').get(0)).toEqual({ type: 'bezier', cx1: 1 / 3, cy1: 0, cx2: 0.9, cy2: 0.1 });
    expect(tangentCurves([], [0], 'auto').size).toBe(0);
  });
});
