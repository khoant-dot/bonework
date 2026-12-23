import { DEFAULT_BONE_COLOR, WHITE, type RGBA } from './color';
import { newId, type Id } from './ids';
import type { ParticleEmitter } from './particles';

// Re-exported so tests and other modules only need to import from the model.
export { WHITE } from './color';

export type TransformMode = 'normal' | 'onlyTranslation' | 'noRotationOrReflection' | 'noScale' | 'noScaleOrReflection';
export type BlendMode = 'normal' | 'additive' | 'multiply' | 'screen';

export interface Bone {
  id: Id; name: string; parentId: Id | null; length: number; x: number; y: number; rotation: number;
  scaleX: number; scaleY: number; shearX: number; shearY: number; transformMode: TransformMode; skinRequired: boolean; color: RGBA;
}

export interface Slot {
  id: Id; name: string; boneId: Id; color: RGBA; darkColor: RGBA | null; attachmentName: string | null; blend: BlendMode;
}

export interface RegionAttachment {
  type: 'region'; name: string; path?: string; x: number; y: number; rotation: number;
  scaleX: number; scaleY: number; width: number; height: number; color: RGBA;
}

export interface WeightedVertex { boneIds: Id[]; xs: number[]; ys: number[]; weights: number[] }
export type MeshVertices = { weighted: false; xy: number[] } | { weighted: true; influences: WeightedVertex[] };

export interface MeshAttachment {
  type: 'mesh'; name: string; path?: string; color: RGBA; uvs: number[]; triangles: number[];
  vertices: MeshVertices; hull: number; edges?: number[]; width?: number; height?: number;
}

/** An attachment Bonework does not edit; `raw` is the Spine JSON object, kept verbatim for export. */
export interface PreservedAttachment { type: 'preserved'; spineType: string; raw: Record<string, unknown> }
export type Attachment = RegionAttachment | MeshAttachment | PreservedAttachment;

export interface SkinEntry { slotId: Id; key: string; attachment: Attachment }
export interface Skin { id: Id; name: string; entries: SkinEntry[]; preserved: Record<string, unknown> }

export type Curve = { type: 'linear' } | { type: 'stepped' } | { type: 'bezier'; cx1: number; cy1: number; cx2: number; cy2: number };
export interface RotateKey { time: number; angle: number; curve: Curve }
export interface Vec2Key { time: number; x: number; y: number; curve: Curve }   // translate / scale / shear
export interface ColorKey { time: number; color: RGBA; curve: Curve }
export interface AttachmentKey { time: number; name: string | null }
export interface DrawOrderKey { time: number; order: Id[] | null }          // null = setup
export interface BoneTimelines { rotate?: RotateKey[]; translate?: Vec2Key[]; scale?: Vec2Key[]; shear?: Vec2Key[] }
export interface SlotTimelines { attachment?: AttachmentKey[]; color?: ColorKey[]; preserved?: Record<string, unknown> }
export interface Animation {
  id: Id; name: string; bones: Record<Id, BoneTimelines>; slots: Record<Id, SlotTimelines>;
  drawOrder?: DrawOrderKey[]; preserved: Record<string, unknown>;
}

/** One attachment: the skin it is in, its slot and its key there. */
export interface AttachmentRef { skinId: Id; slotId: Id; key: string }
/**
 * What the Export switch of a Spine project keeps out of exports: skins, animations and single attachments.
 * Held by id, so a rename in Bonework keeps the switch.
 */
export interface NotExported { skins: Id[]; animations: Id[]; attachments: AttachmentRef[] }
/**
 * The bones a weighted attachment is bound to in its Spine project, in the order they were bound. Vertices name
 * only the bones that weigh on them, so the order, and a bone in `idle` that weighs on no vertex, are kept here.
 */
export interface Binding extends AttachmentRef { boneIds: Id[]; idle: Id[] }
/** What Bonework does not edit and keeps for the next save or export. */
export interface PreservedData {
  ik?: unknown[]; transform?: unknown[]; path?: unknown[]; events?: Record<string, unknown>;
  notExported?: NotExported; bindings?: Binding[];
  /** Particle emitters and what they were baked into. Only a project keeps them; an export holds the baked bones and keys. */
  particles?: ParticleEmitter[];
}
export interface SkeletonDoc {
  bones: Bone[]; slots: Slot[]; skins: Skin[]; animations: Animation[]; fps: number; extras: PreservedData;
}

// Shared by every key that uses them, so they are frozen.
export const LINEAR: Curve = Object.freeze({ type: 'linear' });
export const STEPPED: Curve = Object.freeze({ type: 'stepped' });

/**
 * Colors are plain mutable objects and docs are shared by reference, so every factory hands out a
 * fresh copy: of its default, and of any color the caller passes in. The shared WHITE and
 * DEFAULT_BONE_COLOR are never put into an object.
 */
function copyColor(c: RGBA): RGBA {
  return { r: c.r, g: c.g, b: c.b, a: c.a };
}

/** A document with one bone ("root"), one empty skin ("default"), no animations, 30 fps. */
export function createDoc(): SkeletonDoc {
  return { bones: [createBone('root', null)], slots: [], skins: [createSkin('default')], animations: [], fps: 30, extras: {} };
}

export function createBone(name: string, parentId: Id | null, props: Partial<Bone> = {}): Bone {
  return {
    id: newId('b'), name, parentId, length: 0, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, shearX: 0, shearY: 0,
    transformMode: 'normal', skinRequired: false,
    ...props,
    color: copyColor(props.color ?? DEFAULT_BONE_COLOR),
  };
}

export function createSlot(name: string, boneId: Id, props: Partial<Slot> = {}): Slot {
  return {
    id: newId('s'), name, boneId, attachmentName: null, blend: 'normal',
    ...props,
    color: copyColor(props.color ?? WHITE),
    darkColor: props.darkColor ? copyColor(props.darkColor) : null,
  };
}

/** A 32 x 32 region at the slot's bone origin; the image name defaults to `name`. */
export function createRegion(name: string, props: Partial<RegionAttachment> = {}): RegionAttachment {
  return {
    type: 'region', name, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, width: 32, height: 32,
    ...props,
    color: copyColor(props.color ?? WHITE),
  };
}

export function createSkin(name: string): Skin {
  return { id: newId('k'), name, entries: [], preserved: {} };
}

export function createAnimation(name: string): Animation {
  return { id: newId('a'), name, bones: {}, slots: {}, preserved: {} };
}

/**
 * The atlas region an attachment draws, or null when it draws none.
 * region/mesh: `path ?? name`. linkedmesh: `raw.path ?? raw.name ?? key`. Any other preserved type: null.
 */
export function imageNameOf(key: string, att: Attachment): string | null {
  if (att.type === 'region' || att.type === 'mesh') return att.path ?? att.name;
  if (att.spineType !== 'linkedmesh') return null;
  const { path, name } = att.raw;
  if (typeof path === 'string') return path;
  return typeof name === 'string' ? name : key;
}
