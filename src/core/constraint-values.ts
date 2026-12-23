import { curvePercent } from './curve';
import { parseCurveJson } from '../io/spine-json/curves';
import type { Id } from './ids';
import type { Animation, SkeletonDoc, Skin } from './model';

export type Raw = Record<string, unknown>;
export const record = (value: unknown): value is Raw => value !== null && typeof value === 'object' && !Array.isArray(value);
export const finite = (value: unknown, fallback: number): number => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
export const own = (value: unknown, key: string): unknown => record(value) && Object.hasOwn(value, key) ? value[key] : undefined;

export function skinAllowsConstraint(skin: Skin | null, section: 'ik' | 'transform' | 'path', name: string,
  required: boolean): boolean {
  if (!required) return true;
  const names = own(skin?.preserved, section);
  return Array.isArray(names) && names.includes(name);
}

export function withoutSkinConstraint(doc: SkeletonDoc, section: 'ik' | 'transform' | 'path', name: string): Skin[] {
  return doc.skins.map(skin => {
    const listed = own(skin.preserved, section);
    return Array.isArray(listed) ? { ...skin, preserved: { ...skin.preserved,
      [section]: listed.filter(value => value !== name) } } : skin;
  });
}

/** Names of the bones in the order of the skeleton, parents first: the order in which a constraint walks along a chain. */
export function constraintBoneNames(doc: SkeletonDoc, boneIds: readonly Id[]): string[] {
  if (!boneIds.length || boneIds.some(id => !doc.bones.some(bone => bone.id === id))) throw new Error('A constraint needs at least one bone.');
  return doc.bones.filter(bone => boneIds.includes(bone.id)).map(bone => bone.name);
}

export function constraintTimeline(anim: Animation | null, section: string, name: string, channel?: string): Raw[] {
  const data = own(own(anim?.preserved, section), name);
  const raw = channel ? own(data, channel) : data;
  return Array.isArray(raw) ? raw.filter(record).slice().sort((a, b) => finite(a.time, 0) - finite(b.time, 0)) : [];
}

export function hasConstraintKeyAt(anim: Animation | null, section: string, name: string, time: number, channel?: string): boolean {
  return constraintTimeline(anim, section, name, channel).some(key => finite(key.time, 0) <= time);
}

export function sampleConstraintValues(keys: Raw[], time: number, setup: Raw, fields: readonly string[]): Raw {
  let left = -1;
  for (let i = 0; i < keys.length; i++) if (finite(keys[i].time, 0) <= time) left = i;
  if (left < 0) return { ...setup };
  const current = keys[left];
  const result: Raw = { ...setup };
  let percent = 0;
  const next = keys[left + 1];
  if (next && finite(next.time, 0) > finite(current.time, 0)) {
    percent = (time - finite(current.time, 0)) / (finite(next.time, 0) - finite(current.time, 0));
    try { percent = curvePercent(parseCurveJson(current, 'constraint timeline'), percent); }
    catch { /* Preserve malformed curves; preview linearly. */ }
  }
  for (const field of fields) {
    const a = finite(current[field], 1);
    result[field] = next ? a + (finite(next[field], 1) - a) * percent : a;
  }
  return result;
}
