import { formatColor, lerpColor, parseColor, WHITE, type RGBA } from './color';
import { finite, own, record, type Raw } from './constraint-values';
import { curvePercent } from './curve';
import type { Id } from './ids';
import type { Animation, SkeletonDoc, SlotTimelines } from './model';
import { curveToJson, parseCurveJson } from '../io/spine-json/curves';
import { LINEAR } from './model';

export const BLACK: RGBA = Object.freeze({ r: 0, g: 0, b: 0, a: 1 });
const EPS = 1e-8;

export interface TwoColorKey {
  time: number;
  light: RGBA;
  dark: RGBA;
  raw: Raw;
}

export interface TwoColorValue {
  light: RGBA;
  dark: RGBA;
}

function safeColor(value: unknown, fallback: RGBA): RGBA {
  if (typeof value !== 'string') return { ...fallback };
  try {
    return parseColor(value);
  } catch {
    return { ...fallback };
  }
}

function rawTwoColorKeys(tl: SlotTimelines | undefined): Raw[] {
  const list = own(tl?.preserved, 'twoColor');
  return Array.isArray(list) ? list.filter(record).slice().sort((a, b) => finite(a.time, 0) - finite(b.time, 0)) : [];
}

/** Whether the slot has two-color keys. A runtime applies them after the color keys, so the color keys then never show. */
export function hasTwoColorKeys(tl: SlotTimelines | undefined): boolean {
  return rawTwoColorKeys(tl).length > 0;
}

/** The animation with the two-color keys of a slot turned into color keys: the light color and the curve stay. */
export function withoutTwoColorKeys(animation: Animation, slotId: Id): Animation {
  const timelines = animation.slots[slotId];
  if (!timelines || !record(timelines.preserved) || !Object.hasOwn(timelines.preserved, 'twoColor')) return animation;
  const keys = twoColorKeys(animation, slotId), { twoColor: _twoColor, ...preserved } = timelines.preserved;
  const next: SlotTimelines = { ...timelines };
  if (keys.length) next.color = keys.map(key => {
    let curve = LINEAR;
    try { curve = parseCurveJson(key.raw, 'twoColor'); } catch { /* A curve that cannot be read is a straight line. */ }
    return { time: key.time, color: key.light, curve };
  });
  if (Object.keys(preserved).length) next.preserved = preserved;
  else delete next.preserved;
  return { ...animation, slots: { ...animation.slots, [slotId]: next } };
}

/** Parsed Spine 3.8 `twoColor` keys for a slot timeline, sorted by time. */
export function twoColorKeys(anim: Animation | null, slotId: Id): TwoColorKey[] {
  return rawTwoColorKeys(anim?.slots?.[slotId]).map(raw => ({
    time: Math.max(0, finite(raw.time, 0)),
    light: safeColor(raw.light, WHITE),
    dark: { ...safeColor(raw.dark, BLACK), a: 1 },
    raw,
  }));
}

/** Samples Spine 3.8 `twoColor` timeline (light RGBA + dark RGB). Returns null before first key or when absent. */
export function sampleTwoColor(tl: SlotTimelines | undefined, time: number): TwoColorValue | null {
  const list = rawTwoColorKeys(tl);
  let left = -1;
  for (let i = 0; i < list.length; i++) {
    if (finite(list[i].time, 0) <= time) left = i;
  }
  if (left < 0) return null;
  const k0 = list[left];
  const l0 = safeColor(k0.light, WHITE);
  const d0 = { ...safeColor(k0.dark, BLACK), a: 1 };
  if (left === list.length - 1) return { light: l0, dark: d0 };
  const k1 = list[left + 1];
  const t0 = finite(k0.time, 0);
  const t1 = finite(k1.time, t0);
  if (!(t1 > t0)) return { light: l0, dark: d0 };
  let p = (time - t0) / (t1 - t0);
  try {
    p = curvePercent(parseCurveJson(k0, 'twoColor'), p);
  } catch {
    /* Keep malformed imported curves readable linearly. */
  }
  const l1 = safeColor(k1.light, WHITE);
  const d1 = { ...safeColor(k1.dark, BLACK), a: 1 };
  const dark = lerpColor(d0, d1, p);
  return { light: lerpColor(l0, l1, p), dark: { r: dark.r, g: dark.g, b: dark.b, a: 1 } };
}

function validChannels(color: RGBA): boolean {
  return [color.r, color.g, color.b, color.a].every(v => Number.isFinite(v) && v >= 0 && v <= 1);
}

/**
 * Sets or updates a Spine 3.8 `twoColor` key (light RGBA + dark RGB) in `slotTimelines.preserved.twoColor`.
 * Automatically enables setup `slot.darkColor` (default black) if it was null so Spine 3.8 runtimes apply the timeline.
 */
export function setSlotTwoColorKey(
  doc: SkeletonDoc,
  animationId: Id,
  slotId: Id,
  time: number,
  light: RGBA,
  dark: RGBA,
): SkeletonDoc {
  if (!Number.isFinite(time) || time < 0) throw new Error('Key time must be nonnegative.');
  const slotIndex = doc.slots.findIndex(s => s.id === slotId);
  if (slotIndex < 0) throw new Error('Slot no longer exists.');
  const animIndex = doc.animations.findIndex(a => a.id === animationId);
  if (animIndex < 0) throw new Error('Animation no longer exists.');
  if (!validChannels(light) || !validChannels(dark)) throw new Error('Slot color channels must be between 0 and 1.');

  const animation = doc.animations[animIndex];
  const timelines = animation.slots[slotId] ?? {};
  const preserved = record(timelines.preserved) ? { ...timelines.preserved } : {};
  const before = rawTwoColorKeys(timelines);
  const existing = before.find(k => Math.abs(finite(k.time, 0) - time) < EPS);
  const entry: Raw = {
    ...(existing ?? {}),
    time,
    light: formatColor(light, true),
    dark: formatColor(dark, false),
  };
  // A runtime shows the two-color keys alone, so the color keys of the slot go on as two-color keys.
  const setupDark = formatColor(doc.slots[slotIndex].darkColor ?? BLACK, false);
  const fromColor: Raw[] = (timelines.color ?? []).filter(key => !before.some(k => Math.abs(finite(k.time, 0) - key.time) < EPS))
    .map(key => ({ time: key.time, light: formatColor(key.color, true), dark: setupDark, ...curveToJson(key.curve) }));
  const nextKeys = [...[...before, ...fromColor].filter(k => Math.abs(finite(k.time, 0) - time) >= EPS), entry]
    .sort((a, b) => finite(a.time, 0) - finite(b.time, 0));
  preserved.twoColor = nextKeys;
  const { color: _color, ...withoutColor } = timelines;

  const nextSlots = doc.slots[slotIndex].darkColor === null
    ? doc.slots.map((s, i) => (i === slotIndex ? { ...s, darkColor: { ...BLACK } } : s))
    : doc.slots;
  const nextAnims = doc.animations.slice();
  nextAnims[animIndex] = {
    ...animation,
    slots: { ...animation.slots, [slotId]: { ...withoutColor, preserved } },
  };
  return { ...doc, slots: nextSlots, animations: nextAnims };
}

/** Removes a `twoColor` key at `time` and prunes empty preserved wrappers. */
export function removeSlotTwoColorKey(doc: SkeletonDoc, animationId: Id, slotId: Id, time: number): SkeletonDoc {
  const animIndex = doc.animations.findIndex(a => a.id === animationId);
  if (animIndex < 0) return doc;
  const animation = doc.animations[animIndex];
  const timelines = animation.slots[slotId];
  const before = rawTwoColorKeys(timelines);
  if (!before.some(k => Math.abs(finite(k.time, 0) - time) < EPS)) return doc;

  const remaining = before.filter(k => Math.abs(finite(k.time, 0) - time) >= EPS);
  const nextTimelines: SlotTimelines = { ...timelines };
  const preserved = record(timelines?.preserved) ? { ...timelines.preserved } : {};
  if (remaining.length) preserved.twoColor = remaining;
  else delete preserved.twoColor;
  if (Object.keys(preserved).length) nextTimelines.preserved = preserved;
  else delete nextTimelines.preserved;

  const slots = { ...animation.slots };
  if (Object.keys(nextTimelines).length) slots[slotId] = nextTimelines;
  else delete slots[slotId];

  const animations = doc.animations.slice();
  animations[animIndex] = { ...animation, slots };
  return { ...doc, animations };
}
