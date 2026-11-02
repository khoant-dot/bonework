import type { Id } from './ids';
import type { Animation, SkeletonDoc } from './model';

export interface EventValues { int: number; float: number; string: string; audio?: string; volume?: number; balance?: number }
type Raw = Record<string, unknown>;
const record = (value: unknown): value is Raw => value !== null && typeof value === 'object' && !Array.isArray(value);
const finite = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const own = (value: unknown, name: string) => record(value) && Object.hasOwn(value, name) ? value[name] : undefined;

function validateValues(patch: Partial<EventValues>): void {
  if (patch.int !== undefined && (!Number.isInteger(patch.int) || patch.int < -2147483648 || patch.int > 2147483647)) throw new Error('Event int must be a 32-bit integer.');
  for (const key of ['float', 'volume', 'balance'] as const) if (patch[key] !== undefined && !Number.isFinite(patch[key])) throw new Error(`Event ${key} must be finite.`);
  if (patch.string !== undefined && typeof patch.string !== 'string') throw new Error('Event string must be text.');
  if (patch.audio !== undefined && typeof patch.audio !== 'string') throw new Error('Event audio must be a path.');
}

export function eventDefinitions(doc: SkeletonDoc): { name: string; values: EventValues }[] {
  return Object.entries(doc.extras.events ?? {}).map(([name, raw]) => ({ name, values: {
    int: finite(record(raw) ? raw.int : undefined, 0), float: finite(record(raw) ? raw.float : undefined, 0),
    string: record(raw) && typeof raw.string === 'string' ? raw.string : '',
    ...(record(raw) && typeof raw.audio === 'string' ? { audio: raw.audio } : {}),
    ...(record(raw) && typeof raw.volume === 'number' ? { volume: raw.volume } : {}),
    ...(record(raw) && typeof raw.balance === 'number' ? { balance: raw.balance } : {}),
  } }));
}

export function eventKeys(anim: Animation | null): (Raw & { time: number; name: string })[] {
  return Array.isArray(anim?.preserved.events) ? anim!.preserved.events.filter((raw): raw is Raw & { time: number; name: string } =>
    record(raw) && typeof raw.time === 'number' && Number.isFinite(raw.time) && typeof raw.name === 'string')
    .slice().sort((a, b) => a.time - b.time) : [];
}

export function addEvent(doc: SkeletonDoc): { doc: SkeletonDoc; name: string } {
  const defs = doc.extras.events ?? {};
  let name = 'event', n = 2;
  while (Object.hasOwn(defs, name)) name = `event${n++}`;
  return { name, doc: { ...doc, extras: { ...doc.extras, events: Object.fromEntries([...Object.entries(defs),
    [name, { int: 0, float: 0, string: '' }]]) } } };
}

export function changeEvent(doc: SkeletonDoc, name: string, patch: Partial<EventValues>): SkeletonDoc {
  const defs = doc.extras.events ?? {};
  if (!Object.hasOwn(defs, name)) throw new Error('Event no longer exists.');
  validateValues(patch);
  const before = own(defs, name);
  const updated = { ...(record(before) ? before : {}), ...patch };
  return { ...doc, extras: { ...doc.extras, events: Object.fromEntries([...Object.entries(defs).filter(([key]) => key !== name), [name, updated]]) } };
}

export function removeEvent(doc: SkeletonDoc, name: string): SkeletonDoc {
  if (!Object.hasOwn(doc.extras.events ?? {}, name)) return doc;
  const events = Object.fromEntries(Object.entries(doc.extras.events ?? {}).filter(([key]) => key !== name));
  const animations = doc.animations.map(anim => ({ ...anim, preserved: { ...anim.preserved,
    events: eventKeys(anim).filter(key => key.name !== name) } }));
  return { ...doc, extras: { ...doc.extras, events }, animations };
}

export function setEventKey(doc: SkeletonDoc, animId: Id, name: string, time: number,
  patch: Partial<EventValues> = {}): SkeletonDoc {
  if (!Object.hasOwn(doc.extras.events ?? {}, name)) throw new Error('Event no longer exists.');
  if (!Number.isFinite(time) || time < 0) throw new Error('Invalid event key time.');
  validateValues(patch);
  const index = doc.animations.findIndex(anim => anim.id === animId);
  if (index < 0) throw new Error('Animation no longer exists.');
  const anim = doc.animations[index];
  const keys = eventKeys(anim);
  const existing = keys.find(key => key.time === time && key.name === name);
  const updated = { ...(existing ?? {}), ...patch, time, name };
  const nextKeys = [...keys.filter(key => key.time !== time || key.name !== name), updated].sort((a, b) => a.time - b.time);
  const animations = doc.animations.slice();
  animations[index] = { ...anim, preserved: { ...anim.preserved, events: nextKeys } };
  return { ...doc, animations };
}

export function removeEventKey(doc: SkeletonDoc, animId: Id, name: string, time: number): SkeletonDoc {
  return { ...doc, animations: doc.animations.map(anim => anim.id === animId ? { ...anim,
    preserved: { ...anim.preserved, events: eventKeys(anim).filter(key => key.time !== time || key.name !== name) } } : anim) };
}
