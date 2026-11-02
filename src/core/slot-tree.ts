import type { Id } from './ids';
import type { Attachment, SkeletonDoc, Skin, Slot } from './model';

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
  /** The skin that supplies this attachment for the viewed skin: the viewed skin when it overrides the key, else default. */
  skinId: Id;
  /** The viewed skin (not the default) defines this key itself. */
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
  return doc.slots.filter(slot => slot.boneId === boneId).map(slot => {
    const found = new Map<string, AttachmentNode>();
    for (const source of [defaultSkin, skin]) {
      if (!source) continue;
      for (const entry of source.entries) {
        if (entry.slotId !== slot.id) continue;
        found.set(entry.key, { key: entry.key, kind: attachmentKind(entry.attachment), skinId: source.id,
          ownedBySkin: source.id !== defaultSkin?.id, visible: slot.attachmentName === entry.key });
      }
    }
    return { slot, attachments: [...found.values()] };
  });
}
