import { animationDuration } from './animation';
import type { RGBA } from './color';
import type { Animation, SkeletonDoc } from './model';

export interface GhostingSettings {
  enabled: boolean;
  /** Number of ghost frames before the current playhead (0..10). */
  before: number;
  /** Number of ghost frames after the current playhead (0..10). */
  after: number;
  /** Frame increment between consecutive ghosts when `keyframesOnly` is false (1..30). */
  step: number;
  /** When true, sample neighboring animation keyframes instead of a fixed frame step. */
  keyframesOnly: boolean;
  /** Wrap past 0 and animation duration to inspect loop seams. */
  loopWrap: boolean;
  /** Render tinted image/mesh ghosts in WebGL. */
  showImages: boolean;
  /** Render translucent bone silhouettes on the overlay canvas. */
  showBones: boolean;
  /** Limit ghosts to selected bones/slots when any are selected. */
  selectedOnly: boolean;
  /** Peak opacity of the closest ghost (0.1..0.85). Farther ghosts fade smoothly. */
  opacity: number;
}

export const DEFAULT_GHOSTING: GhostingSettings = Object.freeze({
  enabled: false,
  before: 2,
  after: 2,
  step: 3,
  keyframesOnly: false,
  loopWrap: true,
  showImages: true,
  showBones: true,
  selectedOnly: false,
  opacity: 0.45,
});

export interface GhostSample {
  side: 'before' | 'after';
  /** 1 = closest to playhead, increasing outward. */
  distance: number;
  time: number;
  alpha: number;
  tint: RGBA;
  boneColor: string;
}

const EPS = 1e-5;
const BEFORE_RGB = { r: 0.35, g: 0.72, b: 1.0 } as const;
const AFTER_RGB = { r: 1.0, g: 0.55, b: 0.32 } as const;
export const GHOST_BEFORE_HEX = '#59b8ff';
export const GHOST_AFTER_HEX = '#ff8c52';

const clampInt = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : min;

export function normalizeGhosting(input: Partial<GhostingSettings>): GhostingSettings {
  return {
    enabled: Boolean(input.enabled),
    before: clampInt(input.before ?? DEFAULT_GHOSTING.before, 0, 10),
    after: clampInt(input.after ?? DEFAULT_GHOSTING.after, 0, 10),
    step: clampInt(input.step ?? DEFAULT_GHOSTING.step, 1, 30),
    keyframesOnly: Boolean(input.keyframesOnly),
    loopWrap: input.loopWrap ?? DEFAULT_GHOSTING.loopWrap,
    showImages: input.showImages ?? DEFAULT_GHOSTING.showImages,
    showBones: input.showBones ?? DEFAULT_GHOSTING.showBones,
    selectedOnly: Boolean(input.selectedOnly),
    opacity: Number.isFinite(input.opacity) ? Math.max(0.1, Math.min(0.85, input.opacity!)) : DEFAULT_GHOSTING.opacity,
  };
}

function collectNestedTimes(value: unknown, out: number[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collectNestedTimes(item, out);
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      if (key === 'time' && typeof item === 'number' && Number.isFinite(item) && item >= 0) out.push(item);
      else collectNestedTimes(item, out);
    }
  }
}

/** All distinct sorted keyframe times across an animation's bone, slot, draw-order, deform and constraint tracks. */
export function animationKeyframeTimes(anim: Animation): number[] {
  const raw: number[] = [];
  const push = (keys: readonly { time: number }[] | undefined) => {
    if (keys) for (const k of keys) if (Number.isFinite(k.time) && k.time >= 0) raw.push(k.time);
  };
  for (const tl of Object.values(anim.bones)) { push(tl.rotate); push(tl.translate); push(tl.scale); push(tl.shear); }
  for (const tl of Object.values(anim.slots)) {
    push(tl.attachment); push(tl.color);
    collectNestedTimes(tl.preserved, raw);
  }
  push(anim.drawOrder);
  collectNestedTimes(anim.preserved, raw);
  raw.sort((a, b) => a - b);
  const unique: number[] = [];
  for (const t of raw) {
    if (unique.length === 0 || Math.abs(t - unique[unique.length - 1]) > EPS) unique.push(t);
  }
  return unique;
}

function wrapTime(t: number, duration: number): number {
  const m = ((t % duration) + duration) % duration;
  return Math.abs(m - duration) < EPS ? 0 : m;
}

/**
 * Computes ordered ghost samples (farthest first so closer ghosts paint on top, all behind the active frame).
 */
export function ghostSamples(
  doc: SkeletonDoc,
  anim: Animation | null,
  currentTime: number,
  rawSettings: GhostingSettings,
): GhostSample[] {
  if (!anim || !rawSettings.enabled) return [];
  const settings = normalizeGhosting(rawSettings);
  if (settings.before === 0 && settings.after === 0) return [];

  const fps = Math.max(1, doc.fps || 30);
  const duration = animationDuration(anim);
  const now = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0;
  const used: number[] = [now];
  const isUsed = (t: number) => used.some(u => Math.abs(u - t) <= EPS);

  const beforeTimes: number[] = [];
  const afterTimes: number[] = [];

  if (settings.keyframesOnly) {
    const keys = animationKeyframeTimes(anim);
    if (keys.length === 0) return [];
    const earlier = keys.filter(t => t < now - EPS).reverse();
    const later = keys.filter(t => t > now + EPS);
    // Pass 1: assign direct (non-wrapped) neighbors outward so wrapped ghosts never steal closer slots.
    const directMax = Math.max(settings.before, settings.after);
    for (let i = 0; i < directMax; i++) {
      if (i < earlier.length && beforeTimes.length < settings.before && !isUsed(earlier[i])) {
        used.push(earlier[i]); beforeTimes.push(earlier[i]);
      }
      if (i < later.length && afterTimes.length < settings.after && !isUsed(later[i])) {
        used.push(later[i]); afterTimes.push(later[i]);
      }
    }
    // Pass 2: fill remaining slots with wrapped keyframes when loopWrap is enabled.
    if (settings.loopWrap) {
      const wrappedBefore = later.slice().reverse();
      const wrappedAfter = earlier.slice().reverse();
      const wrapMax = Math.max(wrappedBefore.length, wrappedAfter.length);
      for (let i = 0; i < wrapMax; i++) {
        if (i < wrappedBefore.length && beforeTimes.length < settings.before && !isUsed(wrappedBefore[i])) {
          used.push(wrappedBefore[i]); beforeTimes.push(wrappedBefore[i]);
        }
        if (i < wrappedAfter.length && afterTimes.length < settings.after && !isUsed(wrappedAfter[i])) {
          used.push(wrappedAfter[i]); afterTimes.push(wrappedAfter[i]);
        }
      }
    }
  } else {
    const dt = settings.step / fps;
    const maxSteps = Math.max(settings.before, settings.after);
    const wrappedCandidates: { side: 'before' | 'after'; time: number }[] = [];
    // Pass 1: direct (non-wrapped) frames first, outward by distance.
    for (let k = 1; k <= maxSteps; k++) {
      if (k <= settings.before) {
        const candidate = now - k * dt;
        if (candidate >= -EPS) {
          const t = Math.max(0, candidate);
          if (!isUsed(t)) { used.push(t); beforeTimes.push(t); }
        } else if (settings.loopWrap && duration > EPS) {
          wrappedCandidates.push({ side: 'before', time: wrapTime(candidate, duration) });
        }
      }
      if (k <= settings.after) {
        const candidate = now + k * dt;
        if (candidate <= duration + EPS) {
          const t = Math.min(duration, candidate);
          if (!isUsed(t)) { used.push(t); afterTimes.push(t); }
        } else if (settings.loopWrap && duration > EPS) {
          wrappedCandidates.push({ side: 'after', time: wrapTime(candidate, duration) });
        }
      }
    }
    // Pass 2: wrapped frames fill any remaining unused timestamps.
    for (const c of wrappedCandidates) {
      if (isUsed(c.time)) continue;
      if (c.side === 'before' && beforeTimes.length < settings.before) {
        used.push(c.time); beforeTimes.push(c.time);
      } else if (c.side === 'after' && afterTimes.length < settings.after) {
        used.push(c.time); afterTimes.push(c.time);
      }
    }
  }

  const samples: GhostSample[] = [];
  const makeSample = (side: 'before' | 'after', distance: number, total: number, time: number): GhostSample => {
    const falloff = 1 - (distance - 1) / (total + 0.5);
    const alpha = Math.max(0.05, settings.opacity * falloff);
    const rgb = side === 'before' ? BEFORE_RGB : AFTER_RGB;
    return {
      side,
      distance,
      time,
      alpha,
      tint: { r: rgb.r, g: rgb.g, b: rgb.b, a: alpha },
      boneColor: side === 'before' ? GHOST_BEFORE_HEX : GHOST_AFTER_HEX,
    };
  };

  beforeTimes.forEach((time, idx) => samples.push(makeSample('before', idx + 1, beforeTimes.length, time)));
  afterTimes.forEach((time, idx) => samples.push(makeSample('after', idx + 1, afterTimes.length, time)));

  // Farthest first so closer ghosts naturally layer on top (before drawn slightly behind after at equal distance).
  samples.sort((a, b) => b.distance - a.distance || (a.side === 'before' ? -1 : 1));
  return samples;
}
