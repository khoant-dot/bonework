import { record, type Raw } from './constraint-values';
import type { GraphTarget } from './graph-tracks';
import type { Animation, SkeletonDoc } from './model';
import type { Id } from './ids';

export interface GraphKeySelection { target: GraphTarget; time: number }
export interface GraphKeyClipboard {
  items: { target: GraphTarget; offset: number; key: Raw }[];
}
export type GraphPasteMode = 'merge' | 'replace' | 'insert';

const EPS = 1e-8;
const timeOf = (key: Raw): number => key.time === undefined ? 0 : key.time as number;
const copyKey = (key: Raw): Raw => JSON.parse(JSON.stringify(key)) as Raw;

function animationAt(doc: SkeletonDoc, id: Id): { animation: Animation; index: number } {
  const index = doc.animations.findIndex(animation => animation.id === id);
  if (index < 0) throw new Error('Animation no longer exists.');
  return { animation: doc.animations[index], index };
}

function pathFor(doc: SkeletonDoc, target: GraphTarget): string[] {
  if (target.kind === 'bone') {
    if (!doc.bones.some(bone => bone.id === target.boneId)) throw new Error('Bone no longer exists.');
    return ['bones', target.boneId, target.channel];
  }
  if (target.kind === 'slot') {
    if (!doc.slots.some(slot => slot.id === target.slotId)) throw new Error('Slot no longer exists.');
    return ['slots', target.slotId, 'color'];
  }
  if (target.kind === 'deform') {
    const slot = doc.slots.find(item => item.id === target.slotId);
    if (!slot || !doc.skins.some(skin => skin.name === target.skinName)) throw new Error('Deform target no longer exists.');
    return ['preserved', 'deform', target.skinName, slot.name, target.attachment];
  }
  return target.kind === 'path' ? ['preserved', 'path', target.name, target.channel]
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
  return selection.map(({ target, time }) => {
    if (!Number.isFinite(time) || time < 0) throw new Error('Key time must be finite and nonnegative.');
    const path = pathFor(doc, target), keys = timelineAt(animation, path);
    const key = keys.find(candidate => Math.abs(timeOf(candidate) - time) < EPS);
    if (!key) throw new Error('Graph key no longer exists.');
    return { target, path, key, time: timeOf(key) };
  }).filter(item => {
    const identity = JSON.stringify([item.path, item.time]);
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
  const groups = new Map<string, { path: string[]; times: number[] }>();
  for (const item of items) {
    const id = JSON.stringify(item.path), group = groups.get(id) ?? { path: item.path, times: [] };
    group.times.push(item.time); groups.set(id, group);
  }
  let result: unknown = animation;
  for (const group of groups.values()) {
    const remaining = timelineAt(animation, group.path).filter(key =>
      !group.times.some(time => Math.abs(timeOf(key) - time) < EPS));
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
  const groups = new Map<string, { path: string[]; keys: Raw[]; pasted: Set<number> }>();
  const selection: GraphKeySelection[] = [];
  for (const item of clipboard.items) {
    if (!Number.isFinite(item.offset) || item.offset < 0) throw new Error('Copied key offset must be finite and nonnegative.');
    const path = pathFor(doc, item.target), id = JSON.stringify(path);
    const time = Math.round((anchor + item.offset) * doc.fps) / doc.fps;
    if (!Number.isFinite(time)) throw new Error('Pasted key time is outside the supported range.');
    const existing = atPath(animation, path);
    if (existing !== undefined && !Array.isArray(existing)) throw new Error('Graph timeline is invalid.');
    const original = existing ? timelineAt(animation, path) : [];
    const group = groups.get(id) ?? { path, pasted: new Set<number>(), keys: mode === 'insert'
      ? original.map(key => {
        if (timeOf(key) + EPS < anchor) return key;
        const shifted = timeOf(key) + span;
        if (!Number.isFinite(shifted)) throw new Error('Shifted key time is outside the supported range.');
        return { ...key, time: shifted };
      }) : original.slice() };
    if (group.pasted.has(time)) throw new Error('Copied keys collide after frame snapping.');
    group.pasted.add(time);
    const collision = group.keys.findIndex(key => Math.abs(timeOf(key) - time) < EPS);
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
