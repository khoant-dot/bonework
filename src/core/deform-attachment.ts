import { decodeMeshVertices } from '../io/spine-json/mesh';
import type { Id } from './ids';
import { resolveRenderableAttachment } from './linked-mesh';
import { getIndex, ownSkinEntry } from './lookup';
import type { Attachment, MeshAttachment, SkeletonDoc, Skin } from './model';
import { skinAttachmentSource } from './skin-preview';

/** Adapt supported polygon data to the common deform math without changing the stored attachment. */
export function deformAttachment(doc: SkeletonDoc, attachment: Attachment | null | undefined): MeshAttachment | null {
  if (attachment?.type === 'mesh') return attachment;
  if (attachment?.type !== 'preserved' || !['clipping', 'boundingbox', 'path'].includes(attachment.spineType)) return null;
  const { vertexCount, vertices } = attachment.raw;
  if (typeof vertexCount !== 'number' || !Number.isInteger(vertexCount) || vertexCount < (attachment.spineType === 'path' ? 6 : 3) || vertexCount > 65535
    || (attachment.spineType === 'path' && (attachment.raw.closed === true ? vertexCount % 3 !== 0 : (vertexCount - 3) % 3 !== 0))
    || !Array.isArray(vertices) || vertices.some(v => typeof v !== 'number' || !Number.isFinite(v))) return null;
  try {
    const decoded = decodeMeshVertices(vertices as number[], vertexCount * 2, doc.bones.map(b => b.id));
    if (decoded.weighted && decoded.influences.some(v => !v.weights.length || v.weights.some(w => w < 0))) return null;
    return { type: 'mesh', name: 'polygon', color: { r: 1, g: 1, b: 1, a: 1 },
      uvs: [], triangles: [], vertices: decoded, hull: 0 };
  } catch { return null; }
}

/** Geometry for a timeline already addressed by its document skin and key. */
export function deformTimelineMesh(doc: SkeletonDoc, skin: Skin | undefined, slotId: Id, key: string): MeshAttachment | null {
  if (!skin) return null;
  const attachment = ownSkinEntry(skin, slotId, key)?.attachment;
  if (attachment?.type === 'preserved' && attachment.spineType === 'linkedmesh') {
    const mesh = resolveRenderableAttachment(doc, skin, slotId, key)?.attachment;
    return mesh?.type === 'mesh' ? mesh : null;
  }
  return deformAttachment(doc, attachment);
}

/** Geometry of the visible attachment and the document timeline that actually deforms it. */
export function resolveDeformTarget(doc: SkeletonDoc, skin: Skin, slotId: Id, key: string):
  { mesh: MeshAttachment; skin: Skin; key: string } | null {
  const owner = skinAttachmentSource(doc, skin, slotId, key);
  if (!owner) return null;
  const attachment = ownSkinEntry(owner, slotId, key)!.attachment;
  if (attachment.type === 'preserved' && attachment.spineType === 'linkedmesh') {
    const link = resolveRenderableAttachment(doc, owner, slotId, key);
    if (link?.attachment.type !== 'mesh') return null;
    const target = doc.skins[getIndex(doc).skinByName.get(link.deformSkin) ?? -1];
    return target ? { mesh: link.attachment, skin: target, key: link.deformKey } : null;
  }
  const mesh = deformAttachment(doc, attachment);
  return mesh ? { mesh, skin: owner, key } : null;
}
