import { findAttachment } from './lookup';
import type { SkeletonDoc } from './model';
import { createSetupPose, updateWorldTransforms } from './pose';
import { attachmentWorldVertices } from './vertices';

export interface Bounds { x: number; y: number; width: number; height: number }

/**
 * The box around everything the setup pose draws: the world vertices of each slot's setup attachment, looked
 * up in the default skin (`skins[0]`). Attachments without vertices (preserved ones, none, or a name the skin
 * does not have) add nothing. When nothing is drawn the result is { x: 0, y: 0, width: 0, height: 0 }.
 */
export function setupBounds(doc: SkeletonDoc): Bounds {
  const skin = doc.skins[0];
  const pose = createSetupPose(doc);
  updateWorldTransforms(doc, pose);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  if (skin !== undefined) {
    doc.slots.forEach((slot, i) => {
      const key = pose.slots[i].attachmentKey;
      if (key === null) return;
      const att = findAttachment(doc, skin, slot.id, key);
      const vertices = att === null ? null : attachmentWorldVertices(doc, pose, i, att);
      if (vertices === null) return;
      for (let k = 0; k + 1 < vertices.length; k += 2) {
        const x = vertices[k];
        const y = vertices[k + 1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    });
  }
  if (minX > maxX) return { x: 0, y: 0, width: 0, height: 0 };   // no vertex was seen
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
