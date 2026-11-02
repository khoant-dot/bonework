import { expect, test } from 'vitest';
import { frameOf, initialPlayback, seek, SPEEDS, tick } from '../../src/ui/playback';

const playing = { ...initialPlayback(), playing: true };

test('initial state and speeds', () => {
  expect(initialPlayback()).toEqual({ time: 0, playing: false, loop: true, speed: 1, direction: 1 });
  expect(SPEEDS).toEqual([0.25, 0.5, 1, 1.5, 2]);
});

test('tick advances by dt × speed and wraps when looping', () => {
  expect(tick({ ...playing, speed: 2 }, 0.25, 2).time).toBe(0.5);
  expect(tick({ ...playing, time: 1.9 }, 0.2, 2).time).toBeCloseTo(0.1, 9);
});

test('tick stops at the end without loop, ignores paused, handles empty animations', () => {
  expect(tick({ ...playing, loop: false, time: 1.9 }, 0.2, 2)).toMatchObject({ time: 2, playing: false });
  expect(tick({ ...initialPlayback(), time: 0.3 }, 1, 2).time).toBe(0.3);
  expect(tick({ ...playing, time: 0.3 }, 1, 0).time).toBe(0);
});

test('reverse playback wraps or stops at frame zero', () => {
  expect(tick({ ...playing, direction: -1, time: 0.1 }, 0.2, 2).time).toBeCloseTo(1.9, 9);
  expect(tick({ ...playing, direction: -1, loop: false, time: 0.1 }, 0.2, 2))
    .toMatchObject({ time: 0, playing: false });
});

test('seek clamps; frameOf rounds', () => {
  expect(seek(playing, -1, 2).time).toBe(0); expect(seek(playing, 5, 2).time).toBe(2);
  expect(frameOf(0.0333, 30)).toBe(1); expect(frameOf(1.5, 30)).toBe(45);
});
