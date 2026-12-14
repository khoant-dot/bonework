import { record, type Raw } from './constraint-values';
import { roundNum } from '../io/numbers';
import { curveToJson, parseCurveJson } from '../io/spine-json/curves';
import type { GraphTarget } from './graph-tracks';
import type { Animation, Curve, SkeletonDoc } from './model';
import type { Id } from './ids';

/** Whole timeline keys are shared by the Graph and Dopesheet, including discrete tracks. */
export type TimelineTarget = GraphTarget
  | { kind: 'attachment'; slotId: Id }
  | { kind: 'drawOrder' }
  | { kind: 'event'; name: string }
  | { kind: 'paths'; name: string; channel: 'position' | 'spacing' | 'mix' }
  | { kind: 'ffd'; skinName: string; slotId: Id; attachment: string };
export interface GraphKeySelection { target: TimelineTarget; time: number; whole?: boolean }
export interface GraphKeyClipboard {
  items: { target: TimelineTarget; offset: number; key: Raw }[];
}
export type GraphPasteMode = 'merge' | 'replace' | 'insert';
export type TimelineRetime =
  | { kind: 'stretch'; durationFrames: number; anchor?: 'start' | 'end'; anchorFrame?: number }
  | { kind: 'reverse' };

const EPS = 1e-8;
const timeOf = (key: Raw): number => key.time === undefined ? 0 : key.time as number;
const copyKey = (key: Raw): Raw => JSON.parse(JSON.stringify(key)) as Raw;

function animationAt(doc: SkeletonDoc, id: Id): { animation: Animation; index: number } {
  const index = doc.animations.findIndex(animation => animation.id === id);
  if (index < 0) throw new Error('Animation no longer exists.');
  return { animation: doc.animations[index], index };
}

/** Stable identity independent of the numeric field/vertex shown in the Graph. */
export function timelineIdentity(target: TimelineTarget): string {
  switch (target.kind) {
    case 'bone': return JSON.stringify(['bone', target.boneId, target.channel]);
    case 'slot': case 'attachment': case 'twoColor': return JSON.stringify([target.kind, target.slotId]);
    case 'deform': case 'ffd': return JSON.stringify([target.kind, target.skinName, target.slotId, target.attachment]);
    case 'path': case 'paths': return JSON.stringify([target.kind, target.name, target.channel]);
    case 'drawOrder': return 'drawOrder';
    default: return JSON.stringify([target.kind, target.name]);
  }
}
export function sameTimelineKey(a: GraphKeySelection, b: GraphKeySelection): boolean {
  return timelineIdentity(a.target) === timelineIdentity(b.target) && Math.abs(a.time - b.time) < EPS;
}

function pathFor(doc: SkeletonDoc, target: TimelineTarget): string[] {
  if (target.kind === 'drawOrder') return ['drawOrder'];
  if (target.kind === 'event') {
    if (!Object.hasOwn(doc.extras.events ?? {}, target.name)) throw new Error('Event no longer exists.');
    return ['preserved', 'events'];
  }
  if (target.kind === 'bone') {
    if (!doc.bones.some(bone => bone.id === target.boneId)) throw new Error('Bone no longer exists.');
    return ['bones', target.boneId, target.channel];
  }
  if (target.kind === 'slot' || target.kind === 'attachment' || target.kind === 'twoColor') {
    if (!doc.slots.some(slot => slot.id === target.slotId)) throw new Error('Slot no longer exists.');
    if (target.kind === 'twoColor') return ['slots', target.slotId, 'preserved', 'twoColor'];
    return ['slots', target.slotId, target.kind === 'slot' ? 'color' : 'attachment'];
  }
  if (target.kind === 'deform' || target.kind === 'ffd') {
    const slot = doc.slots.find(item => item.id === target.slotId);
    if (!slot || !doc.skins.some(skin => skin.name === target.skinName)) throw new Error('Deform target no longer exists.');
    return ['preserved', target.kind, target.skinName, slot.name, target.attachment];
  }
  const constraintKind = target.kind === 'paths' ? 'path' : target.kind;
  if (!(doc.extras[constraintKind] ?? []).some(raw => record(raw) && raw.name === target.name)) {
    throw new Error(`${constraintKind} constraint no longer exists.`);
  }
  return target.kind === 'path' || target.kind === 'paths' ? ['preserved', target.kind, target.name, target.channel]
    : ['preserved', target.kind, target.name];
}

function atPath(value: unknown, path: readonly string[]): unknown {
  let current = value;
  for (const part of path) current = record(current) && Object.hasOwn(current, part) ? current[part] : undefined;
  return current;
}

function withPath(value: unknown, path: readonly string[], next: Raw[]): unknown {
  if (!path.length) return next;
  const [head, ...tail] = path;
  const base = record(value) ? value : {};
  return { ...base, [head]: withPath(Object.hasOwn(base, head) ? base[head] : undefined, tail, next) };
}

// Empty preserved timelines are invalid in Spine runtimes. Remove their empty parents,
// while retaining Animation's required top-level bones, slots and preserved objects.
function withoutPath(value: unknown, path: readonly string[], depth = 0): Raw {
  const base = record(value) ? { ...value } : {}, [head, ...tail] = path;
  if (!tail.length) delete base[head];
  else {
    const child = withoutPath(Object.hasOwn(base, head) ? base[head] : undefined, tail, depth + 1);
    if (depth > 0 && !Object.keys(child).length) delete base[head];
    else base[head] = child;
  }
  return base;
}

function timelineAt(animation: Animation, path: readonly string[]): Raw[] {
  const timeline = atPath(animation, path);
  if (!Array.isArray(timeline) || !timeline.every(key => record(key)
    && (key.time === undefined || (typeof key.time === 'number' && Number.isFinite(key.time) && key.time >= 0)))) {
    throw new Error('Graph timeline is missing or has invalid keys.');
  }
  return timeline as Raw[];
}

function selectedItems(doc: SkeletonDoc, animationId: Id, selection: readonly GraphKeySelection[]) {
  const { animation } = animationAt(doc, animationId);
  const seen = new Set<string>();
  // Marquee selections often address thousands of keys on the same tracks.
  const tracks = new Map<string, { path: string[]; keys: Raw[] }>();
  const indexedPaths = new Map<string, Map<unknown, Raw[]>>();
  return selection.map(({ target, time }) => {
    if (!Number.isFinite(time) || time < 0) throw new Error('Key time must be finite and nonnegative.');
    const id = timelineIdentity(target);
    let track = tracks.get(id);
    if (!track) {
      const path = pathFor(doc, target), pathId = JSON.stringify(path);
      let index = indexedPaths.get(pathId);
      if (!index) {
        index = new Map();
        for (const key of timelineAt(animation, path)) {
          const name = target.kind === 'event' ? key.name : null;
          const bucket = index.get(name);
          if (bucket) bucket.push(key); else index.set(name, [key]);
        }
        for (const bucket of index.values()) bucket.sort((a, b) => timeOf(a) - timeOf(b));
        indexedPaths.set(pathId, index);
      }
      track = { path, keys: index.get(target.kind === 'event' ? target.name : null) ?? [] };
      tracks.set(id, track);
    }
    const { keys, path } = track;
    let low = 0, high = keys.length;
    // Locate the first candidate inside the open tolerance window. Subtracting
    // from the candidate avoids losing EPS when a large timestamp absorbs it.
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (time - timeOf(keys[mid]) >= EPS) low = mid + 1;
      else high = mid;
    }
    const key = keys[low];
    if (!key || Math.abs(timeOf(key) - time) >= EPS) throw new Error('Graph key no longer exists.');
    if (keys[low + 1] && Math.abs(timeOf(keys[low + 1]) - time) < EPS)
      throw new Error('Duplicate keys on the same timeline and time cannot be edited as one key.');
    return { target, path, key, time: timeOf(key) };
  }).filter(item => {
    const identity = JSON.stringify([item.path, item.time, item.target.kind === 'event' ? item.target.name : null]);
    if (seen.has(identity)) return false;
    seen.add(identity); return true;
  });
}

/** A selected X or Y channel copies its whole Spine timeline key, including the other axis and outgoing curve. */
export function copyGraphKeys(doc: SkeletonDoc, animationId: Id,
  selection: readonly GraphKeySelection[]): GraphKeyClipboard {
  const items = selectedItems(doc, animationId, selection);
  if (!items.length) return { items: [] };
  const first = Math.min(...items.map(item => item.time));
  return { items: items.map(item => ({ target: item.target, offset: item.time - first,
    key: copyKey(item.key) })) };
}

/** Delete all selected timeline keys in one immutable document change. */
export function deleteGraphKeys(doc: SkeletonDoc, animationId: Id,
  selection: readonly GraphKeySelection[]): SkeletonDoc {
  const items = selectedItems(doc, animationId, selection);
  if (!items.length) return doc;
  const { animation, index } = animationAt(doc, animationId);
  const groups = new Map<string, { path: string[]; keys: Raw[] }>();
  for (const item of items) {
    const id = JSON.stringify(item.path), group = groups.get(id) ?? { path: item.path, keys: [] };
    group.keys.push(item.key); groups.set(id, group);
  }
  let result: unknown = animation;
  for (const group of groups.values()) {
    const remaining = timelineAt(animation, group.path).filter(key => !group.keys.includes(key));
    result = remaining.length ? withPath(result, group.path, remaining) : withoutPath(result, group.path);
  }
  const animations = doc.animations.slice(); animations[index] = result as Animation;
  return { ...doc, animations };
}

/** Paste complete timeline keys at the current frame. Each mode is an atomic document edit. */
export function pasteGraphKeys(doc: SkeletonDoc, animationId: Id, clipboard: GraphKeyClipboard,
  atTime: number, mode: GraphPasteMode = 'merge'): { doc: SkeletonDoc; selection: GraphKeySelection[] } {
  if (!Number.isFinite(atTime) || atTime < 0) throw new Error('Paste time must be finite and nonnegative.');
  if (!Number.isFinite(doc.fps) || doc.fps <= 0) throw new Error('Frame rate must be positive and finite.');
  if (!clipboard.items.length) throw new Error('No graph keys have been copied.');
  if (!['merge', 'replace', 'insert'].includes(mode)) throw new Error('Unknown graph paste mode.');
  const { animation, index } = animationAt(doc, animationId);
  const anchor = Math.round(atTime * doc.fps) / doc.fps;
  const span = (Math.max(...clipboard.items.map(item => Math.round(item.offset * doc.fps))) + 1) / doc.fps;
  if (!Number.isFinite(anchor) || !Number.isFinite(span)) throw new Error('Pasted key time is outside the supported range.');
  const groups = new Map<string, { path: string[]; keys: Raw[]; pasted: Set<string> }>();
  const selection: GraphKeySelection[] = [];
  for (const item of clipboard.items) {
    if (!Number.isFinite(item.offset) || item.offset < 0) throw new Error('Copied key offset must be finite and nonnegative.');
    const path = pathFor(doc, item.target), id = JSON.stringify(path);
    const time = Math.round((anchor + item.offset) * doc.fps) / doc.fps;
    if (!Number.isFinite(time)) throw new Error('Pasted key time is outside the supported range.');
    const existing = atPath(animation, path);
    if (existing !== undefined && !Array.isArray(existing)) throw new Error('Graph timeline is invalid.');
    const original = existing ? timelineAt(animation, path) : [];
    const group = groups.get(id) ?? { path, pasted: new Set<string>(), keys: mode === 'insert'
      ? original.map(key => {
        if (timeOf(key) + EPS < anchor) return key;
        const shifted = timeOf(key) + span;
        if (!Number.isFinite(shifted)) throw new Error('Shifted key time is outside the supported range.');
        return { ...key, time: shifted };
      }) : original.slice() };
    const keyId = JSON.stringify([time, item.target.kind === 'event' ? item.target.name : null]);
    if (group.pasted.has(keyId)) throw new Error('Copied keys collide after frame snapping.');
    group.pasted.add(keyId);
    const collision = group.keys.findIndex(key => Math.abs(timeOf(key) - time) < EPS
      && (item.target.kind !== 'event' || key.name === item.target.name));
    if (collision >= 0) {
      if (mode !== 'replace') throw new Error('A key already exists at that frame.');
      group.keys.splice(collision, 1);
    }
    group.keys.push({ ...copyKey(item.key), time });
    groups.set(id, group);
    selection.push({ target: item.target, time });
  }
  let result: unknown = animation;
  for (const group of groups.values())
    result = withPath(result, group.path, group.keys.sort((a, b) => timeOf(a) - timeOf(b)));
  const animations = doc.animations.slice(); animations[index] = result as Animation;
  return { doc: { ...doc, animations }, selection };
}

type TimedKey = { original: Raw; key: Raw; selected: boolean; originalIndex: number };

/** Curves belong to the interval leaving a key. Moving a reversed interval to its
 * new left endpoint swaps both handles and reflects them about (0.5, 0.5). */
function takeOutgoingCurve(key: Raw, source: Raw, typed: boolean, mirror: boolean): Raw {
  const parsed = typed ? source.curve as Curve : parseCurveJson(source, 'selected keys');
  const result = { ...key };
  for (const field of ['curve', 'c2', 'c3', 'c4']) delete result[field];
  if (!mirror || parsed.type !== 'bezier') {
    for (const field of ['curve', 'c2', 'c3', 'c4'])
      if (Object.hasOwn(source, field)) result[field] = source[field];
    return result;
  }
  const reversed: Curve = { type: 'bezier', cx1: 1 - parsed.cx2, cy1: 1 - parsed.cy2,
    cx2: 1 - parsed.cx1, cy2: 1 - parsed.cy1 };
  if (typed) return { ...result, curve: reversed };
  if (Array.isArray(source.curve)) return { ...result, curve: [reversed.cx1, reversed.cy1, reversed.cx2, reversed.cy2] };
  return { ...result, ...curveToJson(reversed) };
}

function reverseSegmentCurves(keys: TimedKey[], target: TimelineTarget): void {
  if (target.kind === 'event' || target.kind === 'drawOrder' || target.kind === 'attachment') return;
  const typed = target.kind === 'slot' || target.kind === 'bone';
  for (let first = 0; first < keys.length; first++) {
    let last = first;
    // Sparse selections must not transplant a curve across an unselected key.
    while (last + 1 < keys.length && keys[last].selected && keys[last + 1].selected
      && keys[last].originalIndex === keys[last + 1].originalIndex + 1) {
      keys[last].key = takeOutgoingCurve(keys[last].key, keys[last + 1].original, typed, true);
      last++;
    }
    if (last > first) {
      keys[last].key = takeOutgoingCurve(keys[last].key, keys[first].original, typed, false);
      first = last;
    }
  }
}

function remapSelectedTimes(doc: SkeletonDoc, animationId: Id, items: ReturnType<typeof selectedItems>,
  mapTime: (time: number) => number, reverse: boolean) {
  const { animation, index } = animationAt(doc, animationId);
  const groups = new Map<string, { path: string[]; target: TimelineTarget; times: Map<Raw, number> }>();
  const selection: GraphKeySelection[] = [];
  for (const item of items) {
    const time = mapTime(item.time);
    if (!Number.isFinite(time) || time < 0) throw new Error('Key time is outside the supported range.');
    const id = JSON.stringify(item.path), group = groups.get(id) ?? { path: item.path, target: item.target, times: new Map() };
    group.times.set(item.key, time); groups.set(id, group);
    selection.push({ target: item.target, time, whole: true });
  }
  let result: unknown = animation;
  for (const group of groups.values()) {
    const source = timelineAt(animation, group.path).slice().sort((a, b) => timeOf(a) - timeOf(b));
    const keys = source.map((original, originalIndex): TimedKey => {
      const time = group.times.get(original);
      return { original, key: time === undefined || timeOf(original) === time ? original : { ...original, time },
        selected: time !== undefined, originalIndex };
    }).sort((a, b) => timeOf(a.key) - timeOf(b.key) || Number(a.selected) - Number(b.selected));
    const roundedOnExport = ['bone', 'slot', 'attachment', 'drawOrder'].includes(group.target.kind);
    const previous = new Map<unknown, TimedKey>();
    for (const entry of keys) {
      const name = group.target.kind === 'event' ? entry.key.name : null;
      const prior = previous.get(name);
      if (prior && (prior.key !== prior.original || entry.key !== entry.original)) {
        const a = timeOf(prior.key), b = timeOf(entry.key);
        if (b - a < EPS || (roundedOnExport && roundNum(a) === roundNum(b)))
          throw new Error('A key already exists at that frame. Choose a wider or different range.');
      }
      previous.set(name, entry);
    }
    if (reverse) reverseSegmentCurves(keys, group.target);
    result = withPath(result, group.path, keys.map(entry => entry.key));
  }
  const animations = doc.animations.slice(); animations[index] = result as Animation;
  return { doc: { ...doc, animations }, selection };
}

/** Move all selected keys by one shared offset, preserving imported subframes. */
export function moveTimelineKeys(doc: SkeletonDoc, animationId: Id, selection: readonly GraphKeySelection[],
  deltaFrames: number): { doc: SkeletonDoc; selection: GraphKeySelection[] } {
  if (!Number.isInteger(deltaFrames) || !Number.isFinite(doc.fps) || doc.fps <= 0) throw new Error('Move keys by a whole number of frames.');
  const items = selectedItems(doc, animationId, selection);
  if (!items.length || deltaFrames === 0) return { doc, selection: [...selection] };
  const first = items.reduce((min, item) => Math.min(min, item.time), Infinity);
  const delta = Math.max(-first, deltaFrames / doc.fps);
  if (!delta) return { doc, selection: [...selection] };
  return remapSelectedTimes(doc, animationId, items, time => Math.max(0, time + delta), false);
}

/** Affine time mapping between the earliest/latest selected instants and their new
 * endpoints. Only the handles snap in the editor; intermediate subframes stay intact. */
export function retimeTimelineKeys(doc: SkeletonDoc, animationId: Id, selection: readonly GraphKeySelection[],
  operation: TimelineRetime): { doc: SkeletonDoc; selection: GraphKeySelection[] } {
  if (!Number.isFinite(doc.fps) || doc.fps <= 0) throw new Error('Frame rate must be positive and finite.');
  const items = selectedItems(doc, animationId, selection);
  const first = items.reduce((min, item) => Math.min(min, item.time), Infinity);
  const last = items.reduce((max, item) => Math.max(max, item.time), -Infinity);
  if (!(last > first)) throw new Error('Select keys at two different times.');
  let start = last, end = first;
  if (operation.kind === 'stretch') {
    const { durationFrames, anchorFrame } = operation;
    if (!Number.isFinite(durationFrames) || durationFrames === 0) throw new Error('The new range must have a nonzero duration.');
    const pinEnd = operation.anchor === 'end';
    const anchor = anchorFrame === undefined ? (pinEnd ? last : first) : anchorFrame / doc.fps;
    start = pinEnd ? anchor - durationFrames / doc.fps : anchor;
    end = pinEnd ? anchor : anchor + durationFrames / doc.fps;
    // An anchor and duration calculated from an imported subframe can differ by a few ULPs.
    const zeroTolerance = Number.EPSILON * Math.max(1, Math.abs(anchor), Math.abs(durationFrames / doc.fps)) * 2;
    if (start < 0 && start >= -zeroTolerance) start = 0;
    if (end < 0 && end >= -zeroTolerance) end = 0;
  }
  if (![start, end].every(Number.isFinite) || start < 0 || end < 0) throw new Error('The key range must stay at or after frame 0.');
  if (start === end) throw new Error('The new range must have a nonzero duration.');
  const unchanged = (a: number, b: number) => Math.abs(a - b) <= Number.EPSILON * Math.max(1, Math.abs(a), Math.abs(b));
  if (start < end && unchanged(start, first) && unchanged(end, last)) return { doc, selection: [...selection] };
  const mapTime = (time: number) => time === first ? start : time === last ? end
    : start + ((time - first) / (last - first)) * (end - start);
  return remapSelectedTimes(doc, animationId, items, mapTime, start > end);
}
