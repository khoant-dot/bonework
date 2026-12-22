/**
 * What a Spine project knows and its JSON does not say: the Export switch and the bones meshes are bound to.
 * The document keeps both in `extras`, by id, so they are still right after a rename.
 */
import type { Id } from './ids';
import type { AttachmentRef, PreservedData, SkeletonDoc } from './model';

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const DEFORM_CHANNELS = ['deform', 'ffd'];

/** `extras` after the attachment `from` of a slot got the key `to` in every skin. */
export function renameAttachmentRefs(extras: PreservedData, slotId: Id, from: string, to: string): PreservedData {
  const moved = <T extends AttachmentRef>(list: readonly T[]): T[] =>
    list.map(item => item.slotId === slotId && item.key === from ? { ...item, key: to } : item);
  const touches = (list: readonly AttachmentRef[] | undefined): boolean =>
    (list ?? []).some(item => item.slotId === slotId && item.key === from);
  if (!touches(extras.notExported?.attachments) && !touches(extras.bindings)) return extras;
  return {
    ...extras,
    ...(extras.notExported ? { notExported: { ...extras.notExported, attachments: moved(extras.notExported.attachments) } } : {}),
    ...(extras.bindings ? { bindings: moved(extras.bindings) } : {}),
  };
}

/**
 * The document as an export shows it: without the skins, animations and attachments that have Export switched off
 * in Spine. A slot loses a setup attachment that is no longer in any skin, and animations lose the deform keys of
 * what is gone, as a runtime cannot load keys for an attachment it does not have.
 */
export function withoutNotExported(doc: SkeletonDoc): SkeletonDoc {
  const hidden = doc.extras.notExported;
  if (!hidden) return doc;
  const skinIds = new Set(hidden.skins), animationIds = new Set(hidden.animations);
  const attachments = new Set(hidden.attachments.map(item => `${item.skinId}\0${item.slotId}\0${item.key}`));
  const slotNames = new Map(doc.slots.map(slot => [slot.id, slot.name]));
  const goneSkins = new Set<string>(), goneDeform = new Set<string>(), goneKeys = new Set<string>();
  const skins = doc.skins.flatMap(skin => {
    if (skinIds.has(skin.id)) {
      goneSkins.add(skin.name);
      for (const entry of skin.entries) goneKeys.add(`${entry.slotId}\0${entry.key}`);
      return [];
    }
    const entries = skin.entries.filter(entry => {
      if (!attachments.has(`${skin.id}\0${entry.slotId}\0${entry.key}`)) return true;
      goneKeys.add(`${entry.slotId}\0${entry.key}`);
      goneDeform.add(`${skin.name}\0${slotNames.get(entry.slotId)}\0${entry.key}`);
      return false;
    });
    return [entries.length === skin.entries.length ? skin : { ...skin, entries }];
  });
  if (goneKeys.size === 0 && goneSkins.size === 0 && !doc.animations.some(animation => animationIds.has(animation.id))) return doc;
  for (const skin of skins) for (const entry of skin.entries) goneKeys.delete(`${entry.slotId}\0${entry.key}`);
  const slots = doc.slots.map(slot =>
    slot.attachmentName !== null && goneKeys.has(`${slot.id}\0${slot.attachmentName}`) ? { ...slot, attachmentName: null } : slot);
  const animations = doc.animations.filter(animation => !animationIds.has(animation.id)).map(animation => {
    let preserved = animation.preserved;
    for (const channel of DEFORM_CHANNELS) {
      const bySkin = preserved[channel];
      if (!record(bySkin)) continue;
      const kept = Object.entries(bySkin).flatMap(([skinName, bySlot]): Array<[string, unknown]> => {
        if (goneSkins.has(skinName)) return [];
        if (!record(bySlot)) return [[skinName, bySlot]];
        return [[skinName, Object.fromEntries(Object.entries(bySlot).map(([slotName, byKey]) => [slotName, !record(byKey) ? byKey
          : Object.fromEntries(Object.entries(byKey).filter(([key]) => !goneDeform.has(`${skinName}\0${slotName}\0${key}`)))]))]];
      });
      preserved = { ...preserved, [channel]: Object.fromEntries(kept) };
    }
    return preserved === animation.preserved ? animation : { ...animation, preserved };
  });
  return { ...doc, slots, skins, animations };
}
