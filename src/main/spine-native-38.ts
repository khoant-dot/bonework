/**
 * Pure-TypeScript reader for unencrypted Spine 3.8 `.spine` project files.
 *
 * A Spine 3.8 `.spine` workspace file is a raw RFC-1951 DEFLATE stream (`inflateRawSync`)
 * containing an object graph serialized with Esoteric Software's open-source BSD-licensed
 * Kryo `TaggedFieldSerializer`. Reading it directly allows machines without Spine installed
 * (such as macOS Apple Silicon collaborators) to open Spine 3.8 `.spine` files natively.
 *
 * Projects saved by newer major versions (4.x) or containing unrecognized Kryo class IDs throw
 * `UnsupportedNativeSpineError` so the caller can fall back to the installed Spine CLI.
 */
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { dirname, extname, isAbsolute, resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { shortestFloat32 } from '../io/numbers';
import type { ImportedSpineProject, ImportedSpineSkeleton } from '../shared/api';

export class UnsupportedNativeSpineError extends Error {
  override name = 'UnsupportedNativeSpineError';
}

interface EnumRef { __enum: string; ordinal: number }
interface ColorRef { __class: 'Color'; rgba: number; hex: string }
interface FolderRef { __class: 'TreeFolder'; name: string | null; parent: FolderRef | null }
interface DeformRef { __class: 'DeformVertices'; total: number; values: Float32Array }

interface RawBone {
  __class: 'Bone';
  name: string;
  parent: RawBone | null;
  length: number;
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  shearX: number;
  shearY: number;
  color: ColorRef | null;
  transformMode: EnumRef | null;
}

interface RawSlot {
  __class: 'Slot';
  name: string;
  bone: RawBone;
  color: ColorRef | null;
  darkColor: ColorRef | null;
  hasDarkColor: boolean;
  blendMode: EnumRef | null;
  attachment: RawAttachment | null;
}

interface RawPlaceholder {
  __class: 'SkinPlaceholder';
  name: string;
  slot: RawSlot;
  skin: RawSkin | null;
}

interface RawVertexWeight {
  __class: 'VertexWeight';
  weights: Float32Array;
  coords: Float32Array;
}

interface RawWeights {
  __class: 'Weights';
  bones: RawBone[];
  vertices: RawVertexWeight[];
}

type AttachmentClass =
  | 'RegionAttachment'
  | 'MeshAttachment'
  | 'SkinPlaceholder'
  | 'BoundingBoxAttachment'
  | 'ClippingAttachment'
  | 'PathAttachment'
  | 'PointAttachment';

interface RawAttachment {
  __class: AttachmentClass;
  name: string;
  path?: string | null;
  slot: RawSlot;
  placeholder?: RawAttachment | null;
  skin?: RawSkin | null;
  /** False when Export is switched off for it in Spine. */
  exported?: boolean;
  color?: ColorRef | null;
  // Region / Point fields
  x?: number;
  y?: number;
  scaleX?: number;
  scaleY?: number;
  rotation?: number;
  width?: number;
  height?: number;
  // Vertex / Mesh fields
  hull?: number;
  edges?: number[] | null;
  uvs?: Float32Array | null;
  triangles?: Int16Array | null;
  vertices?: Float32Array | null;
  weights?: RawWeights | null;
  weighted?: boolean;
  parentMesh?: RawAttachment | null;
  inheritDeform?: boolean;
  // Clipping / Path fields
  endSlot?: RawSlot | null;
  closed?: boolean;
  constantSpeed?: boolean;
  lengths?: number[] | null;
}

interface RawSkin {
  __class: 'Skin';
  name: string;
  folder: FolderRef | null;
  attachments: RawAttachment[] | null;
  bones: RawBone[] | null;
  constraints: RawConstraint[] | null;
  /** False when Export is switched off for it in Spine. */
  exported?: boolean;
}

interface RawIkConstraint {
  __class: 'IkConstraint';
  name: string;
  bones: RawBone[];
  target: RawBone;
  mix: number;
  softness: number;
  bendPositive: boolean;
  compress: boolean;
  stretch: boolean;
  uniform: boolean;
  skins?: RawSkin[];
}

interface RawTransformConstraint {
  __class: 'TransformConstraint';
  name: string;
  bones: RawBone[];
  target: RawBone;
  rotateMix: number;
  translateMix: number;
  scaleMix: number;
  shearMix: number;
  offsetRotation: number;
  offsetX: number;
  offsetY: number;
  offsetScaleX: number;
  offsetScaleY: number;
  offsetShearY: number;
  relative: boolean;
  local: boolean;
  skins?: RawSkin[];
}

interface RawPathConstraint {
  __class: 'PathConstraint';
  name: string;
  bones: RawBone[];
  target: RawSlot;
  position: number;
  spacing: number;
  rotateMix: number;
  translateMix: number;
  offsetRotation: number;
  rotateMode: EnumRef | null;
  spacingMode: EnumRef | null;
  positionMode: EnumRef | null;
  skins?: RawSkin[];
}

type RawConstraint = RawIkConstraint | RawTransformConstraint | RawPathConstraint;

interface RawEvent {
  __class: 'Event';
  name: string;
  intVal: number;
  floatVal: number;
  strVal: string | null;
  audioPath: string | null;
  volume: number;
  balance: number;
}

interface RawEventInstance {
  __class: 'EventInstance';
  event: RawEvent;
  intVal: number;
  floatVal: number;
  strVal: string | null;
  volume: number;
  balance: number;
}

interface RawKeyframe {
  __class: 'Keyframe';
  frame: number;
  curveType: EnumRef | null;
  cx1: number;
  cy1: number;
  cx2: number;
  cy2: number;
  v1: number;
  v2: number;
  v3: number;
  v4: number;
  v1Bits: number;
  v2Bits: number;
  att: RawAttachment | null;
  eventInst: RawEventInstance | null;
  objF: unknown;
  obj10: unknown;
  f11: number;
}

interface RawChannelTimeline {
  __class: 'ChannelTimeline';
  channel: EnumRef | null;
  keys: RawKeyframe[];
  slot: RawSlot | null;
  event: RawEvent | null;
  attachment: RawAttachment | null;
  constraint: RawConstraint | null;
  transformConstraint: RawTransformConstraint | null;
  pathConstraint: RawPathConstraint | null;
}

interface RawTimelineGroup {
  __class: 'BoneTimelineGroup';
  target: RawBone | null;
  timelines: RawChannelTimeline[];
}

/** One entry of a draw order key: the slot moves by this many places, as in Spine's JSON. */
interface RawDrawOrderOffset {
  __class: 'DrawOrderOffset';
  slot: RawSlot;
  offset: number;
}

interface RawAnimation {
  __class: 'Animation';
  name: string;
  groups: RawTimelineGroup[];
  /** False when Export is switched off for it in Spine. */
  exported?: boolean;
}

/** Per kind and name of a constraint: the full names of the skins it is bound to. */
export type Spine38ConstraintSkins = Record<'ik' | 'transform' | 'path', Record<string, string[]>>;

/** What has Export switched off in Spine: Spine leaves it out of the JSON, binary and atlas it exports. */
export interface Spine38NotExported {
  /** `skin` is the full name of the skin, null for an attachment that is in no skin. */
  attachments: { skin: string | null; slot: string; key: string }[];
  skins: string[];
  animations: string[];
}

/** The bones a weighted attachment of a project is bound to, in the order they were bound. */
export interface Spine38Binding {
  /** `skin` is the full name of the skin, null for an attachment that is in no skin. */
  skin: string | null;
  slot: string;
  key: string;
  bones: string[];
  /** Those of `bones` that weigh on no vertex. An export does not name them. */
  idle: string[];
  /** For each vertex and each of `bones`: its weight, and the vertex in its space as x, y. */
  vertices?: { weights: number[]; coords: number[] }[];
}

interface RawSkeleton {
  __class: 'Skeleton';
  name: string;
  imagesPath: string | null;
  audioPath: string | null;
  bones: RawBone[];
  slots: RawSlot[];
  defaultAttachments: RawAttachment[];
  skins: RawSkin[];
  selectedSkin?: RawSkin | null;
  events: RawEvent[];
  animations: RawAnimation[];
  ik: RawIkConstraint[];
  transform: RawTransformConstraint[];
  path: RawPathConstraint[];
  constraints: RawConstraint[];
  bounds: { x: number; y: number; w: number; h: number } | null;
}

/** Spine 3.8 stores the values of a deform key in blocks of this many floats. */
export const DEFORM_BLOCK = 128;

class KryoInput {
  pos = 0;
  readonly refs: unknown[] = [];

  constructor(readonly buf: Buffer) {}

  private ensure(bytes: number): void {
    if (this.pos + bytes > this.buf.length) {
      throw new UnsupportedNativeSpineError('Unexpected end of Kryo stream in .spine project.');
    }
  }

  u8(): number { this.ensure(1); return this.buf[this.pos++]; }
  bool(): boolean { return this.u8() !== 0; }
  i16(): number { this.ensure(2); const v = this.buf.readInt16BE(this.pos); this.pos += 2; return v; }
  u32(): number { this.ensure(4); const v = this.buf.readUInt32BE(this.pos); this.pos += 4; return v; }
  f32(): number { this.ensure(4); const v = this.buf.readFloatBE(this.pos); this.pos += 4; return v; }
  f32WithBits(): { f: number; u: number } {
    this.ensure(4);
    const f = this.buf.readFloatBE(this.pos);
    const u = this.buf.readUInt32BE(this.pos);
    this.pos += 4;
    return { f, u };
  }

  varInt(optimizePositive = true): number {
    let b = this.u8();
    let result = b & 0x7f;
    if ((b & 0x80) !== 0) {
      b = this.u8(); result |= (b & 0x7f) << 7;
      if ((b & 0x80) !== 0) {
        b = this.u8(); result |= (b & 0x7f) << 14;
        if ((b & 0x80) !== 0) {
          b = this.u8(); result |= (b & 0x7f) << 21;
          if ((b & 0x80) !== 0) {
            b = this.u8(); result |= (b & 0x7f) << 28;
          }
        }
      }
    }
    return optimizePositive ? (result >>> 0) : ((result >>> 1) ^ -(result & 1));
  }

  rawString(): string | null {
    const b = this.u8();
    if ((b & 0x80) === 0) {
      const chars = [b];
      while (this.pos < this.buf.length) {
        const c = this.u8();
        chars.push(c & 0x7f);
        if ((c & 0x80) !== 0) break;
      }
      return Buffer.from(chars).toString('latin1');
    }
    let count = b & 0x3f;
    if ((b & 0x40) !== 0) {
      let c = this.u8(); count |= (c & 0x7f) << 6;
      if ((c & 0x80) !== 0) {
        c = this.u8(); count |= (c & 0x7f) << 13;
        if ((c & 0x80) !== 0) {
          c = this.u8(); count |= (c & 0x7f) << 20;
          if ((c & 0x80) !== 0) {
            c = this.u8(); count |= (c & 0x7f) << 27;
          }
        }
      }
    }
    if (count === 0) return null;
    if (count === 1) return '';
    count--;
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      const c = this.u8();
      if ((c >> 4) <= 7) out.push(c);
      else if ((c >> 4) === 12 || (c >> 4) === 13) {
        const c2 = this.u8();
        out.push(((c & 0x1f) << 6) | (c2 & 0x3f));
      } else if ((c >> 4) === 14) {
        const c2 = this.u8(), c3 = this.u8();
        out.push(((c & 0x0f) << 12) | ((c2 & 0x3f) << 6) | (c3 & 0x3f));
      }
    }
    return out.map(cp => String.fromCharCode(cp)).join('');
  }

  readRefObject<T extends object>(populate: (target: T) => T | void): T | null {
    const ref = this.varInt(true);
    if (ref === 0) return null;
    if (ref > 1) return this.refs[ref - 2] as T;
    const obj = {} as T;
    const index = this.refs.length;
    this.refs.push(obj);
    const replaced = populate(obj);
    if (replaced !== undefined) {
      this.refs[index] = replaced;
      return replaced;
    }
    return obj;
  }

  readStringRef(): string | null {
    const ref = this.varInt(true);
    if (ref === 0) return null;
    if (ref > 1) return this.refs[ref - 2] as string;
    const s = this.rawString();
    this.refs.push(s);
    return s;
  }

  readEnumRef(kind: string): EnumRef | null {
    const ref = this.varInt(true);
    if (ref === 0) return null;
    if (ref > 1) return this.refs[ref - 2] as EnumRef;
    const val: EnumRef = { __enum: kind, ordinal: this.varInt(true) };
    this.refs.push(val);
    return val;
  }

  readTagged<T extends { __class: string }>(
    obj: T,
    classLabel: T['__class'],
    readers: Record<number, (target: T) => void>,
  ): T {
    const count = this.varInt(true);
    obj.__class = classLabel;
    for (let i = 0; i < count; i++) {
      const tag = this.varInt(true);
      const reader = readers[tag];
      if (!reader) {
        throw new UnsupportedNativeSpineError(
          `Unsupported Kryo field tag 0x${tag.toString(16)} on ${classLabel} in .spine file.`,
        );
      }
      reader(obj);
    }
    return obj;
  }
}

export function parseSpine38Buffer(compressed: Buffer): { version: string; fps: number; skeletons: RawSkeleton[] } {
  let raw: Buffer;
  try {
    raw = inflateRawSync(compressed);
  } catch {
    throw new UnsupportedNativeSpineError('File is not a raw-DEFLATE Spine 3.8 project.');
  }

  const inp = new KryoInput(raw);
  // The first byte marks the layout of the project: 0x11 for one saved by Spine 3.8.75, 0x10 by 3.8.55.
  const layout = (inp.rawString() ?? '').charCodeAt(0);
  inp.rawString();
  const version = (inp.rawString() ?? '').trim();
  if (!/^3\.8(\.|$)/.test(version)) {
    throw new UnsupportedNativeSpineError(
      `Native .spine reader currently supports Spine 3.8 projects (file version is '${version || 'unknown'}').`,
    );
  }
  // Layout 0x11 has one more flag here; the rest of a project is laid out the same in both.
  if (!(layout < 0x11)) inp.bool();

  const BONE_TAGS: Record<number, (o: RawBone) => void> = {};
  const SLOT_TAGS: Record<number, (o: RawSlot) => void> = {};
  const PLACEHOLDER_TAGS: Record<number, (o: RawAttachment) => void> = {};
  const REGION_TAGS: Record<number, (o: RawAttachment) => void> = {};
  const POINT_TAGS: Record<number, (o: RawAttachment) => void> = {};
  const MESH_TAGS: Record<number, (o: RawAttachment) => void> = {};
  const CLIPPING_TAGS: Record<number, (o: RawAttachment) => void> = {};
  const PATH_ATT_TAGS: Record<number, (o: RawAttachment) => void> = {};
  const SKIN_TAGS: Record<number, (o: RawSkin) => void> = {};
  const MESH_WEIGHTS_TAGS: Record<number, (o: RawWeights) => void> = {};
  const VERTEX_WEIGHTS_TAGS: Record<number, (o: RawWeights) => void> = {};
  const VERTEX_WEIGHT_TAGS: Record<number, (o: RawVertexWeight) => void> = {};
  const IK_TAGS: Record<number, (o: RawIkConstraint) => void> = {};
  const TRANSFORM_TAGS: Record<number, (o: RawTransformConstraint) => void> = {};
  const PATH_CONSTRAINT_TAGS: Record<number, (o: RawPathConstraint) => void> = {};
  const EVENT_TAGS: Record<number, (o: RawEvent) => void> = {};
  const EVENT_INST_TAGS: Record<number, (o: RawEventInstance) => void> = {};
  const ANIMATION_TAGS: Record<number, (o: RawAnimation) => void> = {};
  const TL_GROUP_TAGS: Record<number, (o: RawTimelineGroup) => void> = {};
  const CHANNEL_TL_TAGS: Record<number, (o: RawChannelTimeline) => void> = {};
  const KEYFRAME_TAGS: Record<number, (o: RawKeyframe) => void> = {};
  const SKELETON_TAGS: Record<number, (o: RawSkeleton) => void> = {};

  const initBone = (b: RawBone): RawBone => {
    b.length = 0; b.x = 0; b.y = 0; b.rotation = 0;
    b.scaleX = 1; b.scaleY = 1; b.shearX = 0; b.shearY = 0;
    return inp.readTagged(b, 'Bone', BONE_TAGS);
  };

  const initSlot = (s: RawSlot): RawSlot => {
    s.hasDarkColor = false;
    return inp.readTagged(s, 'Slot', SLOT_TAGS);
  };

  const readClassAndObject = (): unknown => {
    const cid = inp.varInt(true);
    if (cid === 0) return null;
    switch (cid) {
      case 0x0f: // ArrayList
        return inp.readRefObject<unknown[]>(() => {
          const n = inp.varInt(true);
          const arr: unknown[] = [];
          inp.refs[inp.refs.length - 1] = arr;
          for (let i = 0; i < n; i++) arr.push(readClassAndObject());
          return arr;
        });
      case 0x10: // IntArray / int[]
        return inp.readRefObject<number[]>(() => {
          const n = inp.varInt(true);
          const arr: number[] = [];
          inp.refs[inp.refs.length - 1] = arr;
          for (let i = 0; i < n; i++) arr.push(inp.varInt(false));
          return arr;
        });
      case 0x11: // FloatArray
        return inp.readRefObject<Float32Array>(() => {
          const n = inp.varInt(true);
          const arr = new Float32Array(n);
          inp.refs[inp.refs.length - 1] = arr;
          for (let i = 0; i < n; i++) arr[i] = inp.f32();
          return arr;
        });
      case 0x2f: // ShortArray / short[]
        return inp.readRefObject<Int16Array>(() => {
          const n = inp.varInt(true);
          const arr = new Int16Array(n);
          inp.refs[inp.refs.length - 1] = arr;
          for (let i = 0; i < n; i++) arr[i] = inp.i16();
          return arr;
        });
      case 0x1e: // Color
        return inp.readRefObject<ColorRef>(o => {
          o.__class = 'Color';
          o.rgba = inp.u32();
          o.hex = o.rgba.toString(16).padStart(8, '0');
        });
      case 0x29: // Vector3
        return inp.readRefObject<Record<string, number>>(o => {
          o.x = inp.f32(); o.y = inp.f32(); o.z = inp.f32();
        });
      case 0x0b:
        return inp.readRefObject<RawSkeleton>(o => inp.readTagged(o, 'Skeleton', SKELETON_TAGS));
      case 0x0c:
        return inp.readRefObject<RawBone>(initBone);
      case 0x0d:
        return inp.readRefObject<RawSlot>(initSlot);
      case 0x22:
        return inp.readRefObject<RawSkin>(o => inp.readTagged(o, 'Skin', SKIN_TAGS));
      case 0x23:
        return inp.readRefObject<RawEvent>(o => {
          o.intVal = 0; o.floatVal = 0; o.strVal = null; o.audioPath = null; o.volume = 1; o.balance = 0;
          return inp.readTagged(o, 'Event', EVENT_TAGS);
        });
      case 0x2b:
        return inp.readRefObject<RawAttachment>(o => {
          o.x = 0; o.y = 0; o.scaleX = 1; o.scaleY = 1; o.rotation = 0;
          return inp.readTagged(o, 'RegionAttachment', REGION_TAGS);
        });
      case 0x2c:
        return inp.readRefObject<RawAttachment>(o => inp.readTagged(o, 'SkinPlaceholder', PLACEHOLDER_TAGS));
      case 0x2e:
        return inp.readRefObject<RawAttachment>(o => inp.readTagged(o, 'MeshAttachment', MESH_TAGS));
      case 0x34:
        return inp.readRefObject<RawAttachment>(o => inp.readTagged(o, 'BoundingBoxAttachment', MESH_TAGS));
      case 0x54:
        return inp.readRefObject<RawAttachment>(o => inp.readTagged(o, 'ClippingAttachment', CLIPPING_TAGS));
      case 0x45:
        return inp.readRefObject<RawAttachment>(o => {
          o.closed = false; o.constantSpeed = true;
          return inp.readTagged(o, 'PathAttachment', PATH_ATT_TAGS);
        });
      case 0x53:
        return inp.readRefObject<RawAttachment>(o => {
          o.x = 0; o.y = 0; o.rotation = 0;
          return inp.readTagged(o, 'PointAttachment', POINT_TAGS);
        });
      case 0x35:
        return inp.readRefObject<RawWeights>(o => inp.readTagged(o, 'Weights', VERTEX_WEIGHTS_TAGS));
      case 0x47:
        return inp.readRefObject<RawWeights>(o => inp.readTagged(o, 'Weights', MESH_WEIGHTS_TAGS));
      case 0x36:
        return inp.readRefObject<RawVertexWeight>(o => inp.readTagged(o, 'VertexWeight', VERTEX_WEIGHT_TAGS));
      case 0x38:
        return inp.readRefObject<RawIkConstraint>(o => {
          o.mix = 1; o.softness = 0; o.bendPositive = true;
          o.compress = false; o.stretch = false; o.uniform = false;
          return inp.readTagged(o, 'IkConstraint', IK_TAGS);
        });
      case 0x41:
        return inp.readRefObject<RawTransformConstraint>(o => {
          o.rotateMix = 1; o.translateMix = 1; o.scaleMix = 1; o.shearMix = 1;
          o.offsetRotation = 0; o.offsetX = 0; o.offsetY = 0;
          o.offsetScaleX = 0; o.offsetScaleY = 0; o.offsetShearY = 0;
          o.relative = false; o.local = false;
          return inp.readTagged(o, 'TransformConstraint', TRANSFORM_TAGS);
        });
      case 0x48:
        return inp.readRefObject<RawPathConstraint>(o => {
          o.position = 0; o.spacing = 0; o.rotateMix = 1; o.translateMix = 1;
          o.offsetRotation = 0;
          return inp.readTagged(o, 'PathConstraint', PATH_CONSTRAINT_TAGS);
        });
      case 0x6b:
        return inp.readRefObject<DeformRef>(o => {
          o.__class = 'DeformVertices';
          // The values come in blocks of 128. Each block starts with the count of its non-zero values,
          // and a block without any is left out. Blocks after the last one written are all zero.
          o.total = inp.varInt(true);
          const blocks = inp.varInt(true);
          if (o.total > inp.buf.length / 4 || blocks > Math.ceil(o.total / DEFORM_BLOCK)) {
            throw new UnsupportedNativeSpineError('Invalid deform array length.');
          }
          const arr = new Float32Array(o.total);
          for (let block = 0; block < blocks; block++) {
            if (inp.u8() === 0) continue;
            const start = block * DEFORM_BLOCK;
            const end = Math.min(o.total, start + DEFORM_BLOCK);
            for (let i = start; i < end; i++) arr[i] = inp.f32();
          }
          o.values = arr;
        });
      case 0x12:
        return inp.readRefObject<RawAnimation>(o => inp.readTagged(o, 'Animation', ANIMATION_TAGS));
      case 0x13:
        return inp.readRefObject<RawTimelineGroup>(o => inp.readTagged(o, 'BoneTimelineGroup', TL_GROUP_TAGS));
      case 0x14:
        return inp.readRefObject<RawChannelTimeline>(o => inp.readTagged(o, 'ChannelTimeline', CHANNEL_TL_TAGS));
      case 0x52:
        return inp.readRefObject<RawKeyframe>(o => inp.readTagged(o, 'Keyframe', KEYFRAME_TAGS));
      case 0x27:
        return inp.readRefObject<RawDrawOrderOffset>(o => inp.readTagged(o, 'DrawOrderOffset', {
          0x00: x => { x.slot = inp.readRefObject<RawSlot>(initSlot)!; },
          0x01: x => { x.offset = inp.varInt(false); },
        }));
      case 0x50:
        return inp.readRefObject<Record<string, unknown>>(o => inp.readTagged(o as never, 'FolderState' as never, {
          0x00: () => { inp.bool(); },
        }));
      case 0x6c:
        return inp.readRefObject<FolderRef>(o => inp.readTagged(o, 'TreeFolder', {
          0x00: () => { inp.bool(); },
          0x01: x => { x.name = inp.readStringRef(); },
          0x02: () => { inp.varInt(true); },
          0x03: x => { x.parent = readClassAndObject() as FolderRef | null; },
          0x04: () => { readClassAndObject(); },
          0x05: () => { readClassAndObject(); },
        }));
      default:
        throw new UnsupportedNativeSpineError(`Unsupported Kryo classId 0x${cid.toString(16)} in .spine project.`);
    }
  };

  Object.assign(SKELETON_TAGS, {
    0x00: () => { inp.varInt(true); },
    0x01: (o: RawSkeleton) => { o.name = inp.readStringRef() ?? 'skeleton'; },
    0x02: () => { inp.bool(); },
    0x03: (o: RawSkeleton) => { o.imagesPath = inp.readStringRef(); },
    0x04: (o: RawSkeleton) => { o.bones = (readClassAndObject() as RawBone[]) ?? []; },
    0x06: (o: RawSkeleton) => { o.defaultAttachments = (readClassAndObject() as RawAttachment[]) ?? []; },
    0x07: (o: RawSkeleton) => { o.animations = (readClassAndObject() as RawAnimation[]) ?? []; },
    0x08: (o: RawSkeleton) => { o.skins = (readClassAndObject() as RawSkin[]) ?? []; },
    0x0a: (o: RawSkeleton) => { o.events = (readClassAndObject() as RawEvent[]) ?? []; },
    0x0d: (o: RawSkeleton) => { o.slots = (readClassAndObject() as RawSlot[]) ?? []; },
    0x0e: () => { readClassAndObject(); },
    0x10: (o: RawSkeleton) => { o.ik = (readClassAndObject() as RawIkConstraint[]) ?? []; },
    0x16: (o: RawSkeleton) => { o.transform = (readClassAndObject() as RawTransformConstraint[]) ?? []; },
    0x17: (o: RawSkeleton) => { o.path = (readClassAndObject() as RawPathConstraint[]) ?? []; },
    0x18: (o: RawSkeleton) => {
      o.bounds = inp.readRefObject(b => {
        inp.u8();
        b.x = inp.f32(); b.y = inp.f32(); b.w = inp.f32(); b.h = inp.f32();
      });
    },
    0x19: (o: RawSkeleton) => { o.constraints = (readClassAndObject() as RawConstraint[]) ?? []; },
    0x1a: () => { readClassAndObject(); },
    0x1b: () => { readClassAndObject(); },
    0x1c: () => { readClassAndObject(); },
    0x1d: () => { readClassAndObject(); },
    0x1e: () => { readClassAndObject(); },
    0x1f: () => { readClassAndObject(); },
    0x20: () => { readClassAndObject(); },
    // The skin selected in Spine's Skins view: a reference, so it takes two bytes in a larger project.
    0x21: (o: RawSkeleton) => { o.selectedSkin = inp.readRefObject<RawSkin>(sk => inp.readTagged(sk, 'Skin', SKIN_TAGS)); },
    0x22: (o: RawSkeleton) => { o.audioPath = inp.readStringRef(); },
    0x23: () => { inp.bool(); },
    0x24: () => { readClassAndObject(); },
    0x25: () => { readClassAndObject(); },
    0x26: () => { readClassAndObject(); },
    0x28: () => { readClassAndObject(); },
    0x7e: () => { inp.bool(); },
  });

  Object.assign(BONE_TAGS, {
    0x00: () => { inp.varInt(true); },
    0x01: (o: RawBone) => { o.name = inp.readStringRef() ?? 'bone'; },
    0x02: () => { inp.bool(); },
    0x03: (o: RawBone) => { o.parent = inp.readRefObject<RawBone>(initBone); },
    0x04: () => { inp.f32(); },
    0x05: () => { inp.f32(); },
    0x06: () => { inp.f32(); },
    0x07: () => { inp.f32(); },
    0x08: () => { inp.f32(); },
    0x09: (o: RawBone) => { o.length = inp.f32(); },
    0x0a: (o: RawBone) => { o.x = inp.f32(); },
    0x0b: (o: RawBone) => { o.y = inp.f32(); },
    0x0c: (o: RawBone) => { o.rotation = inp.f32(); },
    0x0d: (o: RawBone) => { o.scaleX = inp.f32(); },
    0x0e: (o: RawBone) => { o.scaleY = inp.f32(); },
    0x11: (o: RawBone) => { o.color = readClassAndObject() as ColorRef | null; },
    // Each shear axis is a pair: the setup value, then the pose the editor was showing when it saved.
    0x17: (o: RawBone) => { o.shearX = inp.f32(); },
    0x18: () => { inp.f32(); },
    0x19: (o: RawBone) => { o.shearY = inp.f32(); },
    0x1a: () => { inp.f32(); },
    0x1b: (o: RawBone) => { o.transformMode = inp.readEnumRef('TransformMode'); },
    0x1c: () => { inp.readStringRef(); },
    0x1d: () => { inp.bool(); },
    0x1e: () => { inp.bool(); },
    0x1f: () => { readClassAndObject(); },
    0x7e: () => { inp.bool(); },
  });

  Object.assign(SLOT_TAGS, {
    0x00: () => { inp.varInt(true); },
    0x01: (o: RawSlot) => { o.name = inp.readStringRef() ?? 'slot'; },
    0x02: (o: RawSlot) => { o.bone = inp.readRefObject<RawBone>(initBone)!; },
    0x03: () => { inp.bool(); },
    0x04: () => { readClassAndObject(); },
    0x05: (o: RawSlot) => { o.color = readClassAndObject() as ColorRef | null; },
    0x07: (o: RawSlot) => { o.blendMode = inp.readEnumRef('BlendMode'); },
    0x08: () => { readClassAndObject(); },
    0x09: (o: RawSlot) => { o.attachment = readClassAndObject() as RawAttachment | null; },
    0x0a: () => { readClassAndObject(); },
    0x0b: (o: RawSlot) => { o.darkColor = readClassAndObject() as ColorRef | null; },
    0x0c: (o: RawSlot) => { o.hasDarkColor = inp.bool(); },
    0x7e: () => { inp.bool(); },
  });

  const BASE_ATT: Record<number, (o: RawAttachment) => void> = {
    0x00: o => { o.slot = inp.readRefObject<RawSlot>(initSlot)!; },
    0x01: o => { o.name = inp.readStringRef() ?? 'attachment'; },
    0x02: o => { o.path = inp.readStringRef(); },
    0x04: o => { o.placeholder = inp.readRefObject<RawAttachment>(p => inp.readTagged(p, 'SkinPlaceholder', PLACEHOLDER_TAGS)); },
    0x05: o => { o.exported = inp.bool(); },
    0x20: o => { o.skin = inp.readRefObject<RawSkin>(sk => inp.readTagged(sk, 'Skin', SKIN_TAGS)); },
    0x21: () => { inp.bool(); },
    0x23: () => { readClassAndObject(); },
  };

  Object.assign(PLACEHOLDER_TAGS, BASE_ATT, {
    0x7d: () => { inp.bool(); },
  });

  Object.assign(REGION_TAGS, BASE_ATT, {
    0x06: (o: RawAttachment) => { o.x = inp.f32(); },
    0x07: (o: RawAttachment) => { o.y = inp.f32(); },
    0x08: (o: RawAttachment) => { o.scaleX = inp.f32(); },
    0x09: (o: RawAttachment) => { o.scaleY = inp.f32(); },
    0x0a: (o: RawAttachment) => { o.rotation = inp.f32(); },
    0x0b: (o: RawAttachment) => { o.width = inp.f32(); },
    0x0c: (o: RawAttachment) => { o.height = inp.f32(); },
    0x0d: (o: RawAttachment) => { o.path = inp.readStringRef(); },
    0x0e: (o: RawAttachment) => { o.color = readClassAndObject() as ColorRef | null; },
  });

  Object.assign(POINT_TAGS, BASE_ATT, {
    0x06: (o: RawAttachment) => { o.x = inp.f32(); },
    0x07: (o: RawAttachment) => { o.y = inp.f32(); },
    0x08: (o: RawAttachment) => { o.rotation = inp.f32(); },
    0x09: (o: RawAttachment) => { o.color = readClassAndObject() as ColorRef | null; },
  });

  Object.assign(MESH_TAGS, BASE_ATT, {
    0x07: (o: RawAttachment) => { o.hull = Math.max(0, Math.round(inp.varInt(false) / 2)); },
    0x08: (o: RawAttachment) => { o.edges = readClassAndObject() as number[] | null; },
    0x09: (o: RawAttachment) => { o.rotation = inp.f32(); },
    0x0a: (o: RawAttachment) => { o.scaleX = inp.f32(); },
    0x0b: (o: RawAttachment) => { o.scaleY = inp.f32(); },
    0x0c: (o: RawAttachment) => { o.uvs = readClassAndObject() as Float32Array | null; },
    0x0d: (o: RawAttachment) => { o.triangles = readClassAndObject() as Int16Array | null; },
    0x0e: (o: RawAttachment) => { o.path = inp.readStringRef(); },
    0x10: (o: RawAttachment) => { o.width = inp.f32(); },
    0x11: (o: RawAttachment) => { o.height = inp.f32(); },
    0x12: (o: RawAttachment) => { o.vertices = readClassAndObject() as Float32Array | null; },
    0x13: () => { inp.f32(); },
    0x14: () => { inp.f32(); },
    0x15: () => { inp.f32(); },
    0x1a: (o: RawAttachment) => { o.parentMesh = readClassAndObject() as RawAttachment | null; },
    0x1b: (o: RawAttachment) => { o.inheritDeform = inp.bool(); },
    0x1c: (o: RawAttachment) => { o.weights = readClassAndObject() as RawWeights | null; },
    0x1e: (o: RawAttachment) => { o.weighted = inp.bool(); },
    0x1f: (o: RawAttachment) => { o.color = readClassAndObject() as ColorRef | null; },
    0x22: () => { readClassAndObject(); },
  });

  Object.assign(CLIPPING_TAGS, MESH_TAGS, {
    0x0c: (o: RawAttachment) => { o.endSlot = inp.readRefObject<RawSlot>(initSlot); },
  });

  Object.assign(PATH_ATT_TAGS, MESH_TAGS, {
    0x0c: (o: RawAttachment) => { o.closed = inp.bool(); },
    0x0d: (o: RawAttachment) => { o.constantSpeed = inp.bool(); },
    0x0f: (o: RawAttachment) => {
      o.lengths = inp.readRefObject<number[]>(() => {
        const nPlus1 = inp.varInt(true);
        const arr: number[] = [];
        inp.refs[inp.refs.length - 1] = arr;
        for (let i = 0; i < Math.max(0, nPlus1 - 1); i++) arr.push(inp.f32());
        return arr;
      });
    },
  });

  Object.assign(SKIN_TAGS, {
    0x00: () => { inp.varInt(true); },
    0x01: (o: RawSkin) => { o.name = inp.readStringRef() ?? 'skin'; },
    0x02: (o: RawSkin) => { o.attachments = readClassAndObject() as RawAttachment[] | null; },
    0x03: () => { inp.bool(); },
    0x04: (o: RawSkin) => { o.exported = inp.bool(); },
    0x05: (o: RawSkin) => { o.folder = readClassAndObject() as FolderRef | null; },
    0x06: (o: RawSkin) => { o.bones = readClassAndObject() as RawBone[] | null; },
    0x07: (o: RawSkin) => { o.constraints = readClassAndObject() as RawConstraint[] | null; },
    0x08: () => { readClassAndObject(); },
    0x7e: () => { inp.bool(); },
  });

  Object.assign(MESH_WEIGHTS_TAGS, {
    0x00: () => { readClassAndObject(); },
    0x01: (o: RawWeights) => { o.bones = (readClassAndObject() as RawBone[]) ?? []; },
    0x02: (o: RawWeights) => { o.vertices = (readClassAndObject() as RawVertexWeight[]) ?? []; },
    0x03: () => { readClassAndObject(); },
  });

  Object.assign(VERTEX_WEIGHTS_TAGS, {
    0x00: () => { readClassAndObject(); },
    0x01: (o: RawWeights) => { o.bones = (readClassAndObject() as RawBone[]) ?? []; },
    0x02: (o: RawWeights) => { o.vertices = (readClassAndObject() as RawVertexWeight[]) ?? []; },
    0x03: () => {
      const c = inp.varInt(true);
      if (c !== 0) inp.readRefObject(() => {});
    },
  });

  Object.assign(VERTEX_WEIGHT_TAGS, {
    0x00: (o: RawVertexWeight) => { o.weights = (readClassAndObject() as Float32Array) ?? new Float32Array(0); },
    0x01: (o: RawVertexWeight) => { o.coords = (readClassAndObject() as Float32Array) ?? new Float32Array(0); },
  });

  Object.assign(IK_TAGS, {
    0x00: () => { inp.varInt(true); },
    0x01: (o: RawIkConstraint) => { o.name = inp.readStringRef() ?? 'ik'; },
    0x02: (o: RawIkConstraint) => { o.bones = (readClassAndObject() as RawBone[]) ?? []; },
    0x03: (o: RawIkConstraint) => { o.target = inp.readRefObject<RawBone>(initBone)!; },
    // Each setting that can be keyed is a pair: the setup value, and the pose the editor was showing when it saved.
    0x04: (o: RawIkConstraint) => { o.bendPositive = inp.varInt(false) >= 0; },
    0x05: (o: RawIkConstraint) => { o.mix = inp.f32(); },
    0x06: () => { inp.f32(); },
    0x08: () => { inp.varInt(false); },
    0x09: (o: RawIkConstraint) => { o.stretch = inp.bool(); },
    0x0a: () => { inp.bool(); },
    0x0b: (o: RawIkConstraint) => { o.compress = inp.bool(); },
    0x0c: () => { inp.bool(); },
    0x0d: (o: RawIkConstraint) => { o.uniform = inp.bool(); },
    0x0e: (o: RawIkConstraint) => { o.softness = inp.f32(); },
    0x0f: () => { inp.f32(); },
    0x16: (o: RawConstraint) => { o.skins = (readClassAndObject() as RawSkin[] | null) ?? []; },
  });

  Object.assign(TRANSFORM_TAGS, {
    0x00: () => { inp.varInt(true); },
    0x01: (o: RawTransformConstraint) => { o.name = inp.readStringRef() ?? 'transform'; },
    0x03: (o: RawTransformConstraint) => { o.target = inp.readRefObject<RawBone>(initBone)!; },
    0x04: (o: RawTransformConstraint) => { o.translateMix = inp.f32(); },
    0x05: () => { inp.f32(); },
    0x06: (o: RawTransformConstraint) => { o.offsetX = inp.f32(); },
    0x07: (o: RawTransformConstraint) => { o.offsetY = inp.f32(); },
    0x08: (o: RawTransformConstraint) => { o.rotateMix = inp.f32(); },
    0x09: () => { inp.f32(); },
    0x0a: (o: RawTransformConstraint) => { o.scaleMix = inp.f32(); },
    0x0b: () => { inp.f32(); },
    0x0c: (o: RawTransformConstraint) => { o.shearMix = inp.f32(); },
    0x0d: () => { inp.f32(); },
    0x0e: (o: RawTransformConstraint) => { o.offsetRotation = inp.f32(); },
    0x0f: () => { inp.bool(); },
    0x10: (o: RawTransformConstraint) => { o.offsetScaleX = inp.f32(); },
    0x11: (o: RawTransformConstraint) => { o.offsetScaleY = inp.f32(); },
    0x12: (o: RawTransformConstraint) => { o.offsetShearY = inp.f32(); },
    0x13: (o: RawTransformConstraint) => { o.bones = (readClassAndObject() as RawBone[]) ?? []; },
    0x14: (o: RawTransformConstraint) => { o.local = inp.bool(); },
    0x15: (o: RawTransformConstraint) => { o.relative = inp.bool(); },
    0x16: (o: RawConstraint) => { o.skins = (readClassAndObject() as RawSkin[] | null) ?? []; },
  });

  Object.assign(PATH_CONSTRAINT_TAGS, {
    0x00: () => { inp.varInt(true); },
    0x01: (o: RawPathConstraint) => { o.name = inp.readStringRef() ?? 'path'; },
    0x02: (o: RawPathConstraint) => { o.bones = (readClassAndObject() as RawBone[]) ?? []; },
    0x03: (o: RawPathConstraint) => { o.target = inp.readRefObject<RawSlot>(initSlot)!; },
    0x04: (o: RawPathConstraint) => { o.position = inp.f32(); },
    0x05: () => { inp.f32(); },
    0x06: (o: RawPathConstraint) => { o.translateMix = inp.f32(); },
    0x07: () => { inp.f32(); },
    0x08: (o: RawPathConstraint) => { o.rotateMix = inp.f32(); },
    0x09: () => { inp.f32(); },
    0x0a: (o: RawPathConstraint) => { o.offsetRotation = inp.f32(); },
    0x0b: () => { inp.bool(); },
    0x0c: (o: RawPathConstraint) => { o.spacing = inp.f32(); },
    0x0d: () => { inp.f32(); },
    0x0e: (o: RawPathConstraint) => { o.spacingMode = inp.readEnumRef('SpacingMode'); },
    0x0f: (o: RawPathConstraint) => { o.rotateMode = inp.readEnumRef('RotateMode'); },
    0x10: (o: RawPathConstraint) => { o.positionMode = inp.readEnumRef('PositionMode'); },
    0x11: () => { inp.bool(); },
    0x16: (o: RawConstraint) => { o.skins = (readClassAndObject() as RawSkin[] | null) ?? []; },
  });

  Object.assign(EVENT_TAGS, {
    0x00: () => { inp.varInt(true); },
    0x02: (o: RawEvent) => { o.name = inp.readStringRef() ?? 'event'; },
    0x03: (o: RawEvent) => { o.intVal = inp.varInt(false); },
    0x04: (o: RawEvent) => { o.floatVal = inp.f32(); },
    0x05: (o: RawEvent) => { o.strVal = inp.readStringRef(); },
    0x06: (o: RawEvent) => { o.audioPath = inp.readStringRef(); },
    0x07: () => { inp.bool(); },
    0x08: (o: RawEvent) => { o.volume = inp.f32(); },
    0x09: (o: RawEvent) => { o.balance = inp.f32(); },
    0x0a: () => { readClassAndObject(); },
  });

  Object.assign(EVENT_INST_TAGS, {
    0x01: (o: RawEventInstance) => { o.event = inp.readRefObject<RawEvent>(ev => inp.readTagged(ev, 'Event', EVENT_TAGS))!; },
    0x02: (o: RawEventInstance) => { o.intVal = inp.varInt(false); },
    0x03: (o: RawEventInstance) => { o.floatVal = inp.f32(); },
    0x04: (o: RawEventInstance) => { o.strVal = inp.readStringRef(); },
    0x05: (o: RawEventInstance) => { o.volume = inp.f32(); },
    0x06: (o: RawEventInstance) => { o.balance = inp.f32(); },
  });

  Object.assign(ANIMATION_TAGS, {
    0x00: () => { inp.varInt(true); },
    0x01: (o: RawAnimation) => { o.name = inp.readStringRef() ?? 'animation'; },
    0x02: (o: RawAnimation) => { o.groups = (readClassAndObject() as RawTimelineGroup[]) ?? []; },
    0x03: () => { inp.bool(); },
    0x05: (o: RawAnimation) => { o.exported = inp.bool(); },
    0x06: () => { inp.bool(); },
    0x07: () => { readClassAndObject(); },
  });

  Object.assign(TL_GROUP_TAGS, {
    0x00: () => { inp.readRefObject<RawAnimation>(a => inp.readTagged(a, 'Animation', ANIMATION_TAGS)); },
    0x01: (o: RawTimelineGroup) => { o.target = inp.readRefObject<RawBone>(initBone); },
    0x02: (o: RawTimelineGroup) => { o.timelines = (readClassAndObject() as RawChannelTimeline[]) ?? []; },
    0x04: () => { inp.bool(); },
  });

  Object.assign(CHANNEL_TL_TAGS, {
    0x00: () => { inp.readRefObject<RawTimelineGroup>(g => inp.readTagged(g, 'BoneTimelineGroup', TL_GROUP_TAGS)); },
    0x01: (o: RawChannelTimeline) => { o.channel = inp.readEnumRef('Channel'); },
    0x02: (o: RawChannelTimeline) => { o.keys = (readClassAndObject() as RawKeyframe[]) ?? []; },
    0x03: (o: RawChannelTimeline) => { o.slot = inp.readRefObject<RawSlot>(initSlot); },
    0x04: (o: RawChannelTimeline) => { o.event = inp.readRefObject<RawEvent>(ev => inp.readTagged(ev, 'Event', EVENT_TAGS)); },
    0x05: (o: RawChannelTimeline) => { o.attachment = readClassAndObject() as RawAttachment | null; },
    0x06: (o: RawChannelTimeline) => { o.constraint = readClassAndObject() as RawConstraint | null; },
    0x07: (o: RawChannelTimeline) => { o.transformConstraint = readClassAndObject() as RawTransformConstraint | null; },
    0x08: (o: RawChannelTimeline) => { o.pathConstraint = readClassAndObject() as RawPathConstraint | null; },
  });

  Object.assign(KEYFRAME_TAGS, {
    0x00: () => { inp.readRefObject(() => {}); },
    0x01: () => { inp.readRefObject(() => {}); },
    0x02: (o: RawKeyframe) => { o.frame = inp.f32(); },
    0x03: (o: RawKeyframe) => { o.curveType = inp.readEnumRef('CurveType'); },
    0x04: (o: RawKeyframe) => { o.cx1 = inp.f32(); },
    0x05: (o: RawKeyframe) => { o.cy1 = inp.f32(); },
    0x06: (o: RawKeyframe) => { o.cx2 = inp.f32(); },
    0x07: (o: RawKeyframe) => { o.cy2 = inp.f32(); },
    0x08: (o: RawKeyframe) => { const r = inp.f32WithBits(); o.v1 = r.f; o.v1Bits = r.u; },
    0x09: (o: RawKeyframe) => { const r = inp.f32WithBits(); o.v2 = r.f; o.v2Bits = r.u; },
    0x0a: (o: RawKeyframe) => { o.v3 = inp.f32(); },
    0x0b: (o: RawKeyframe) => { o.v4 = inp.f32(); },
    0x0d: (o: RawKeyframe) => { o.att = readClassAndObject() as RawAttachment | null; },
    0x0e: (o: RawKeyframe) => { o.eventInst = inp.readRefObject<RawEventInstance>(ei => inp.readTagged(ei, 'EventInstance', EVENT_INST_TAGS)); },
    0x0f: (o: RawKeyframe) => { o.objF = readClassAndObject(); },
    0x10: (o: RawKeyframe) => { o.obj10 = readClassAndObject(); },
    0x11: (o: RawKeyframe) => { o.f11 = inp.f32(); },
  });

  let skeletons: RawSkeleton[] = [];
  let fps = 30;
  inp.readRefObject<Record<string, unknown>>(() => {
    const count = inp.varInt(true);
    for (let i = 0; i < count; i++) {
      const tag = inp.varInt(true);
      if (tag === 0x00) skeletons = (readClassAndObject() as RawSkeleton[]) ?? [];
      else if (tag === 0x02) fps = inp.f32();
      else break; // skeletons (0x00) & fps (0x02) always come first on Project
    }
  });

  if (!Number.isFinite(fps) || fps <= 0) fps = 30;
  return { version, fps, skeletons };
}

const TRANSFORM_MODES: Record<number, string> = {
  1: 'normal',
  2: 'onlyTranslation',
  3: 'noRotationOrReflection',
  4: 'noScale',
  5: 'noScaleOrReflection',
};

const BLEND_MODES: Record<number, string> = {
  1: 'normal',
  2: 'additive',
  3: 'multiply',
  4: 'screen',
};

const POSITION_MODES: Record<number, string> = { 1: 'fixed', 2: 'percent' };
const SPACING_MODES: Record<number, string> = { 1: 'length', 2: 'fixed', 3: 'percent' };
const ROTATE_MODES: Record<number, string> = { 1: 'tangent', 2: 'chain', 3: 'chainScale' };

/**
 * The attachments, skins and animations of a skeleton that Spine does not export. The JSON of
 * skeletonToSpine38Json lists them all the same, so that they can be edited and are still there after a save.
 */
export function spine38NotExported(sk: RawSkeleton): Spine38NotExported {
  const keyOf = (att: RawAttachment): string => att.placeholder ? att.placeholder.name : att.name;
  const hidden = (att: RawAttachment): boolean => att.exported === false && Boolean(att.slot) && att.__class !== 'SkinPlaceholder';
  return {
    attachments: [
      ...sk.defaultAttachments.filter(att => !att.skin && hidden(att)).map(att => ({ skin: null, slot: att.slot.name, key: keyOf(att) })),
      ...sk.skins.flatMap(skin => (skin.attachments ?? []).filter(hidden)
        .map(att => ({ skin: skinFullName(skin), slot: att.slot.name, key: keyOf(att) }))),
    ],
    skins: sk.skins.filter(skin => skin.exported === false).map(skinFullName),
    animations: sk.animations.filter(animation => animation.exported === false).map(animation => animation.name),
  };
}

/**
 * The bones of every attachment that is bound to more than one, in bind order. Spine lists the bones in its Weights
 * view in that order and sorts the triangles of a mesh by it, and its JSON names only the bones that weigh on a
 * vertex. With `withVertices` also what the project stores per vertex, for a save that has to keep it.
 */
export function spine38Bindings(sk: RawSkeleton, withVertices = false): Spine38Binding[] {
  const all = [
    ...sk.defaultAttachments.filter(att => !att.skin).map(att => ({ att, skin: null as string | null })),
    ...sk.skins.flatMap(skin => (skin.attachments ?? []).map(att => ({ att, skin: skinFullName(skin) as string | null }))),
  ];
  return all.flatMap(({ att, skin }): Spine38Binding[] => {
    const weights = att.weights;
    if (!weights || weights.bones.length < 2 || att.weighted === false || !att.slot || att.__class === 'SkinPlaceholder') return [];
    const bones = weights.bones.map(bone => bone.name);
    const idle = bones.filter((_, k) => weights.vertices.every(vertex => !vertex.weights[k]));
    return [{
      skin, slot: att.slot.name, key: att.placeholder ? att.placeholder.name : att.name, bones, idle,
      ...(withVertices ? { vertices: weights.vertices.map(vertex => ({ weights: Array.from(vertex.weights), coords: Array.from(vertex.coords) })) } : {}),
    }];
  });
}

/**
 * The skins each skin constraint of a skeleton is bound to. Spine exports a constraint as a skin constraint when
 * it is bound to a skin, also when that skin does not list it, which is how Spine's project import leaves it.
 */
export function spine38ConstraintSkins(sk: RawSkeleton): Spine38ConstraintSkins {
  const bound = (constraints: readonly RawConstraint[]): Record<string, string[]> => Object.fromEntries(
    constraints.filter(c => c.skins?.length).map(c => [c.name, c.skins!.map(skinFullName)]));
  return { ik: bound(sk.ik), transform: bound(sk.transform), path: bound(sk.path) };
}

/** The name of a skin as Spine's JSON gives it: its folders, then its own name. */
export function skinFullName(skin: RawSkin): string {
  const parts = [skin.name];
  let folder = skin.folder;
  while (folder) {
    if (folder.name) parts.unshift(folder.name);
    folder = folder.parent;
  }
  return parts.join('/');
}

function applyCurve(out: Record<string, unknown>, key: RawKeyframe): void {
  const ord = key.curveType?.ordinal ?? 1;
  if (ord === 3) {
    out.curve = 'stepped';
  } else if (ord === 2) {
    out.curve = shortestFloat32(key.cx1 ?? 0);
    if (shortestFloat32(key.cy1 ?? 0) !== 0) out.c2 = shortestFloat32(key.cy1 ?? 0);
    if (shortestFloat32(key.cx2 ?? 1) !== 1) out.c3 = shortestFloat32(key.cx2 ?? 1);
    if (shortestFloat32(key.cy2 ?? 1) !== 1) out.c4 = shortestFloat32(key.cy2 ?? 1);
  }
}

function unpackLibgdxRgbaHex(bits: number, alphaFloat: number): string {
  const r = bits & 0xff;
  const g = (bits >>> 8) & 0xff;
  const b = (bits >>> 16) & 0xff;
  const a = Math.max(0, Math.min(255, Math.round(alphaFloat * 255)));
  return [r, g, b, a].map(v => v.toString(16).padStart(2, '0')).join('');
}

function unpackLibgdxRgbHex(bits: number): string {
  const r = bits & 0xff;
  const g = (bits >>> 8) & 0xff;
  const b = (bits >>> 16) & 0xff;
  return [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}

// These coordinates and offsets go back into native Float32 arrays. Rounding
// intermediate values can change the mesh or a deform key on each save.
function serializeVertexList(
  att: RawAttachment,
  vertexCount: number,
  boneIndex: ReadonlyMap<RawBone, number>,
): number[] {
  const weights = att.weights && att.weights.bones.length > 0 && att.weights.vertices.length === vertexCount ? att.weights : null;
  if (weights && att.weighted !== false) {
    const vertices: number[] = [];
    for (let v = 0; v < vertexCount; v++) {
      const vw = weights.vertices[v];
      const entries: [number, number, number, number][] = [];
      for (let k = 0; k < weights.bones.length; k++) {
        // Spine exports every bone with a weight other than zero, also a negative or tiny one.
        const w = vw.weights[k] ?? 0;
        if (w === 0) continue;
        const bIdx = boneIndex.get(weights.bones[k]) ?? 0;
        entries.push([bIdx, vw.coords[k * 2] ?? 0, vw.coords[k * 2 + 1] ?? 0, w]);
      }
      if (entries.length === 0) {
        const bIdx = boneIndex.get(weights.bones[0]) ?? 0;
        entries.push([bIdx, vw.coords[0] ?? 0, vw.coords[1] ?? 0, 1]);
      }
      vertices.push(entries.length);
      for (const e of entries) vertices.push(e[0], e[1], e[2], e[3]);
    }
    return vertices;
  }
  // Spine keeps the setup positions of an unweighted attachment in its one-bone weights and exports
  // those. The plain vertex array is not updated when vertices are moved afterwards.
  if (weights && weights.bones.length === 1) return weights.vertices.flatMap(vw => [vw.coords[0] ?? 0, vw.coords[1] ?? 0]);
  return Array.from(att.vertices ?? []);
}

/**
 * `name` when the attachment is not named like its key in the skin, `path` when it shows another image than its
 * name says. Spine exports the two apart; an attachment of a named skin has a key that is not its name.
 */
function attachmentNames(att: RawAttachment, keyName: string): { name?: string; path?: string } {
  const names: { name?: string; path?: string } = {};
  if (att.name && att.name !== keyName) names.name = att.name;
  if (att.path && att.path.trim() && att.path !== att.name) names.path = att.path;
  return names;
}

function serializeAttachment(
  att: RawAttachment,
  keyName: string,
  boneIndex: ReadonlyMap<RawBone, number>,
  skinByRef: ReadonlyMap<RawSkin, string>,
): Record<string, unknown> | null {
  if (att.__class === 'RegionAttachment') {
    const out: Record<string, unknown> = { ...attachmentNames(att, keyName) };
    if (att.x) out.x = shortestFloat32(att.x);
    if (att.y) out.y = shortestFloat32(att.y);
    if (att.scaleX !== undefined && shortestFloat32(att.scaleX) !== 1) out.scaleX = shortestFloat32(att.scaleX);
    if (att.scaleY !== undefined && shortestFloat32(att.scaleY) !== 1) out.scaleY = shortestFloat32(att.scaleY);
    if (att.rotation) out.rotation = shortestFloat32(att.rotation);
    out.width = Math.max(1, Math.round(att.width ?? 32));
    out.height = Math.max(1, Math.round(att.height ?? 32));
    if (att.color && att.color.hex !== 'ffffffff') out.color = att.color.hex;
    return out;
  }

  if (att.__class === 'PointAttachment') {
    const out: Record<string, unknown> = { ...attachmentNames(att, keyName), type: 'point' };
    if (att.x) out.x = shortestFloat32(att.x);
    if (att.y) out.y = shortestFloat32(att.y);
    if (att.rotation) out.rotation = shortestFloat32(att.rotation);
    if (att.color && att.color.hex !== 'f1f100ff' && att.color.hex !== 'ffffffff') out.color = att.color.hex;
    return out;
  }

  if (att.__class === 'BoundingBoxAttachment' || att.__class === 'ClippingAttachment' || att.__class === 'PathAttachment') {
    const vertexCount = att.vertices ? Math.floor(att.vertices.length / 2) : (att.weights?.vertices.length ?? 0);
    const vertices = serializeVertexList(att, vertexCount, boneIndex);
    if (att.__class === 'BoundingBoxAttachment') {
      const out: Record<string, unknown> = { ...attachmentNames(att, keyName), type: 'boundingbox', vertexCount, vertices };
      if (att.color && att.color.hex !== '60ef00ff' && att.color.hex !== 'ffffffff') out.color = att.color.hex;
      return out;
    }
    if (att.__class === 'ClippingAttachment') {
      const out: Record<string, unknown> = { ...attachmentNames(att, keyName), type: 'clipping', vertexCount, vertices };
      if (att.endSlot) out.end = att.endSlot.name;
      if (att.color && att.color.hex !== 'ce3a3aff' && att.color.hex !== 'ffffffff') out.color = att.color.hex;
      return out;
    }
    const out: Record<string, unknown> = { ...attachmentNames(att, keyName), type: 'path', vertexCount, vertices };
    if (att.closed) out.closed = true;
    if (att.constantSpeed === false) out.constantSpeed = false;
    if (att.lengths && att.lengths.length > 0) out.lengths = att.lengths.map(v => shortestFloat32(v));
    if (att.color && att.color.hex !== 'ff7f00ff' && att.color.hex !== 'ffffffff') out.color = att.color.hex;
    return out;
  }

  if (att.__class === 'MeshAttachment') {
    if (att.parentMesh) {
      const out: Record<string, unknown> = { ...attachmentNames(att, keyName), type: 'linkedmesh' };
      const parentKey = att.parentMesh.placeholder ? att.parentMesh.placeholder.name : att.parentMesh.name;
      out.parent = parentKey;
      if (att.parentMesh.skin) {
        const parentSkinName = skinByRef.get(att.parentMesh.skin);
        if (parentSkinName && parentSkinName !== 'default') out.skin = parentSkinName;
      }
      if (att.inheritDeform === false) out.deform = false;
      if (att.color && att.color.hex !== 'ffffffff') out.color = att.color.hex;
      if (att.width) out.width = Math.round(att.width);
      if (att.height) out.height = Math.round(att.height);
      return out;
    }

    const uvs = Array.from(att.uvs ?? []);
    const triangles = Array.from(att.triangles ?? [], v => Number(v));
    const vertexCount = uvs.length / 2;
    const vertices = serializeVertexList(att, vertexCount, boneIndex);
    const hull = att.hull && att.hull >= 3 ? att.hull : Math.max(3, vertexCount);
    const out: Record<string, unknown> = {
      ...attachmentNames(att, keyName),
      type: 'mesh',
      uvs,
      triangles,
      vertices,
      hull,
    };
    if (att.edges && att.edges.length > 0) out.edges = att.edges.map(index => index * 2);
    if (att.color && att.color.hex !== 'ffffffff') out.color = att.color.hex;
    if (att.width) out.width = Math.round(att.width);
    if (att.height) out.height = Math.round(att.height);
    return out;
  }

  return null;
}

function serializeDeformKey(
  att: RawAttachment,
  key: RawKeyframe,
  fps: number,
): Record<string, unknown> {
  const item: Record<string, unknown> = {};
  const t = key.frame / fps;
  if (t !== 0) item.time = t;

  const deform = key.obj10 as DeformRef | null;
  if (deform && deform.__class === 'DeformVertices' && deform.values.length > 0) {
    const raw = deform.values;
    const vertexCount = att.uvs ? att.uvs.length / 2 : (att.vertices ? Math.floor(att.vertices.length / 2) : (att.weights?.vertices.length ?? 0));
    const isWeighted = att.weighted !== false && Boolean(att.weights && att.weights.bones.length > 0 && att.weights.vertices.length === vertexCount);
    let values: number[];
    if (isWeighted && att.weights && raw.length === vertexCount * att.weights.bones.length * 2) {
      const numBones = att.weights.bones.length;
      values = [];
      for (let v = 0; v < vertexCount; v++) {
        const vw = att.weights.vertices[v];
        let pushed = false;
        for (let b = 0; b < numBones; b++) {
          if ((vw.weights[b] ?? 0) === 0) continue;
          const base = (v * numBones + b) * 2;
          values.push(raw[base] ?? 0, raw[base + 1] ?? 0);
          pushed = true;
        }
        if (!pushed) {
          const base = v * numBones * 2;
          values.push(raw[base] ?? 0, raw[base + 1] ?? 0);
        }
      }
    } else {
      values = Array.from(raw);
    }

    let start = 0;
    while (start < values.length && values[start] === 0) start++;
    let end = values.length;
    while (end > start && values[end - 1] === 0) end--;
    if (start < end) {
      if (start > 0) item.offset = start;
      item.vertices = values.slice(start, end);
    }
  }

  applyCurve(item, key);
  return item;
}

export function skeletonToSpine38Json(sk: RawSkeleton, version: string, fps: number, resolvedImagesDir: string): Record<string, unknown> {
  const orderedBones: RawBone[] = [];
  const visitedBones = new Set<RawBone>();
  const visitBone = (b: RawBone) => {
    if (visitedBones.has(b)) return;
    if (b.parent) visitBone(b.parent);
    visitedBones.add(b);
    orderedBones.push(b);
  };
  for (const b of sk.bones) visitBone(b);
  const boneIndex = new Map<RawBone, number>(orderedBones.map((b, i) => [b, i]));

  const bonesJson = orderedBones.map(b => {
    const out: Record<string, unknown> = { name: b.name };
    if (b.parent) out.parent = b.parent.name;
    if (b.length) out.length = shortestFloat32(b.length);
    if (b.x) out.x = shortestFloat32(b.x);
    if (b.y) out.y = shortestFloat32(b.y);
    if (b.rotation) out.rotation = shortestFloat32(b.rotation);
    if (b.scaleX !== undefined && shortestFloat32(b.scaleX) !== 1) out.scaleX = shortestFloat32(b.scaleX);
    if (b.scaleY !== undefined && shortestFloat32(b.scaleY) !== 1) out.scaleY = shortestFloat32(b.scaleY);
    if (b.shearX) out.shearX = shortestFloat32(b.shearX);
    if (b.shearY) out.shearY = shortestFloat32(b.shearY);
    const tf = TRANSFORM_MODES[b.transformMode?.ordinal ?? 1] ?? 'normal';
    if (tf !== 'normal') out.transform = tf;
    if (b.color) out.color = b.color.hex;
    return out;
  });

  const slotSet = new Set<RawSlot>(sk.slots);
  for (const att of sk.defaultAttachments) if (att.slot) slotSet.add(att.slot);
  for (const skin of sk.skins) for (const att of skin.attachments ?? []) if (att.slot) slotSet.add(att.slot);
  const orderedSlots = [...slotSet];

  const slotsJson = orderedSlots.map(s => {
    const out: Record<string, unknown> = { name: s.name, bone: s.bone.name };
    if (s.color && s.color.hex !== 'ffffffff') out.color = s.color.hex;
    if (s.hasDarkColor && s.darkColor) out.dark = s.darkColor.hex.slice(0, 6);
    if (s.attachment) {
      out.attachment = s.attachment.__class === 'SkinPlaceholder'
        ? s.attachment.name
        : (s.attachment.placeholder ? s.attachment.placeholder.name : s.attachment.name);
    }
    const blend = BLEND_MODES[s.blendMode?.ordinal ?? 1] ?? 'normal';
    if (blend !== 'normal') out.blend = blend;
    return out;
  });

  const skinByRef = new Map<RawSkin, string>();
  for (const skin of sk.skins) skinByRef.set(skin, skinFullName(skin));

  const defaultMap: Record<string, Record<string, unknown>> = {};
  for (const att of sk.defaultAttachments) {
    if (!att.slot || att.skin || att.__class === 'SkinPlaceholder') continue;
    const keyName = att.placeholder ? att.placeholder.name : att.name;
    const serialized = serializeAttachment(att, keyName, boneIndex, skinByRef);
    if (!serialized) continue;
    (defaultMap[att.slot.name] ??= {})[keyName] = serialized;
  }
  const skinsJson: Record<string, unknown>[] = [{ name: 'default', attachments: defaultMap }];

  for (const skin of sk.skins) {
    const fullName = skinByRef.get(skin)!;
    const attMap: Record<string, Record<string, unknown>> = {};
    for (const att of skin.attachments ?? []) {
      if (!att.slot || att.__class === 'SkinPlaceholder') continue;
      const keyName = att.placeholder ? att.placeholder.name : att.name;
      const serialized = serializeAttachment(att, keyName, boneIndex, skinByRef);
      if (!serialized) continue;
      (attMap[att.slot.name] ??= {})[keyName] = serialized;
    }
    const entry: Record<string, unknown> = { name: fullName };
    if (skin.bones && skin.bones.length > 0) entry.bones = skin.bones.map(b => b.name);
    const ikNames = (skin.constraints ?? []).filter(c => c.__class === 'IkConstraint').map(c => c.name);
    const tfNames = (skin.constraints ?? []).filter(c => c.__class === 'TransformConstraint').map(c => c.name);
    const pathNames = (skin.constraints ?? []).filter(c => c.__class === 'PathConstraint').map(c => c.name);
    if (ikNames.length > 0) entry.ik = ikNames;
    if (tfNames.length > 0) entry.transform = tfNames;
    if (pathNames.length > 0) entry.path = pathNames;
    if (Object.keys(attMap).length > 0) entry.attachments = attMap;
    skinsJson.push(entry);
  }

  const constraintOrder = new Map<RawConstraint, number>();
  (sk.constraints ?? []).forEach((c, idx) => constraintOrder.set(c, idx));

  const ikJson = (sk.ik ?? []).map(c => {
    const out: Record<string, unknown> = {
      name: c.name,
      order: constraintOrder.get(c) ?? 0,
      bones: c.bones.map(b => b.name),
      target: c.target.name,
    };
    if (c.mix !== undefined && shortestFloat32(c.mix) !== 1) out.mix = shortestFloat32(c.mix);
    if (c.softness) out.softness = shortestFloat32(c.softness);
    if (!c.bendPositive) out.bendPositive = false;
    if (c.compress) out.compress = true;
    if (c.stretch) out.stretch = true;
    if (c.uniform) out.uniform = true;
    if (c.skins?.length) out.skin = true;
    return out;
  });

  const transformJson = (sk.transform ?? []).map(c => {
    const out: Record<string, unknown> = {
      name: c.name,
      order: constraintOrder.get(c) ?? 0,
      bones: c.bones.map(b => b.name),
      target: c.target.name,
    };
    if (c.local) out.local = true;
    if (c.relative) out.relative = true;
    if (c.offsetRotation) out.rotation = shortestFloat32(c.offsetRotation);
    if (c.offsetX) out.x = shortestFloat32(c.offsetX);
    if (c.offsetY) out.y = shortestFloat32(c.offsetY);
    if (c.offsetScaleX) out.scaleX = shortestFloat32(c.offsetScaleX);
    if (c.offsetScaleY) out.scaleY = shortestFloat32(c.offsetScaleY);
    if (c.offsetShearY) out.shearY = shortestFloat32(c.offsetShearY);
    if (c.rotateMix !== undefined && shortestFloat32(c.rotateMix) !== 1) out.rotateMix = shortestFloat32(c.rotateMix);
    if (c.translateMix !== undefined && shortestFloat32(c.translateMix) !== 1) out.translateMix = shortestFloat32(c.translateMix);
    if (c.scaleMix !== undefined && shortestFloat32(c.scaleMix) !== 1) out.scaleMix = shortestFloat32(c.scaleMix);
    if (c.shearMix !== undefined && shortestFloat32(c.shearMix) !== 1) out.shearMix = shortestFloat32(c.shearMix);
    if (c.skins?.length) out.skin = true;
    return out;
  });

  const pathJson = (sk.path ?? []).map(c => {
    const out: Record<string, unknown> = {
      name: c.name,
      order: constraintOrder.get(c) ?? 0,
      bones: c.bones.map(b => b.name),
      target: c.target.name,
    };
    const posMode = POSITION_MODES[c.positionMode?.ordinal ?? 2] ?? 'percent';
    const spcMode = SPACING_MODES[c.spacingMode?.ordinal ?? 1] ?? 'length';
    const rotMode = ROTATE_MODES[c.rotateMode?.ordinal ?? 1] ?? 'tangent';
    if (posMode !== 'percent') out.positionMode = posMode;
    if (spcMode !== 'length') out.spacingMode = spcMode;
    if (rotMode !== 'tangent') out.rotateMode = rotMode;
    if (c.offsetRotation) out.rotation = shortestFloat32(c.offsetRotation);
    if (c.position) out.position = shortestFloat32(c.position);
    if (c.spacing) out.spacing = shortestFloat32(c.spacing);
    if (c.rotateMix !== undefined && shortestFloat32(c.rotateMix) !== 1) out.rotateMix = shortestFloat32(c.rotateMix);
    if (c.translateMix !== undefined && shortestFloat32(c.translateMix) !== 1) out.translateMix = shortestFloat32(c.translateMix);
    if (c.skins?.length) out.skin = true;
    return out;
  });

  const eventsMap = new Map<string, RawEvent>();
  for (const ev of sk.events ?? []) eventsMap.set(ev.name, ev);
  for (const anim of sk.animations ?? []) {
    for (const g of anim.groups ?? []) {
      for (const tl of g.timelines ?? []) {
        if (tl.event) eventsMap.set(tl.event.name, tl.event);
        for (const k of tl.keys ?? []) if (k.eventInst?.event) eventsMap.set(k.eventInst.event.name, k.eventInst.event);
      }
    }
  }
  const eventsJson: Record<string, Record<string, unknown>> = {};
  for (const [name, ev] of eventsMap) {
    const out: Record<string, unknown> = {};
    if (ev.intVal) out.int = ev.intVal;
    if (ev.floatVal) out.float = shortestFloat32(ev.floatVal);
    if (ev.strVal) out.string = ev.strVal;
    if (ev.audioPath) {
      out.audio = ev.audioPath;
      if (ev.volume !== undefined && shortestFloat32(ev.volume) !== 1) out.volume = shortestFloat32(ev.volume);
      if (ev.balance) out.balance = shortestFloat32(ev.balance);
    }
    eventsJson[name] = out;
  }

  const animationsJson: Record<string, unknown> = {};
  for (const anim of sk.animations ?? []) {
    const bonesAnim: Record<string, Record<string, unknown[]>> = {};
    const slotsAnim: Record<string, Record<string, unknown[]>> = {};
    const ikAnim: Record<string, unknown[]> = {};
    const transformAnim: Record<string, unknown[]> = {};
    const pathAnim: Record<string, Record<string, unknown[]>> = {};
    const deformAnim: Record<string, Record<string, Record<string, unknown[]>>> = {};
    const eventsAnim: Record<string, unknown>[] = [];
    const drawOrderAnim: Record<string, unknown>[] = [];

    for (const g of anim.groups ?? []) {
      for (const tl of g.timelines ?? []) {
        const keys = [...(tl.keys ?? [])].sort((a, b) => a.frame - b.frame);
        if (keys.length === 0) continue;
        const ord = tl.channel?.ordinal ?? -1;

        if ((ord === 26 || ord === 25 || ord === 24 || ord === 68) && g.target) {
          const boneName = g.target.name;
          if (ord === 26) {
            const list = keys.map(k => {
              const item: Record<string, unknown> = {};
              const t = k.frame / fps;
              if (t !== 0) item.time = t;
              const angle = shortestFloat32(k.v1 ?? 0);
              if (angle !== 0) item.angle = angle;
              applyCurve(item, k);
              return item;
            });
            (bonesAnim[boneName] ??= {}).rotate = list;
          } else if (ord === 25 || ord === 68) {
            const chName = ord === 25 ? 'translate' : 'shear';
            const list = keys.map(k => {
              const item: Record<string, unknown> = {};
              const t = k.frame / fps;
              if (t !== 0) item.time = t;
              const x = shortestFloat32(k.v1 ?? 0), y = shortestFloat32(k.v2 ?? 0);
              if (x !== 0) item.x = x;
              if (y !== 0) item.y = y;
              applyCurve(item, k);
              return item;
            });
            (bonesAnim[boneName] ??= {})[chName] = list;
          } else if (ord === 24) {
            const list = keys.map(k => {
              const item: Record<string, unknown> = {};
              const t = k.frame / fps;
              if (t !== 0) item.time = t;
              const x = shortestFloat32(k.v1 ?? 1), y = shortestFloat32(k.v2 ?? 1);
              if (x !== 1) item.x = x;
              if (y !== 1) item.y = y;
              applyCurve(item, k);
              return item;
            });
            (bonesAnim[boneName] ??= {}).scale = list;
          }
        } else if (ord === 27 && tl.slot) {
          const list = keys.map(k => {
            const item: Record<string, unknown> = {};
            const t = k.frame / fps;
            if (t !== 0) item.time = t;
            item.name = k.att
              ? (k.att.__class === 'SkinPlaceholder' ? k.att.name : (k.att.placeholder ? k.att.placeholder.name : k.att.name))
              : null;
            return item;
          });
          (slotsAnim[tl.slot.name] ??= {}).attachment = list;
        } else if (ord === 81 && tl.slot) {
          if (tl.slot.hasDarkColor) {
            const list = keys.map(k => {
              const item: Record<string, unknown> = {};
              const t = k.frame / fps;
              if (t !== 0) item.time = t;
              item.light = unpackLibgdxRgbaHex(k.v1Bits ?? 0, k.v3 ?? 1);
              item.dark = unpackLibgdxRgbHex(k.v2Bits ?? 0);
              applyCurve(item, k);
              return item;
            });
            (slotsAnim[tl.slot.name] ??= {}).twoColor = list;
          } else {
            const list = keys.map(k => {
              const item: Record<string, unknown> = {};
              const t = k.frame / fps;
              if (t !== 0) item.time = t;
              item.color = unpackLibgdxRgbaHex(k.v1Bits ?? 0, k.v3 ?? 1);
              applyCurve(item, k);
              return item;
            });
            (slotsAnim[tl.slot.name] ??= {}).color = list;
          }
        } else if (ord === 40) {
          for (const k of keys) {
            const item: Record<string, unknown> = {};
            const t = k.frame / fps;
            if (t !== 0) item.time = t;
            const offsets = Array.isArray(k.objF) ? (k.objF as RawDrawOrderOffset[]) : [];
            if (offsets.length > 0) item.offsets = offsets.map(o => ({ slot: o.slot.name, offset: o.offset }));
            drawOrderAnim.push(item);
          }
        } else if (ord === 36) {
          for (const k of keys) {
            const inst = k.eventInst;
            const ev = inst?.event ?? tl.event;
            if (!ev) continue;
            const item: Record<string, unknown> = { name: ev.name };
            const t = k.frame / fps;
            if (t !== 0) item.time = t;
            if (inst) {
              if (inst.intVal !== ev.intVal) item.int = inst.intVal;
              if (shortestFloat32(inst.floatVal) !== shortestFloat32(ev.floatVal)) item.float = shortestFloat32(inst.floatVal);
              if (inst.strVal !== null && inst.strVal !== ev.strVal) item.string = inst.strVal;
              if (ev.audioPath && inst.volume !== ev.volume) item.volume = shortestFloat32(inst.volume);
              if (ev.audioPath && inst.balance !== ev.balance) item.balance = shortestFloat32(inst.balance);
            }
            eventsAnim.push(item);
          }
        } else if (ord === 57 && tl.constraint && tl.constraint.__class === 'IkConstraint') {
          const list = keys.map(k => {
            const item: Record<string, unknown> = {};
            const t = k.frame / fps;
            if (t !== 0) item.time = t;
            const mix = shortestFloat32(k.v1 ?? 1);
            if (mix !== 1) item.mix = mix;
            if (k.f11) item.softness = shortestFloat32(k.f11);
            if ((k.v2 ?? 1) < 0) item.bendPositive = false;
            if (k.v4) item.compress = true;
            if (k.v3) item.stretch = true;
            applyCurve(item, k);
            return item;
          });
          ikAnim[tl.constraint.name] = list;
        } else if (ord === 67 && tl.transformConstraint) {
          const list = keys.map(k => {
            const item: Record<string, unknown> = {};
            const t = k.frame / fps;
            if (t !== 0) item.time = t;
            const rot = shortestFloat32(k.v1 ?? 1);
            const tr = shortestFloat32(k.v2 ?? 1);
            const sc = shortestFloat32(k.v3 ?? 1);
            const sh = shortestFloat32(k.v4 ?? 1);
            if (rot !== 1) item.rotateMix = rot;
            if (tr !== 1) item.translateMix = tr;
            if (sc !== 1) item.scaleMix = sc;
            if (sh !== 1) item.shearMix = sh;
            applyCurve(item, k);
            return item;
          });
          transformAnim[tl.transformConstraint.name] = list;
        } else if ((ord === 73 || ord === 74 || ord === 75) && tl.pathConstraint) {
          const pcName = tl.pathConstraint.name;
          if (ord === 74) {
            (pathAnim[pcName] ??= {}).position = keys.map(k => {
              const item: Record<string, unknown> = {};
              const t = k.frame / fps;
              if (t !== 0) item.time = t;
              const pos = shortestFloat32(k.v1 ?? 0);
              if (pos !== 0) item.position = pos;
              applyCurve(item, k);
              return item;
            });
          } else if (ord === 73) {
            (pathAnim[pcName] ??= {}).spacing = keys.map(k => {
              const item: Record<string, unknown> = {};
              const t = k.frame / fps;
              if (t !== 0) item.time = t;
              const sp = shortestFloat32(k.v1 ?? 0);
              if (sp !== 0) item.spacing = sp;
              applyCurve(item, k);
              return item;
            });
          } else {
            (pathAnim[pcName] ??= {}).mix = keys.map(k => {
              const item: Record<string, unknown> = {};
              const t = k.frame / fps;
              if (t !== 0) item.time = t;
              const rot = shortestFloat32(k.v1 ?? 1);
              const tr = shortestFloat32(k.v2 ?? 1);
              if (rot !== 1) item.rotateMix = rot;
              if (tr !== 1) item.translateMix = tr;
              applyCurve(item, k);
              return item;
            });
          }
        } else if (ord === 51 && tl.slot && tl.attachment) {
          const skinName = tl.attachment.skin ? (skinByRef.get(tl.attachment.skin) ?? 'default') : 'default';
          const keyName = tl.attachment.placeholder ? tl.attachment.placeholder.name : tl.attachment.name;
          const list = keys.map(k => serializeDeformKey(tl.attachment!, k, fps));
          ((deformAnim[skinName] ??= {})[tl.slot.name] ??= {})[keyName] = list;
        }
      }
    }

    eventsAnim.sort((a, b) => Number(a.time ?? 0) - Number(b.time ?? 0));
    drawOrderAnim.sort((a, b) => Number(a.time ?? 0) - Number(b.time ?? 0));

    const animOut: Record<string, unknown> = {};
    if (Object.keys(slotsAnim).length > 0) animOut.slots = slotsAnim;
    if (Object.keys(bonesAnim).length > 0) animOut.bones = bonesAnim;
    if (Object.keys(ikAnim).length > 0) animOut.ik = ikAnim;
    if (Object.keys(transformAnim).length > 0) animOut.transform = transformAnim;
    if (Object.keys(pathAnim).length > 0) animOut.path = pathAnim;
    if (Object.keys(deformAnim).length > 0) animOut.deform = deformAnim;
    if (drawOrderAnim.length > 0) animOut.drawOrder = drawOrderAnim;
    if (eventsAnim.length > 0) animOut.events = eventsAnim;
    animationsJson[anim.name] = animOut;
  }

  const skeletonMeta: Record<string, unknown> = {
    spine: version,
    fps: shortestFloat32(fps),
    images: resolvedImagesDir,
  };
  if (sk.bounds) {
    skeletonMeta.x = shortestFloat32(sk.bounds.x);
    skeletonMeta.y = shortestFloat32(sk.bounds.y);
    skeletonMeta.width = shortestFloat32(sk.bounds.w);
    skeletonMeta.height = shortestFloat32(sk.bounds.h);
  }
  if (sk.audioPath) skeletonMeta.audio = sk.audioPath;
  // What the project knows and Spine's JSON has no place for. Bonework keeps it in the document: for its own
  // export, which leaves out what Spine would, and for a save, which binds the bones the way they were.
  const notExported = spine38NotExported(sk), bindings = spine38Bindings(sk);
  const projectData: Record<string, unknown> = {};
  if (notExported.attachments.length + notExported.skins.length + notExported.animations.length > 0) projectData.notExported = notExported;
  if (bindings.length > 0) projectData.bindings = bindings;
  if (Object.keys(projectData).length > 0) skeletonMeta.bonework = projectData;

  const root: Record<string, unknown> = {
    skeleton: skeletonMeta,
    bones: bonesJson,
    slots: slotsJson,
  };
  if (ikJson.length > 0) root.ik = ikJson;
  if (transformJson.length > 0) root.transform = transformJson;
  if (pathJson.length > 0) root.path = pathJson;
  root.skins = skinsJson;
  if (Object.keys(eventsJson).length > 0) root.events = eventsJson;
  root.animations = animationsJson;
  return root;
}

export async function resolveImagesFolder(projectPath: string, rawImagesPath: string | null): Promise<string> {
  const baseDir = dirname(projectPath);
  const trimmed = (rawImagesPath ?? '').trim().replaceAll('\\', '/');
  const rel = trimmed.length > 0 ? trimmed : 'images';
  const candidate = resolve(baseDir, rel);
  try {
    if ((await stat(candidate)).isDirectory()) return candidate.replace(/\\/g, '/');
  } catch {
    // On case-sensitive filesystems (macOS/Linux), try case-insensitive folder match in baseDir (e.g. 'Images' vs 'images').
  }
  try {
    const entries = await readdir(baseDir, { withFileTypes: true });
    const cleanRel = rel.replace(/^[./\\]+|[./\\]+$/g, '').toLowerCase();
    const matched = entries.find(e => e.isDirectory() && (e.name.toLowerCase() === cleanRel || e.name.toLowerCase() === 'images'));
    if (matched) return resolve(baseDir, matched.name).replace(/\\/g, '/');
  } catch {
    // Ignore directory listing errors.
  }
  return candidate.replace(/\\/g, '/');
}

/**
 * Import a Spine 3.8 `.spine` file directly in pure TypeScript without invoking the Spine CLI.
 */
export async function importNativeSpine38Project(projectPath: string): Promise<ImportedSpineProject> {
  if (typeof projectPath !== 'string' || !isAbsolute(projectPath) || extname(projectPath).toLowerCase() !== '.spine') {
    throw new Error('Choose an absolute path to a .spine project.');
  }
  const info = await stat(projectPath);
  if (!info.isFile()) throw new Error('The Spine project is not a file.');
  if (info.size > 64 * 1024 * 1024) throw new Error('The .spine project exceeds the 64 MB native import limit.');

  const bytes = await readFile(projectPath);
  const { version, fps, skeletons: rawSkeletons } = parseSpine38Buffer(bytes);
  if (rawSkeletons.length === 0) {
    throw new Error('No skeletons were found in this .spine project.');
  }

  const skeletons: ImportedSpineSkeleton[] = [];
  for (const sk of rawSkeletons) {
    const imagesDir = await resolveImagesFolder(projectPath, sk.imagesPath);
    const data = skeletonToSpine38Json(sk, version, fps, imagesDir);
    skeletons.push({
      name: sk.name || 'skeleton',
      json: JSON.stringify(data),
      boneCount: sk.bones.length,
      animationCount: sk.animations.length,
    });
  }
  skeletons.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  return { skeletons, nativeRevision: spineRevision(bytes) };
}

export function spineRevision(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}
