import type { Id } from './ids';
import type { Attachment, Skin, SkeletonDoc } from './model';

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
// NUL cannot appear in a slot id, so slotId + NUL + key is unambiguous.
const SEP = String.fromCharCode(0);
const entryKey = (slotId: Id, key: string): string => slotId + SEP + key;

const skinCache = new WeakMap<Skin, Map<string, Attachment>>();

function entriesOf(skin: Skin): Map<string, Attachment> {
  let map = skinCache.get(skin);
  if (map === undefined) {
    map = new Map();
    for (const e of skin.entries) {
      const k = entryKey(e.slotId, e.key);
      if (!map.has(k)) map.set(k, e.attachment);
    }
    skinCache.set(skin, map);
  }
  return map;
}

/** The attachment under `key` in `slotId`, looked up in `skin` first and then in the default skin (skins[0]). */
export function findAttachment(doc: SkeletonDoc, skin: Skin, slotId: Id, key: string): Attachment | null {
  const k = entryKey(slotId, key);
  const found = entriesOf(skin).get(k);
  if (found !== undefined) return found;
  const base = doc.skins[0];
  if (base === undefined || base === skin) return null;
  return entriesOf(base).get(k) ?? null;
}
