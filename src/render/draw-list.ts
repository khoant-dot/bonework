/**
 * Turns a posed skeleton into GPU-ready batches: interleaved vertices (x, y, u, v, premultiplied tint)
 * and triangle indices, grouped by texture and blend mode in draw order.
 */
import { findAttachment } from '../core/lookup';
import { imageNameOf, type BlendMode, type SkeletonDoc, type Skin } from '../core/model';
import type { Pose } from '../core/pose';
import { attachmentWorldVertices, REGION_TRIANGLES, REGION_UVS } from '../core/vertices';

export const FLOATS_PER_VERTEX = 8;
/** Semi-transparent magenta, premultiplied, for images that could not be loaded. */
export const PLACEHOLDER_TINT: readonly [number, number, number, number] = Object.freeze([0.6, 0, 0.6, 0.6]);
const MAX_VERTICES = 65535;

export interface DrawCommand {
  /** Image name, or null for the placeholder (drawn with a plain white texture). */
  texture: string | null;
  blend: BlendMode;
  vertices: Float32Array;
  indices: Uint16Array;
}

interface Batch { texture: string | null; blend: BlendMode; vertices: number[]; indices: number[] }

export function buildDrawList(doc: SkeletonDoc, pose: Pose, skin: Skin, hasTexture: (image: string) => boolean): DrawCommand[] {
  const batches: Batch[] = [];
  let current: Batch | null = null;

  for (const slotIndex of pose.drawOrder) {
    const slot = doc.slots[slotIndex];
    const state = pose.slots[slotIndex];
    if (!slot || !state || state.attachmentKey === null) continue;
    const att = findAttachment(doc, skin, slot.id, state.attachmentKey);
    if (!att || att.type === 'preserved') continue;
    const world = attachmentWorldVertices(doc, pose, slotIndex, att);
    if (!world) continue;

    const uvs = att.type === 'region' ? REGION_UVS : att.uvs;
    const triangles = att.type === 'region' ? REGION_TRIANGLES : att.triangles;
    const image = imageNameOf(state.attachmentKey, att);
    const texture = image !== null && hasTexture(image) ? image : null;
    const tint = texture === null ? PLACEHOLDER_TINT : premultipliedTint(state.color, att.color);
    const count = world.length / 2;

    if (!current || current.texture !== texture || current.blend !== slot.blend
      || current.vertices.length / FLOATS_PER_VERTEX + count > MAX_VERTICES) {
      current = { texture, blend: slot.blend, vertices: [], indices: [] };
      batches.push(current);
    }
    const base = current.vertices.length / FLOATS_PER_VERTEX;
    for (let i = 0; i < count; i++) {
      current.vertices.push(world[i * 2], world[i * 2 + 1], uvs[i * 2], uvs[i * 2 + 1], tint[0], tint[1], tint[2], tint[3]);
    }
    for (const t of triangles) current.indices.push(base + t);
  }

  return batches.map(b => ({
    texture: b.texture,
    blend: b.blend,
    vertices: new Float32Array(b.vertices),
    indices: new Uint16Array(b.indices),
  }));
}

function premultipliedTint(slot: { r: number; g: number; b: number; a: number }, att: { r: number; g: number; b: number; a: number }): [number, number, number, number] {
  const a = slot.a * att.a;
  return [slot.r * att.r * a, slot.g * att.g * a, slot.b * att.b * a, a];
}
