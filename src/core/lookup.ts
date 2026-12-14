import type { Id } from './ids';
import type { Attachment, Skin, SkinEntry, SkeletonDoc } from './model';

export interface DocIndex {
  boneIndex: Map<Id, number>; slotIndex: Map<Id, number>;
  /** For each bone, the array index of its parent; -1 for a root (or a parent id that is not in the doc). */
  parentIndex: Int32Array;
  boneByName: Map<string, number>; slotByName: Map<string, number>; skinByName: Map<string, number>;
}

/** Maps `key(item)` to the item's array index. The first item wins when keys repeat, like `Array.find`. */
function indexBy<T>(items: readonly T[], key: (item: T) => string): Map<string, number> {
  const map = new Map<string, number>();
  items.forEach((item, i) => {
    const k = key(item);
    if (!map.has(k)) map.set(k, i);
  });
  return map;
}

function buildIndex(doc: SkeletonDoc): DocIndex {
  const boneIndex = indexBy(doc.bones, b => b.id);
  const parentIndex = new Int32Array(doc.bones.length);
  doc.bones.forEach((b, i) => { parentIndex[i] = b.parentId === null ? -1 : (boneIndex.get(b.parentId) ?? -1); });
  return {
    boneIndex,
    slotIndex: indexBy(doc.slots, s => s.id),
    parentIndex,
    boneByName: indexBy(doc.bones, b => b.name),
    slotByName: indexBy(doc.slots, s => s.name),
    skinByName: indexBy(doc.skins, k => k.name),
  };
}

const indexCache = new WeakMap<SkeletonDoc, DocIndex>();

/** Lookup tables for a doc, built once per doc object. Docs are immutable once handed to core functions. */
export function getIndex(doc: SkeletonDoc): DocIndex {
  let ix = indexCache.get(doc);
  if (ix === undefined) {
    ix = buildIndex(doc);
    indexCache.set(doc, ix);
  }
  return ix;
}

// Attachment keys are user text ("__proto__", "constructor", ...), so they only ever go through a Map.
const skinCache = new WeakMap<Skin, Map<Id, Map<string, SkinEntry>>>();

function slotEntries(skin: Skin, slotId: Id): Map<string, SkinEntry> | undefined {
  let slots = skinCache.get(skin);
  if (!slots) {
    slots = new Map();
    for (const entry of skin.entries) {
      let keys = slots.get(entry.slotId);
      if (!keys) {
        keys = new Map();
        slots.set(entry.slotId, keys);
      }
      if (!keys.has(entry.key)) keys.set(entry.key, entry);
    }
    skinCache.set(skin, slots);
  }
  return slots.get(slotId);
}

/** The entry defined by this skin, without the default skin fallback. */
export function ownSkinEntry(skin: Skin, slotId: Id, key: string): SkinEntry | undefined {
  return slotEntries(skin, slotId)?.get(key);
}

/** Enumerate the placeholders on one slot without rescanning the entire skin for each tree row. */
export function ownSlotEntries(skin: Skin, slotId: Id): Iterable<SkinEntry> {
  return slotEntries(skin, slotId)?.values() ?? [];
}

/** The attachment under `key` in `slotId`, looked up in `skin` first and then in the default skin (skins[0]). */
export function findAttachment(doc: SkeletonDoc, skin: Skin, slotId: Id, key: string): Attachment | null {
  const found = ownSkinEntry(skin, slotId, key);
  if (found !== undefined) return found.attachment;
  const base = doc.skins[0];
  if (base === undefined || base === skin) return null;
  return ownSkinEntry(base, slotId, key)?.attachment ?? null;
}
