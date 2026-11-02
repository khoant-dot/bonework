import { describe, expect, it } from 'vitest';
import { fitGraph, graphTicks, groupGraphTracks, zoomGraph } from '../../src/ui/graph-view';
import type { GraphTrack } from '../../src/core/graph-tracks';

const track = (label: string): GraphTrack => ({ id: label, label, target: { kind: 'slot', slotId: label, field: 'a' }, keys: [] });

describe('graph channel groups', () => {
  it('groups channels by owner, keeps first-appearance order and shortens the labels', () => {
    const groups = groupGraphTracks([track('confetti-1 / x'), track('arm / rotation'), track('confetti-1 / scaleX'), track('confetti-1 / y')]);
    expect(groups.map(g => g.name)).toEqual(['confetti-1', 'arm']);
    expect(groups[0].items.map(i => i.label)).toEqual(['x', 'scaleX', 'y']);
    expect(groups[0].items.map(i => i.track.id)).toEqual(['confetti-1 / x', 'confetti-1 / scaleX', 'confetti-1 / y']);
    expect(groups[1].items.map(i => i.label)).toEqual(['rotation']);
  });
  it('keeps only the owner out of deeper labels and tolerates labels without a separator', () => {
    const groups = groupGraphTracks([track('quad / deform vertex 1 / x'), track('IK ik / softness'), track('lonely')]);
    expect(groups.map(g => [g.name, g.items[0].label])).toEqual([['quad', 'deform vertex 1 / x'], ['IK ik', 'softness'], ['lonely', 'lonely']]);
  });
  it('does not merge differently named owners, is safe for names that shadow Object properties, and handles no tracks', () => {
    expect(groupGraphTracks([track('__proto__ / x'), track('constructor / x'), track('__proto__ / y')]).map(g => [g.name, g.items.length]))
      .toEqual([['__proto__', 2], ['constructor', 1]]);
    expect(groupGraphTracks([])).toEqual([]);
  });
});

describe('graph navigation', () => {
  it('keeps the cursor anchor fixed while independently zooming either axis', () => {
    const v = { left: -1, right: 9, low: -20, high: 80 };
    const z = zoomGraph(v, .3, .7, .5, 1);
    expect(z.left + .3 * (z.right - z.left)).toBeCloseTo(2);
    expect(z.high - .7 * (z.high - z.low)).toBeCloseTo(10);
    expect(z.high - z.low).toBe(100);
    expect(z.right - z.left).toBe(5);
  });
  it('fits empty and flat curves safely and produces finite bounded ticks after zoom', () => {
    const view = fitGraph([], 30);
    expect(Object.values(view).every(Number.isFinite)).toBe(true);
    expect(view.right).toBeGreaterThan(view.left);
    expect(view.high).toBeGreaterThan(view.low);
    expect(graphTicks(-.01, .01, 6)).toEqual([-.01, -.005, 0, .005, .01]);
    const tiny = zoomGraph(view, .5, .5, 0, 0);
    expect(tiny.right - tiny.left).toBeCloseTo(.00001);
  });
});
