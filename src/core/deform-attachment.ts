import { decodeMeshVertices } from '../io/spine-json/mesh';
import type { Attachment, MeshAttachment, SkeletonDoc } from './model';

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
