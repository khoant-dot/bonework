/** Playback state for the viewer: a pure value advanced by `tick` once per frame. */

export interface Playback {
  /** Seconds into the current animation. */
  time: number;
  playing: boolean;
  loop: boolean;
  speed: number;
}

export const SPEEDS: readonly number[] = Object.freeze([0.25, 0.5, 1, 1.5, 2]);

export function initialPlayback(): Playback {
  return { time: 0, playing: false, loop: true, speed: 1 };
}

/** Advances by `dt` seconds of wall time. Without loop, playback stops on the last frame. */
export function tick(p: Playback, dt: number, duration: number): Playback {
  if (!p.playing) return p;
  if (duration <= 0) return { ...p, time: 0 };
  const t = p.time + dt * p.speed;
  if (p.loop) return { ...p, time: t % duration };
  return t >= duration ? { ...p, time: duration, playing: false } : { ...p, time: t };
}

export function seek(p: Playback, time: number, duration: number): Playback {
  return { ...p, time: Math.min(Math.max(time, 0), Math.max(duration, 0)) };
}

export function frameOf(time: number, fps: number): number {
  return Math.round(time * fps);
}
