import type { Id } from './ids';
import { ownSlotEntries } from './lookup';
import type { Attachment, SkeletonDoc, Skin, Slot } from './model';
import { skinAttachmentSource } from './skin-preview';

export type AttachmentKind = 'region' | 'mesh' | 'linkedmesh' | 'clipping' | 'boundingbox' | 'path' | 'point' | 'other';

export function attachmentKind(attachment: Attachment): AttachmentKind {
  if (attachment.type === 'region' || attachment.type === 'mesh') return attachment.type;
  const kind = attachment.spineType;
  return kind === 'linkedmesh' || kind === 'clipping' || kind === 'boundingbox' || kind === 'path' || kind === 'point' ? kind : 'other';
}

export const ATTACHMENT_LABEL: Record<AttachmentKind, string> = {
  region: 'Image', mesh: 'Mesh', linkedmesh: 'Linked mesh', clipping: 'Clipping', boundingbox: 'Bounding box', path: 'Path', point: 'Point', other: 'Attachment',
};

export interface AttachmentNode {
  key: string;
  kind: AttachmentKind;
  /** Document skin supplying this placeholder in the preview. */
  skinId: Id;
  /** A variant skin supplies this placeholder. */
  ownedBySkin: boolean;
  /** This is the slot's setup attachment, i.e. the one drawn in the setup pose. */
  visible: boolean;
}
export interface SlotNode { slot: Slot; attachments: AttachmentNode[] }

/**
 * The slots on a bone, in setup draw order (back to front), each with the attachments it offers in `skin`: the default
 * skin's attachments, with any the viewed skin overrides taken from the viewed skin. Mirrors what the slot panel lists.
 */
export function slotNodes(doc: SkeletonDoc, skin: Skin | null, boneId: Id): SlotNode[] {
  const defaultSkin = doc.skins[0];
  const layers = skin && skin !== defaultSkin ? [defaultSkin, skin] : [defaultSkin];
  return doc.slots.filter(slot => slot.boneId === boneId).map(slot => {
    const found = new Map<string, AttachmentNode>();
    for (const source of layers) {
      if (!source) continue;
      for (const entry of ownSlotEntries(source, slot.id)) {
        const owner = skinAttachmentSource(doc, source, slot.id, entry.key)!;
        found.set(entry.key, { key: entry.key, kind: attachmentKind(entry.attachment), skinId: owner.id,
          ownedBySkin: owner.id !== defaultSkin?.id, visible: slot.attachmentName === entry.key });
      }
    }
    return { slot, attachments: [...found.values()] };
  });
}
