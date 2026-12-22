import type { Id } from './ids';
import type { SkeletonDoc } from './model';
import { withoutSkinConstraint } from './constraint-values';
import { nextConstraintOrder } from './constraint-order';
import { addBoneFromDrag } from './edit-bones';

type Raw = Record<string, unknown>;
const record = (v: unknown): v is Raw => v !== null && typeof v === 'object' && !Array.isArray(v);

export function addIkConstraint(doc: SkeletonDoc, boneIds: Id[], targetId: Id): SkeletonDoc {
  if (boneIds.length < 1 || boneIds.length > 2 || new Set(boneIds).size !== boneIds.length) throw new Error('IK needs one or two distinct bones.');
  const bones = boneIds.map(id => doc.bones.find(b => b.id === id));
  const target = doc.bones.find(b => b.id === targetId);
  if (bones.some(b => !b) || !target) throw new Error('Choose existing bones and target.');
  if (bones.length === 2 && bones[1]!.parentId !== bones[0]!.id) throw new Error('The second IK bone must be a direct child.');
  for (const bone of bones) {
    let current: typeof target | undefined = target;
    while (current) {
      if (current.id === bone!.id) throw new Error('The IK target cannot be inside the constrained chain.');
      const parentId: Id | null = current.parentId;
      current = doc.bones.find(b => b.id === parentId);
    }
  }
  const names = new Set((doc.extras.ik ?? []).filter(record).map(v => v.name));
  let name = 'ik', n = 2;
  while (names.has(name)) name = `ik${n++}`;
  const raw = { name, order: nextConstraintOrder(doc), bones: bones.map(b => b!.name), target: target.name,
    mix: 1, bendPositive: true };
  return { ...doc, extras: { ...doc.extras, ik: [...(doc.extras.ik ?? []), raw] } };
}

/**
 * IK onto empty space, as in Spine: a new bone at the world point `at`, under the root, becomes the target.
 * It gets the name of the last bone of the chain with "-target".
 */
export function addIkConstraintAt(doc: SkeletonDoc, boneIds: Id[], at: readonly [number, number]): { doc: SkeletonDoc; targetId: Id } {
  const tip = doc.bones.find(b => b.id === boneIds.at(-1)), root = doc.bones[0];
  if (!tip || !root) throw new Error('Choose existing bones and target.');
  const made = addBoneFromDrag(doc, root.id, at, at);
  const taken = new Set(doc.bones.map(b => b.name));
  let name = `${tip.name}-target`, n = 2;
  while (taken.has(name)) name = `${tip.name}-target${n++}`;
  const named = { ...made.doc, bones: made.doc.bones.map(b => b.id === made.bone.id ? { ...b, name } : b) };
  return { doc: addIkConstraint(named, boneIds, made.bone.id), targetId: made.bone.id };
}

export function changeIkConstraint(doc: SkeletonDoc, name: string, patch: {
  mix?: number; bendPositive?: boolean; targetId?: Id; compress?: boolean; stretch?: boolean;
  uniform?: boolean; softness?: number;
}): SkeletonDoc {
  const index = (doc.extras.ik ?? []).findIndex(v => record(v) && v.name === name);
  if (index < 0) throw new Error('IK constraint no longer exists.');
  if (patch.mix !== undefined && (!Number.isFinite(patch.mix) || patch.mix < 0 || patch.mix > 1)) throw new Error('IK mix must be between 0 and 1.');
  if (patch.softness !== undefined && (!Number.isFinite(patch.softness) || patch.softness < 0)) throw new Error('IK softness must be nonnegative.');
  const target = patch.targetId === undefined ? undefined : doc.bones.find(b => b.id === patch.targetId);
  if (patch.targetId !== undefined && !target) throw new Error('IK target no longer exists.');
  const values = doc.extras.ik!.slice();
  const raw = values[index] as Raw;
  const boneNames = Array.isArray(raw.bones) ? raw.bones : [];
  if (target && boneNames.some(name => {
    const bone = doc.bones.find(b => b.name === name);
    let current: typeof target | undefined = target;
    while (current) {
      if (current.id === bone?.id) return true;
      const parentId: Id | null = current.parentId;
      current = doc.bones.find(b => b.id === parentId);
    }
    return false;
  })) throw new Error('The IK target cannot be inside the constrained chain.');
  values[index] = { ...raw, ...Object.fromEntries(Object.entries(patch).filter(([key]) => key !== 'targetId')),
    ...(target ? { target: target.name } : {}) };
  return { ...doc, extras: { ...doc.extras, ik: values } };
}

export function removeIkConstraint(doc: SkeletonDoc, name: string): SkeletonDoc {
  const values = (doc.extras.ik ?? []).filter(v => !record(v) || v.name !== name);
  if (values.length === (doc.extras.ik ?? []).length) return doc;
  const animations = doc.animations.map(anim => {
    const existing = record(anim.preserved.ik) ? anim.preserved.ik : {};
    const ik = Object.fromEntries(Object.entries(existing).filter(([key]) => key !== name));
    return { ...anim, preserved: { ...anim.preserved, ik } };
  });
  return { ...doc, extras: { ...doc.extras, ik: values }, animations, skins: withoutSkinConstraint(doc, 'ik', name) };
}

export function setIkMixKey(doc: SkeletonDoc, animId: Id, name: string, time: number, mix: number, bendPositive: boolean): SkeletonDoc {
  return setIkKey(doc, animId, name, time, { mix, bendPositive });
}

export function setIkKey(doc: SkeletonDoc, animId: Id, name: string, time: number, patch: {
  mix?: number; bendPositive?: boolean; softness?: number; compress?: boolean; stretch?: boolean;
}): SkeletonDoc {
  if (!Number.isFinite(time) || time < 0 || (patch.mix !== undefined && (!Number.isFinite(patch.mix) || patch.mix < 0 || patch.mix > 1))
    || (patch.softness !== undefined && (!Number.isFinite(patch.softness) || patch.softness < 0))) throw new Error('Invalid IK key.');
  for (const field of ['bendPositive', 'compress', 'stretch'] as const) if (patch[field] !== undefined && typeof patch[field] !== 'boolean') throw new Error(`Invalid IK ${field}.`);
  if (!(doc.extras.ik ?? []).some(v => record(v) && v.name === name)) throw new Error('IK constraint no longer exists.');
  return editKeys(doc, animId, name, keys => [...keys.filter(k => k.time !== time),
    { ...(keys.find(k => k.time === time) ?? {}), time, ...patch }]
    .sort((a, b) => Number(a.time) - Number(b.time)));
}

export function removeIkMixKey(doc: SkeletonDoc, animId: Id, name: string, time: number): SkeletonDoc {
  return editKeys(doc, animId, name, keys => keys.filter(k => k.time !== time));
}

function editKeys(doc: SkeletonDoc, animId: Id, name: string, fn: (keys: Raw[]) => Raw[]): SkeletonDoc {
  const index = doc.animations.findIndex(a => a.id === animId);
  if (index < 0) throw new Error('Animation no longer exists.');
  const animations = doc.animations.slice();
  const anim = animations[index];
  const existing = record(anim.preserved.ik) ? anim.preserved.ik : {};
  const keys = Array.isArray(existing[name]) ? (existing[name] as unknown[]).filter(record) : [];
  const ik = Object.fromEntries([...Object.entries(existing).filter(([key]) => key !== name), [name, fn(keys)]]);
  animations[index] = { ...anim, preserved: { ...anim.preserved, ik } };
  return { ...doc, animations };
}
