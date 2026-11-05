import type { Id } from './ids';
import type { SkeletonDoc } from './model';

/** One attachment key of a slot (a Spine skin placeholder) and the skins that define it. */
export interface SkinPlaceholder { key: string; skinIds: Id[] }

/** Every key the slot has in any skin, default-skin keys first, then in the order other skins add them. */
export function slotSkinPlaceholders(doc: SkeletonDoc, slotId: Id): SkinPlaceholder[] {
  const byKey = new Map<string, Id[]>();
  for (const skin of doc.skins) for (const entry of skin.entries) {
    if (entry.slotId !== slotId) continue;
    const ids = byKey.get(entry.key) ?? [];
    if (!ids.includes(skin.id)) ids.push(skin.id);
    byKey.set(entry.key, ids);
  }
  return [...byKey].map(([key, skinIds]) => ({ key, skinIds }));
}

/** Copy one skin's attachment under `key` into another skin, so that skin can change it on its own. */
export function copyAttachmentToSkin(doc: SkeletonDoc, fromSkinId: Id, toSkinId: Id, slotId: Id, key: string): SkeletonDoc {
  if (fromSkinId === toSkinId) throw new Error('Choose a different skin to copy into.');
  const from = doc.skins.find(skin => skin.id === fromSkinId), toIndex = doc.skins.findIndex(skin => skin.id === toSkinId);
  if (!from || toIndex < 0) throw new Error('Skin no longer exists.');
  const entry = from.entries.find(item => item.slotId === slotId && item.key === key);
  if (!entry) throw new Error('Attachment no longer exists.');
  const to = doc.skins[toIndex];
  if (to.entries.some(item => item.slotId === slotId && item.key === key)) throw new Error(`Skin "${to.name}" already has "${key}".`);
  const skins = doc.skins.slice();
  skins[toIndex] = { ...to, entries: [...to.entries, { slotId, key, attachment: JSON.parse(JSON.stringify(entry.attachment)) }] };
  return { ...doc, skins };
}
