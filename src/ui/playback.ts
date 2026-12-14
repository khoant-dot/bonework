/** Playback state for the viewer: a pure value advanced by `tick` once per frame. */

export interface Playback {
  /** Seconds into the current animation. */
  time: number;
  playing: boolean;
  loop: boolean;
  speed: number;
  direction: 1 | -1;
}

export const SPEEDS: readonly number[] = Object.freeze([0.25, 0.5, 1, 1.5, 2]);

export function initialPlayback(): Playback {
  return { time: 0, playing: false, loop: true, speed: 1, direction: 1 };
}

/** Advances by `dt` seconds of wall time. Without loop, playback stops on the last frame. */
export function tick(p: Playback, dt: number, duration: number): Playback {
  if (!p.playing) return p;
  if (duration <= 0) return { ...p, time: 0 };
  const t = p.time + dt * p.speed * p.direction;
  if (p.loop) return { ...p, time: ((t % duration) + duration) % duration };
  if (t >= duration) return { ...p, time: duration, playing: false };
  if (t <= 0) return { ...p, time: 0, playing: false };
  return { ...p, time: t };
}

export function seek(p: Playback, time: number, duration: number): Playback {
  return { ...p, time: Math.min(Math.max(time, 0), Math.max(duration, 0)) };
}

export function frameOf(time: number, fps: number): number {
  return Math.round(time * fps);
}

/** Readable key positions, including subframes, without changing playback snapping. */
export function displayKeyFrame(time: number, fps: number): number {
  return Number((time * fps).toFixed(3));
}
