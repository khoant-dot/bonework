import { newId, type Id } from './ids';
import type { Animation, SkeletonDoc } from './model';

function animationIndex(doc: SkeletonDoc, id: Id): number {
  const index = doc.animations.findIndex(animation => animation.id === id);
  if (index < 0) throw new Error('Animation no longer exists.');
  return index;
}

function checkedName(animations: readonly Animation[], name: string, exceptId?: Id): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Animation name cannot be empty.');
  if (animations.some(animation => animation.id !== exceptId && animation.name === trimmed)) {
    throw new Error(`An animation named "${trimmed}" already exists.`);
  }
  return trimmed;
}

/** Copy every plain-data timeline, including channels preserved for Spine export. */
function copyData<T>(value: T): T {
  if (Array.isArray(value)) return value.map(copyData) as T;
  if (typeof value !== 'object' || value === null) return value;
  // Attachment and constraint names such as "__proto__" must remain own properties.
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, copyData(child)])) as T;
}

export function suggestAnimationCopyName(animations: readonly Animation[], sourceName: string): string {
  const names = new Set(animations.map(animation => animation.name));
  const base = `${sourceName.trim() || 'animation'} copy`;
  let name = base, suffix = 2;
  while (names.has(name)) name = `${base} ${suffix++}`;
  return name;
}

export function renameAnimation(doc: SkeletonDoc, id: Id, name: string): SkeletonDoc {
  const index = animationIndex(doc, id);
  const trimmed = checkedName(doc.animations, name, id);
  if (doc.animations[index].name === trimmed) return doc;
  const animations = doc.animations.slice();
  animations[index] = { ...animations[index], name: trimmed };
  return { ...doc, animations };
}

/** Append an independent copy. Bone and slot IDs still refer to the same skeleton. */
export function duplicateAnimation(doc: SkeletonDoc, id: Id, name?: string): SkeletonDoc {
  const source = doc.animations[animationIndex(doc, id)];
  const nextName = checkedName(doc.animations, name ?? suggestAnimationCopyName(doc.animations, source.name));
  let nextId = newId('a');
  while (doc.animations.some(animation => animation.id === nextId)) nextId = newId('a');
  const copy = { ...copyData(source), id: nextId, name: nextName };
  return { ...doc, animations: [...doc.animations, copy] };
}

export function removeAnimation(doc: SkeletonDoc, id: Id): SkeletonDoc {
  const index = animationIndex(doc, id);
  return { ...doc, animations: doc.animations.filter((_, i) => i !== index) };
}
