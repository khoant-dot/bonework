import type { SkeletonDoc } from '../core/model';

type Json = Record<string, unknown>;

function isJsonObject(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** The own property `key` of `o`; the kept data comes from a file, so a name like "constructor" must not reach the prototype. */
function own(o: Json, key: string): unknown {
  return Object.hasOwn(o, key) ? o[key] : undefined;
}

function addNames(into: Set<string>, list: unknown): void {
  if (!Array.isArray(list)) return;
  for (const name of list) if (typeof name === 'string') into.add(name);
}

/**
 * The names of the bones and slots that data Bonework keeps verbatim refers to. Nothing in the editor knows about
 * that data, so these are the bones and slots it must not delete or rename.
 *
 * Bones: `bones[]` and `target` of IK and transform constraints, `bones[]` of path constraints, `bones` of a skin.
 * Slots: `target` of path constraints, and the slot names inside the `deform` section of an animation
 * (`deform[skin][slot]`).
 */
export function collectPreservedRefs(doc: SkeletonDoc): { bones: Set<string>; slots: Set<string> } {
  const bones = new Set<string>();
  const slots = new Set<string>();
  for (const list of [doc.extras.ik, doc.extras.transform]) {
    for (const c of list ?? []) {
      if (!isJsonObject(c)) continue;
      addNames(bones, own(c, 'bones'));
      const target = own(c, 'target');
      if (typeof target === 'string') bones.add(target);
    }
  }
  for (const c of doc.extras.path ?? []) {
    if (!isJsonObject(c)) continue;
    addNames(bones, own(c, 'bones'));
    const target = own(c, 'target');
    if (typeof target === 'string') slots.add(target);
  }
  for (const skin of doc.skins) addNames(bones, own(skin.preserved, 'bones'));
  for (const anim of doc.animations) {
    const deform = own(anim.preserved, 'deform');
    if (!isJsonObject(deform)) continue;
    for (const bySlot of Object.values(deform)) {
      if (isJsonObject(bySlot)) for (const slot of Object.keys(bySlot)) slots.add(slot);
    }
  }
  return { bones, slots };
}
