/**
 * Turns a posed skeleton into GPU-ready batches: interleaved vertices (x, y, u, v, premultiplied tint)
 * and triangle indices, grouped by texture and blend mode in draw order.
 */
import type { RGBA } from '../core/color';
import { poseDeformAt } from '../core/deform';
import { resolveRenderableAttachment } from '../core/linked-mesh';
import { findAttachment, getIndex } from '../core/lookup';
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
  /** Optional Spine 3.8 dark-tint RGB in 0..1; omitted when zero or single-color. */
  dark?: readonly [number, number, number];
}

interface Batch { texture: string | null; blend: BlendMode; dark?: readonly [number, number, number]; vertices: number[]; indices: number[] }

function sameDark(a: readonly [number, number, number] | undefined, b: readonly [number, number, number] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

export interface DrawListOptions {
  tint?: RGBA;
  onlySlotIds?: ReadonlySet<string>;
}

export function buildDrawList(doc: SkeletonDoc, pose: Pose, skin: Skin, hasTexture: (image: string) => boolean, onlySlotId?: string, options?: DrawListOptions): DrawCommand[] {
  const ix = getIndex(doc);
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
    // Keep processing clipping boundaries even when drawing only the selection.
    if (onlySlotId !== undefined && slot.id !== onlySlotId) continue;
    if (options?.onlySlotIds && !options.onlySlotIds.has(slot.id)) continue;
    const resolved = resolveRenderableAttachment(doc, skin, slot.id, state.attachmentKey);
    if (!resolved) continue;
    const att = resolved.attachment;
    const deform = att.type === 'mesh' && pose.deformContext
      ? poseDeformAt(pose.deformContext, resolved.deformSkin, slot.name, resolved.deformKey, att)
      : undefined;
    const world = att.type === 'mesh' ? (() => {
      const bi = ix.boneIndex.get(slot.boneId);
      return bi !== undefined ? meshWorldVertices(doc, pose, att, pose.world[bi], deform) : null;
    })() : attachmentWorldVertices(doc, pose, slotIndex, att);
    if (!world) continue;

    const uvs = att.type === 'region' ? REGION_UVS : att.uvs;
    const triangles = att.type === 'region' ? REGION_TRIANGLES : att.triangles;
    const image = resolved.image;
    const texture = hasTexture(image) ? image : null;
    const tint = texture === null ? PLACEHOLDER_TINT : premultipliedTint(state.color, att.color, options?.tint);
    const blend: BlendMode = options?.tint ? 'normal' : slot.blend;
    const dark: readonly [number, number, number] | undefined =
      texture !== null && !options?.tint && state.darkColor
      && (state.darkColor.r > 0 || state.darkColor.g > 0 || state.darkColor.b > 0)
        ? [state.darkColor.r, state.darkColor.g, state.darkColor.b]
        : undefined;
    const count = world.length / 2;

    if (clipping) {
      for (let i = 0; i + 2 < triangles.length; i += 3) {
        const subject = [triangles[i], triangles[i + 1], triangles[i + 2]].map(index => ({
          x: world[index * 2], y: world[index * 2 + 1], u: uvs[index * 2], v: uvs[index * 2 + 1] }));
        for (const triangle of clipping.triangles) {
          const clipped = clipTriangle(subject, triangle);
          if (clipped.length < 3) continue;
          if (!current || current.texture !== texture || current.blend !== blend || !sameDark(current.dark, dark)
            || current.vertices.length / FLOATS_PER_VERTEX + clipped.length > MAX_VERTICES) {
            current = { texture, blend, dark, vertices: [], indices: [] }; batches.push(current);
          }
          const base = current.vertices.length / FLOATS_PER_VERTEX;
          for (const v of clipped) current.vertices.push(v.x, v.y, v.u, v.v, ...tint);
          for (let j = 1; j + 1 < clipped.length; j++) current.indices.push(base, base + j, base + j + 1);
        }
      }
      continue;
    }

    if (!current || current.texture !== texture || current.blend !== blend || !sameDark(current.dark, dark)
      || current.vertices.length / FLOATS_PER_VERTEX + count > MAX_VERTICES) {
      current = { texture, blend, dark, vertices: [], indices: [] };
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
    ...(b.dark ? { dark: b.dark } : {}),
    vertices: new Float32Array(b.vertices),
    indices: new Uint16Array(b.indices),
  }));
}

function premultipliedTint(
  slot: { r: number; g: number; b: number; a: number },
  att: { r: number; g: number; b: number; a: number },
  extra?: RGBA,
): [number, number, number, number] {
  const a = slot.a * att.a * (extra ? extra.a : 1);
  const r = slot.r * att.r * (extra ? extra.r : 1);
  const g = slot.g * att.g * (extra ? extra.g : 1);
  const b = slot.b * att.b * (extra ? extra.b : 1);
  return [r * a, g * a, b * a, a];
}
