/**
 * Turns a posed skeleton into GPU-ready batches: interleaved vertices (x, y, u, v, premultiplied tint)
 * and triangle indices, grouped by texture and blend mode in draw order.
 */
import { deformAt } from '../core/deform';
import { resolveRenderableAttachment } from '../core/linked-mesh';
import { findAttachment } from '../core/lookup';
import { polygonWorldVertices } from '../core/polygon-attachment';
import { type BlendMode, type SkeletonDoc, type Skin } from '../core/model';
import type { Pose } from '../core/pose';
import { isSlotActive } from '../core/skin-activation';
import { attachmentWorldVertices, meshWorldVertices, REGION_TRIANGLES, REGION_UVS } from '../core/vertices';
import { clipTriangle, triangulateClipPolygon } from './clip-polygon';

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
  let clipping: { triangles: NonNullable<ReturnType<typeof triangulateClipPolygon>>; end: string | null } | null = null;

  for (const slotIndex of pose.drawOrder) {
    const slot = doc.slots[slotIndex];
    const state = pose.slots[slotIndex];
    let started = false;
    try {
    if (!slot || !state || state.attachmentKey === null || !isSlotActive(doc, pose, slotIndex)) continue;
    const source = findAttachment(doc, skin, slot.id, state.attachmentKey);
    if (source?.type === 'preserved' && source.spineType === 'clipping') {
      if (!clipping) {
        const polygon = polygonWorldVertices(doc, pose, skin, slotIndex);
        const triangles = polygon && triangulateClipPolygon(polygon);
        if (triangles) {
          clipping = { triangles, end: typeof source.raw.end === 'string' ? source.raw.end : null };
          started = true;
        }
      }
      continue;
    }
    const resolved = resolveRenderableAttachment(doc, skin, slot.id, state.attachmentKey);
    if (!resolved) continue;
    const att = resolved.attachment;
    const deform = att.type === 'mesh' && pose.deformContext
      ? deformAt(pose.deformContext.animation, resolved.deformSkin, slot.name, resolved.deformKey, att, pose.deformContext.time)
      : undefined;
    const world = att.type === 'mesh' ? (() => {
      const bi = doc.bones.findIndex(b => b.id === slot.boneId);
      return bi >= 0 ? meshWorldVertices(doc, pose, att, pose.world[bi], deform) : null;
    })() : attachmentWorldVertices(doc, pose, slotIndex, att);
    if (!world) continue;

    const uvs = att.type === 'region' ? REGION_UVS : att.uvs;
    const triangles = att.type === 'region' ? REGION_TRIANGLES : att.triangles;
    const image = resolved.image;
    const texture = hasTexture(image) ? image : null;
    const tint = texture === null ? PLACEHOLDER_TINT : premultipliedTint(state.color, att.color);
    const count = world.length / 2;

    if (clipping) {
      for (let i = 0; i + 2 < triangles.length; i += 3) {
        const subject = [triangles[i], triangles[i + 1], triangles[i + 2]].map(index => ({
          x: world[index * 2], y: world[index * 2 + 1], u: uvs[index * 2], v: uvs[index * 2 + 1] }));
        for (const triangle of clipping.triangles) {
          const clipped = clipTriangle(subject, triangle);
          if (clipped.length < 3) continue;
          if (!current || current.texture !== texture || current.blend !== slot.blend
            || current.vertices.length / FLOATS_PER_VERTEX + clipped.length > MAX_VERTICES) {
            current = { texture, blend: slot.blend, vertices: [], indices: [] }; batches.push(current);
          }
          const base = current.vertices.length / FLOATS_PER_VERTEX;
          for (const v of clipped) current.vertices.push(v.x, v.y, v.u, v.v, ...tint);
          for (let j = 1; j + 1 < clipped.length; j++) current.indices.push(base, base + j, base + j + 1);
        }
      }
      continue;
    }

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
    } finally {
      // A clipping slot whose end is itself clips to the end of draw order.
      if (!started && slot && clipping?.end === slot.name) clipping = null;
    }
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
