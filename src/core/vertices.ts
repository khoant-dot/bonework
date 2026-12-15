import { getIndex } from './lookup';
import { cosDeg, sinDeg } from './math';
import type { Attachment, MeshAttachment, RegionAttachment, SkeletonDoc } from './model';
import { transformPoint, type BoneWorld, type Pose } from './pose';

/** UVs of a region's four corners, in the order BL, BR, TR, TL. v = 0 is the top row of the image. */
export const REGION_UVS: readonly number[] = Object.freeze([0, 1, 1, 1, 1, 0, 0, 0]);
/** Two triangles over those four corners. */
export const REGION_TRIANGLES: readonly number[] = Object.freeze([0, 1, 2, 2, 3, 0]);

/**
 * The four world corners of a region as x0,y0 ... x3,y3 in the order BL, BR, TR, TL (y points up).
 * A corner (+-w/2, +-h/2) is scaled, rotated by the attachment's rotation, moved by (x, y), then taken
 * through the slot bone's world matrix.
 */
export function regionWorldVertices(att: RegionAttachment, bone: BoneWorld): Float64Array {
  const hw = att.width / 2;
  const hh = att.height / 2;
  const cos = cosDeg(att.rotation);
  const sin = sinDeg(att.rotation);
  const out = new Float64Array(8);
  for (let i = 0; i < 4; i++) {
    // BL (-,-), BR (+,-), TR (+,+), TL (-,+)
    const sx = (i === 1 || i === 2 ? hw : -hw) * att.scaleX;
    const sy = (i >= 2 ? hh : -hh) * att.scaleY;
    const [wx, wy] = transformPoint(bone, sx * cos - sy * sin + att.x, sx * sin + sy * cos + att.y);
    out[i * 2] = wx;
    out[i * 2 + 1] = wy;
  }
  return out;
}

/**
 * The world position of every mesh vertex as x,y pairs. An unweighted vertex is a point in the slot bone's
 * space. A weighted vertex is the weighted sum of its points, each taken through its own bone; an influence
 * on a bone that is not in the doc adds nothing.
 */
export function meshWorldVertices(doc: SkeletonDoc, pose: Pose, att: MeshAttachment, slotBone: BoneWorld,
  deform?: readonly number[]): Float64Array {
  const v = att.vertices;
  if (!v.weighted) {
    const xy = v.xy;
    const out = new Float64Array(xy.length);
    const { a, b, c, d, worldX, worldY } = slotBone;
    if (deform) {
      for (let i = 0; i + 1 < xy.length; i += 2) {
        const lx = xy[i] + (deform[i] ?? 0);
        const ly = xy[i + 1] + (deform[i + 1] ?? 0);
        out[i] = a * lx + b * ly + worldX;
        out[i + 1] = c * lx + d * ly + worldY;
      }
    } else {
      for (let i = 0; i + 1 < xy.length; i += 2) {
        const lx = xy[i], ly = xy[i + 1];
        out[i] = a * lx + b * ly + worldX;
        out[i + 1] = c * lx + d * ly + worldY;
      }
    }
    return out;
  }
  const { boneIndex } = getIndex(doc);
  const influences = v.influences;
  const world = pose.world;
  const out = new Float64Array(influences.length * 2);
  let offset = 0;
  for (let i = 0; i < influences.length; i++) {
    const vertex = influences[i];
    const boneIds = vertex.boneIds, xs = vertex.xs, ys = vertex.ys, weights = vertex.weights;
    let x = 0, y = 0;
    for (let k = 0; k < boneIds.length; k++) {
      const bi = boneIndex.get(boneIds[k]);
      if (bi === undefined) { offset += 2; continue; }
      const bw = world[bi];
      const lx = deform ? xs[k] + (deform[offset] ?? 0) : xs[k];
      const ly = deform ? ys[k] + (deform[offset + 1] ?? 0) : ys[k];
      const weight = weights[k];
      x += (bw.a * lx + bw.b * ly + bw.worldX) * weight;
      y += (bw.c * lx + bw.d * ly + bw.worldY) * weight;
      offset += 2;
    }
    out[i * 2] = x;
    out[i * 2 + 1] = y;
  }
  return out;
}

/**
 * World vertices of `att` drawn by the slot at `slotIndex`, or null when there is nothing to compute: a
 * preserved attachment, a slot index outside the doc, or a slot whose bone is not in the doc.
 */
export function attachmentWorldVertices(doc: SkeletonDoc, pose: Pose, slotIndex: number, att: Attachment): Float64Array | null {
  if (att.type === 'preserved') return null;
  const slot = doc.slots[slotIndex];
  if (slot === undefined) return null;
  const bi = getIndex(doc).boneIndex.get(slot.boneId);
  if (bi === undefined) return null;
  const slotBone = pose.world[bi];
  return att.type === 'region' ? regionWorldVertices(att, slotBone) : meshWorldVertices(doc, pose, att, slotBone);
}
