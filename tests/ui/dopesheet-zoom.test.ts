import { describe, expect, it } from 'vitest';
import { DEFAULT_PX_PER_FRAME, MAX_PX_PER_FRAME, MIN_PX_PER_FRAME, clampZoom, fitZoom, scrollAfterZoom, tickStep, wheelZoom }
  from '../../src/ui/dopesheet-zoom';

describe('clampZoom', () => {
  it('keeps the zoom between the smallest and the largest frame width', () => {
    expect(clampZoom(0.1)).toBe(MIN_PX_PER_FRAME);
    expect(clampZoom(500)).toBe(MAX_PX_PER_FRAME);
    expect(clampZoom(20)).toBe(20);
  });
});

describe('wheelZoom', () => {
  it('zooms in when the wheel turns up and out when it turns down', () => {
    expect(wheelZoom(DEFAULT_PX_PER_FRAME, -100)).toBeGreaterThan(DEFAULT_PX_PER_FRAME);
    expect(wheelZoom(DEFAULT_PX_PER_FRAME, 100)).toBeLessThan(DEFAULT_PX_PER_FRAME);
  });
  it('stops at the limits', () => {
    expect(wheelZoom(MAX_PX_PER_FRAME, -500)).toBe(MAX_PX_PER_FRAME);
    expect(wheelZoom(MIN_PX_PER_FRAME, 500)).toBe(MIN_PX_PER_FRAME);
  });
});

describe('scrollAfterZoom', () => {
  // The track starts 158px into the view: 150 for the row names and 8 before frame 0.
  it('keeps the frame under the pointer where it is', () => {
    // At 14px a frame, scrolled 100, the pointer at x 400 is over frame (100 + 400 - 158) / 14.
    const frame = (100 + 400 - 158) / 14;
    const scrollLeft = scrollAfterZoom({ scrollLeft: 100, pxPerFrame: 14 }, 400, 28);
    expect((scrollLeft + 400 - 158) / 28).toBeCloseTo(frame, 6);
  });
  it('never scrolls before the start', () => {
    expect(scrollAfterZoom({ scrollLeft: 0, pxPerFrame: 14 }, 600, 2)).toBe(0);
  });
});

describe('tickStep', () => {
  it('numbers every fifth frame at the normal zoom', () => {
    expect(tickStep(DEFAULT_PX_PER_FRAME, 60)).toBe(5);
  });
  it('numbers every frame when a frame is wide enough for its number', () => {
    expect(tickStep(48, 60)).toBe(1);
  });
  it('spreads the numbers out when zoomed far out', () => {
    expect(tickStep(2, 400)).toBe(50);
  });
  it('keeps a long animation to at most 200 numbers', () => {
    expect(tickStep(DEFAULT_PX_PER_FRAME, 1500)).toBe(10);
  });
});

describe('fitZoom', () => {
  it('makes the keyed frames fill the track of the view', () => {
    // 958px wide view: 150 names + 8 before frame 0 + 8 after the last frame leave 792 for 30 frames and one spare.
    expect(fitZoom(958, 30)).toBeCloseTo(792 / 32, 6);
  });
  it('does not zoom in past the limit for a very short animation', () => {
    expect(fitZoom(2000, 2)).toBe(MAX_PX_PER_FRAME);
  });
});
