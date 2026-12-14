import { resolveRenderableAttachment } from './linked-mesh';
import { findAttachment } from './lookup';
import { pathEditorData } from './edit-path';
import { polygonWorldVertices } from './polygon-attachment';
import type { SkeletonDoc, Skin } from './model';
import { isSlotActive } from './skin-activation';
import { createSetupPose, transformPoint, updateWorldTransforms } from './pose';
import { attachmentWorldVertices } from './vertices';

export interface Bounds { x: number; y: number; width: number; height: number }

/**
 * The box around everything the setup pose draws: the world vertices of each slot's setup attachment, looked
 * up in the selected skin (defaulting to `skins[0]`). Attachments on inactive bones or without vertices (none, or a name the skin
 * does not have) add nothing. When nothing is drawn the result is { x: 0, y: 0, width: 0, height: 0 }.
 */
export function setupBounds(doc: SkeletonDoc, skin: Skin | undefined = doc.skins[0]): Bounds {
  const pose = createSetupPose(doc, skin ?? null);
  updateWorldTransforms(doc, pose);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  if (skin !== undefined) {
    doc.slots.forEach((slot, i) => {
      if (!isSlotActive(doc, pose, i)) return;
      const key = pose.slots[i].attachmentKey;
      if (key === null) return;
      const resolved = resolveRenderableAttachment(doc, skin, slot.id, key);
      let vertices = resolved === null ? null : attachmentWorldVertices(doc, pose, i, resolved.attachment);
      if (!vertices) vertices = polygonWorldVertices(doc, pose, skin, i);
      const path = pathEditorData(doc, slot.id, findAttachment(doc, skin, slot.id, key) ?? undefined, pose);
      if (!vertices && path) {
        const bone = pose.world[doc.bones.findIndex(item => item.id === slot.boneId)];
        if (bone) vertices = Float64Array.from(path.xy.map((_, index) => {
          const point = transformPoint(bone, path.xy[index - index % 2], path.xy[index - index % 2 + 1]);
          return point[index % 2];
        }));
      }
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
