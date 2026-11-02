import { describe, expect, it } from 'vitest';
import { fitGraph, graphTicks, zoomGraph } from '../../src/ui/graph-view';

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
