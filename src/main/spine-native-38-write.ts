/**
 * Pure-TypeScript writer for Spine 3.8 `.spine` project files.
 *
 * Serializes one or more Bonework `SkeletonDoc` skeletons into Spine 3.8.75's raw-DEFLATE
 * Kryo `TaggedFieldSerializer` project format so projects can be saved directly to `.spine`
 * (`Ctrl+S` / `Save As…`) on macOS and Windows without needing Spine installed, while opening
 * natively in both Spine 3.8 Editor/CLI and Bonework.
 */
import { deflateRawSync } from 'node:zlib';
import { formatColor, parseColor, WHITE, type RGBA } from '../core/color';
import type {
  Animation,
  Attachment,
  BlendMode,
  Bone,
  Curve,
  MeshAttachment,
  RegionAttachment,
  SkeletonDoc,
  Slot,
  TransformMode,
} from '../core/model';
import { parseCurveJson } from '../io/spine-json/curves';
import { encodeDrawOrder } from '../io/spine-json/draw-order';
import { decodeMeshVertices } from '../io/spine-json/mesh';
import { createSetupPose, inverseTransformPoint, transformPoint, updateWorldTransforms, type BoneWorld } from '../core/pose';
import { DEFORM_BLOCK, type Spine38Binding, type Spine38ConstraintSkins, type Spine38NotExported } from './spine-native-38';

const SPINE_38_VERSION = '3.8.75';

class KryoOutput {
  private buf = Buffer.alloc(65536);
  pos = 0;
  private readonly objRefs = new Map<object, number>();
  private readonly strRefs = new Map<string, number>();
  private readonly enumRefs = new Map<string, number>();
  private nextRefId = 0;

  private ensure(extra: number): void {
    if (this.pos + extra <= this.buf.length) return;
    let nextLen = this.buf.length * 2;
    while (nextLen < this.pos + extra) nextLen *= 2;
    const next = Buffer.alloc(nextLen);
    this.buf.copy(next, 0, 0, this.pos);
    this.buf = next;
  }

  toBuffer(): Buffer {
    return this.buf.subarray(0, this.pos);
  }

  u8(v: number): void {
    this.ensure(1);
    this.buf[this.pos++] = v & 0xff;
  }

  bool(v: boolean): void {
    this.u8(v ? 1 : 0);
  }

  i16(v: number): void {
    this.ensure(2);
    this.buf.writeInt16BE(v, this.pos);
    this.pos += 2;
  }

  u32(v: number): void {
    this.ensure(4);
    this.buf.writeUInt32BE(v >>> 0, this.pos);
    this.pos += 4;
  }

  f32(v: number): void {
    this.ensure(4);
    this.buf.writeFloatBE(Number.isFinite(v) ? v : 0, this.pos);
    this.pos += 4;
  }

  varInt(v: number, optimizePositive = true): void {
    let val = optimizePositive ? (v >>> 0) : (((v << 1) ^ (v >> 31)) >>> 0);
    while ((val >>> 7) !== 0) {
      this.u8((val & 0x7f) | 0x80);
      val >>>= 7;
    }
    this.u8(val & 0x7f);
  }

  rawString(s: string | null): void {
    if (s === null) {
      this.u8(0x80);
      return;
    }
    const len = s.length;
    if (len === 0) {
      this.u8(0x81);
      return;
    }
    if (len > 1 && len < 64) {
      let ascii = true;
      for (let i = 0; i < len; i++) {
        const c = s.charCodeAt(i);
        if (c === 0 || c > 0x7f) { ascii = false; break; }
      }
      if (ascii) {
        this.ensure(len);
        for (let i = 0; i < len - 1; i++) this.buf[this.pos++] = s.charCodeAt(i);
        this.buf[this.pos++] = s.charCodeAt(len - 1) | 0x80;
        return;
      }
    }
    const count = len + 1;
    if ((count >>> 6) === 0) {
      this.u8(count | 0x80);
    } else {
      this.u8((count & 0x3f) | 0x80 | 0x40);
      let rem = count >>> 6;
      while ((rem >>> 7) !== 0) {
        this.u8((rem & 0x7f) | 0x80);
        rem >>>= 7;
      }
      this.u8(rem & 0x7f);
    }
    for (let i = 0; i < len; i++) {
      const c = s.charCodeAt(i);
      if (c >= 0x0001 && c <= 0x007f) {
        this.u8(c);
      } else if (c > 0x07ff) {
        this.u8(0xe0 | ((c >> 12) & 0x0f));
        this.u8(0x80 | ((c >> 6) & 0x3f));
        this.u8(0x80 | (c & 0x3f));
      } else {
        this.u8(0xc0 | ((c >> 6) & 0x1f));
        this.u8(0x80 | (c & 0x3f));
      }
    }
  }

  writeStringRef(s: string | null): void {
    if (s === null) {
      this.u8(0);
      return;
    }
    const existing = this.strRefs.get(s);
    if (existing !== undefined) {
      this.varInt(existing + 2, true);
      return;
    }
    this.strRefs.set(s, this.nextRefId++);
    this.u8(1);
    this.rawString(s);
  }

  writeEnumRef(kind: string, ordinal: number): void {
    const key = `${kind}:${ordinal}`;
    const existing = this.enumRefs.get(key);
    if (existing !== undefined) {
      this.varInt(existing + 2, true);
      return;
    }
    this.enumRefs.set(key, this.nextRefId++);
    this.u8(1);
    this.varInt(ordinal, true);
  }

  writeRefObject<T extends object>(obj: T | null, writeBody: (target: T) => void): void {
    if (obj === null) {
      this.u8(0);
      return;
    }
    const existing = this.objRefs.get(obj);
    if (existing !== undefined) {
      this.varInt(existing + 2, true);
      return;
    }
    this.objRefs.set(obj, this.nextRefId++);
    this.u8(1);
    writeBody(obj);
  }

  writeClassAndObject<T extends object>(classId: number, obj: T | null, writeBody: (target: T) => void): void {
    if (obj === null) {
      this.u8(0);
      return;
    }
    this.varInt(classId, true);
    this.writeRefObject(obj, writeBody);
  }

  writeColorObj(rgba: RGBA): void {
    const obj = {};
    this.writeClassAndObject(0x1e, obj, () => {
      const hex = formatColor(rgba);
      this.u32(parseInt(hex, 16) >>> 0);
    });
  }

  writeColorHexObj(hex8: string): void {
    const clean = hex8.length === 6 ? `${hex8}ff` : hex8.padEnd(8, 'f').slice(0, 8);
    const obj = {};
    this.writeClassAndObject(0x1e, obj, () => {
      this.u32(parseInt(clean, 16) >>> 0);
    });
  }

  writeFloatArray(values: ArrayLike<number>): void {
    const obj = {};
    this.writeClassAndObject(0x11, obj, () => {
      this.varInt(values.length, true);
      for (let i = 0; i < values.length; i++) this.f32(values[i] ?? 0);
    });
  }

  writeIntArray(values: readonly number[]): void {
    const obj = {};
    this.writeClassAndObject(0x10, obj, () => {
      this.varInt(values.length, true);
      for (let i = 0; i < values.length; i++) this.varInt(values[i] ?? 0, false);
    });
  }

  writeShortArray(values: readonly number[]): void {
    const obj = {};
    this.writeClassAndObject(0x2f, obj, () => {
      this.varInt(values.length, true);
      for (let i = 0; i < values.length; i++) this.i16(values[i] ?? 0);
    });
  }

  writeEmptyArrayList(): void {
    const obj: unknown[] = [];
    this.writeClassAndObject(0x0f, obj, () => {
      this.varInt(0, true);
    });
  }
}

const TRANSFORM_MODE_ORD: Record<TransformMode, number> = {
  normal: 1,
  onlyTranslation: 2,
  noRotationOrReflection: 3,
  noScale: 4,
  noScaleOrReflection: 5,
};

const BLEND_MODE_ORD: Record<BlendMode, number> = {
  normal: 1,
  additive: 2,
  multiply: 3,
  screen: 4,
};

const POSITION_MODE_ORD: Record<string, number> = { fixed: 1, percent: 2 };
const SPACING_MODE_ORD: Record<string, number> = { length: 1, fixed: 2, percent: 3 };
const ROTATE_MODE_ORD: Record<string, number> = { tangent: 1, chain: 2, chainScale: 3 };

function packLibgdxColorBits(r: number, g: number, b: number, a: number): number {
  const rb = Math.max(0, Math.min(255, Math.round(r * 255)));
  const gb = Math.max(0, Math.min(255, Math.round(g * 255)));
  const bb = Math.max(0, Math.min(255, Math.round(b * 255)));
  const ab = Math.max(0, Math.min(255, Math.round(a * 255))) & 0xfe;
  return ((ab << 24) | (bb << 16) | (gb << 8) | rb) >>> 0;
}

function curveFields(curve: Curve | undefined): { ord: number; cx1: number; cy1: number; cx2: number; cy2: number } {
  if (!curve || curve.type === 'linear') return { ord: 1, cx1: 0.25, cy1: 0, cx2: 0.75, cy2: 1 };
  if (curve.type === 'stepped') return { ord: 3, cx1: 0.25, cy1: 0, cx2: 0.75, cy2: 1 };
  return { ord: 2, cx1: curve.cx1, cy1: curve.cy1, cx2: curve.cx2, cy2: curve.cy2 };
}

function parseCurveFromRaw(raw: Record<string, unknown>): Curve {
  return parseCurveJson(raw, 'preserved timeline');
}

function record(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

interface OutTreeFolder {
  name: string | null;
  parent: OutTreeFolder | null;
  subfolders: OutTreeFolder[];
  items: Array<{ classId: number; obj: object; write: () => void }>;
}

interface OutBone { bone: Bone; parent: OutBone | null }
interface OutSlot { slot: Slot; bone: OutBone; setupAtt: OutAttRef | null }
interface OutPlaceholder { name: string; slot: OutSlot }
interface OutSkin {
  fullName: string;
  leafName: string;
  folder: OutTreeFolder;
  attachments: OutAttachment[];
  bones: OutBone[];
  constraints: OutConstraint[];
}

interface OutAttachment {
  classId: number;
  slot: OutSlot;
  keyName: string;
  attName: string;
  imagePath: string;
  placeholder: OutPlaceholder | null;
  skin: OutSkin | null;
  att: Attachment;
  // Resolved vertices & weights for deform packing
  vertexCount: number;
  weighted: boolean;
  weightBones: OutBone[];
  vertexWeights: Array<{ weights: number[]; coords: number[] }>;
  /** Per vertex of a weighted attachment: its bones as indices into weightBones, in the document's order (-1: unknown bone). */
  vertexBones: number[][];
  unweightedVertices: number[];
  parentMesh?: OutAttachment | null;
}

type OutAttRef =
  | { kind: 'placeholder'; obj: OutPlaceholder }
  | { kind: 'attachment'; obj: OutAttachment };

interface OutIk {
  classId: 0x38;
  name: string;
  order: number;
  bones: OutBone[];
  target: OutBone;
  mix: number;
  softness: number;
  bendPositive: boolean;
  compress: boolean;
  stretch: boolean;
  uniform: boolean;
  skins: OutSkin[];
}

interface OutTransform {
  classId: 0x41;
  name: string;
  order: number;
  bones: OutBone[];
  target: OutBone;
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
  skins: OutSkin[];
}

interface OutPath {
  classId: 0x48;
  name: string;
  order: number;
  bones: OutBone[];
  target: OutSlot;
  position: number;
  spacing: number;
  rotateMix: number;
  translateMix: number;
  offsetRotation: number;
  positionMode: number;
  spacingMode: number;
  rotateMode: number;
  skins: OutSkin[];
}

type OutConstraint = OutIk | OutTransform | OutPath;

interface OutEvent {
  name: string;
  intVal: number;
  floatVal: number;
  strVal: string | null;
  audioPath: string | null;
  volume: number;
  balance: number;
  folder: OutTreeFolder;
}

export interface Spine38SkeletonInput {
  name: string;
  doc: SkeletonDoc;
  imagesRelPath?: string;
  audioPath?: string | null;
  bounds?: { x: number; y: number; w: number; h: number } | null;
  /** Full name of the skin selected in Spine's Skins view, if any. */
  selectedSkin?: string | null;
  /** What has Export switched off in Spine and has to keep it off. */
  notExported?: Spine38NotExported;
  /** The skins each skin constraint was bound to in the project, for a skin constraint that no skin lists. */
  constraintSkins?: Spine38ConstraintSkins;
  /** The bones weighted attachments are bound to in the project, by the names the document has now. */
  bindings?: Spine38Binding[];
  /** What the project file stores per vertex for its weighted attachments, by the names in that file. */
  storedWeights?: Spine38Binding[];
}

/** Whether two numbers are the same 32-bit float, one of them read back from its shortest decimal form. */
function sameFloat(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-5 * Math.max(1, Math.abs(a), Math.abs(b));
}

/**
 * The order to bind bones in so that every vertex keeps its bones in the order the document names them.
 * Spine lists the bones of a vertex in bind order, so its export of an unedited mesh stays the same.
 */
function bindOrder(vertexBoneIds: readonly (readonly string[])[]): string[] {
  const seen: string[] = [];
  const later = new Map<string, Set<string>>();
  const waiting = new Map<string, number>();
  for (const ids of vertexBoneIds) {
    ids.forEach((id, i) => {
      if (!later.has(id)) { later.set(id, new Set()); waiting.set(id, 0); seen.push(id); }
      const previous = ids[i - 1];
      if (i > 0 && previous !== id && !later.get(previous)!.has(id)) {
        later.get(previous)!.add(id);
        waiting.set(id, waiting.get(id)! + 1);
      }
    });
  }
  const order: string[] = [];
  const left = new Set(seen);
  while (left.size > 0) {
    // Vertices that name the same bones in opposite orders cannot all keep theirs: go on with the first bone seen.
    const next = seen.find(id => left.has(id) && waiting.get(id) === 0) ?? seen.find(id => left.has(id))!;
    left.delete(next);
    order.push(next);
    for (const id of later.get(next)!) waiting.set(id, waiting.get(id)! - 1);
  }
  return order;
}

function defaultHullEdges(hull: number): number[] {
  const n = Math.max(3, hull);
  const edges: number[] = [];
  for (let i = 0; i < n; i++) {
    edges.push(i, (i + 1) % n);
  }
  return edges;
}

export function writeSpine38Buffer(skeletonsInput: readonly Spine38SkeletonInput[], projectFps?: number): Buffer {
  if (skeletonsInput.length === 0) throw new Error('At least one skeleton is required to write a .spine project.');
  const fps = projectFps ?? skeletonsInput[0].doc.fps ?? 30;
  const out = new KryoOutput();

  // Preamble: 3 header strings + skeleton count varInt
  out.rawString('\x110');
  out.rawString(' 0');
  out.rawString(` ${SPINE_38_VERSION}`);
  out.varInt(skeletonsInput.length, true);

  const folderWriter = (owner: object) => function writeTreeFolder(f: OutTreeFolder): void {
    out.varInt(6, true);
    out.varInt(0x00, true); out.bool(false);
    out.varInt(0x01, true); out.writeStringRef(f.name);
    out.varInt(0x02, true); out.writeRefObject(owner, () => { throw new Error("Missing folder owner"); });
    out.varInt(0x03, true);
    if (f.parent === null) out.u8(0);
    else out.writeClassAndObject(0x6c, f.parent, writeTreeFolder);
    out.varInt(0x04, true);
    out.writeClassAndObject(0x0f, f.subfolders, subs => {
      out.varInt(subs.length, true);
      for (const sub of subs) out.writeClassAndObject(0x6c, sub, writeTreeFolder);
    });
    out.varInt(0x05, true);
    out.writeClassAndObject(0x0f, f.items, items => {
      out.varInt(items.length, true);
      for (const it of items) out.writeClassAndObject(it.classId, it.obj, it.write);
    });
  };

  const projectObj = {};
  const skelListObj: object[] = [];
  const writeVec3Zero = (): void => {
    out.writeClassAndObject(0x29, {}, () => {
      out.f32(0);
      out.f32(0);
      out.f32(0);
    });
  };
  const writeEmptyOrderedMap = (): void => {
    out.writeClassAndObject(0x26, {}, () => {
      out.varInt(0, true);
    });
  };

  out.writeRefObject(projectObj, () => {
    out.varInt(21, true);
    out.varInt(0x00, true);
    out.writeClassAndObject(0x0f, skelListObj, () => {
      out.varInt(skeletonsInput.length, true);
      for (const skInput of skeletonsInput) {
        const skeleton = {};
        writeOneSkeleton(out, skInput, fps, skeleton, folderWriter(skeleton));
      }
    });
    out.varInt(0x02, true); out.f32(fps);
    out.varInt(0x04, true); out.u8(0);
    out.varInt(0x07, true); writeVec3Zero();
    out.varInt(0x08, true); out.f32(1);
    out.varInt(0x0d, true); out.u8(0);
    out.varInt(0x0e, true); writeVec3Zero();
    out.varInt(0x0f, true); out.f32(1);
    out.varInt(0x10, true); writeVec3Zero();
    out.varInt(0x11, true); out.f32(1);
    out.varInt(0x13, true); out.u8(0);
    out.varInt(0x14, true); out.writeStringRef(SPINE_38_VERSION);
    out.varInt(0x1c, true); out.bool(true);
    out.varInt(0x1d, true); writeEmptyOrderedMap();
    out.varInt(0x1e, true); writeEmptyOrderedMap();
    out.varInt(0x1f, true); writeVec3Zero();
    out.varInt(0x20, true); out.f32(1);
    out.varInt(0x21, true); writeVec3Zero();
    out.varInt(0x22, true); out.f32(1);
    out.varInt(0x23, true); out.bool(true);
    out.varInt(0x24, true); writeEmptyOrderedMap();
  });

  // Trailing workspace settings record expected after Project by Spine 3.8.75.
  out.u8(0x01);
  out.u8(0x0b);
  for (let i = 0; i < 10; i++) out.u8(0x00);

  return deflateRawSync(out.toBuffer());
}

function writeOneSkeleton(
  out: KryoOutput,
  skInput: Spine38SkeletonInput,
  fps: number,
  skelObj: object,
  writeTreeFolder: (folder: OutTreeFolder) => void,
): void {
  const { doc } = skInput;
  if (!doc.bones.length || !doc.skins.length) throw new Error("A skeleton needs a root bone and a skin.");
  const imagesRelPath = skInput.imagesRelPath ?? './images/';
  // Object IDs depend on everything previously written, including sibling skeletons.
  const writeOwner = () => out.writeRefObject(skelObj, () => { throw new Error("Missing skeleton owner"); });

  // 1. Bones (topological parent-first)
  const boneById = new Map<string, OutBone>();
  const boneByName = new Map<string, OutBone>();
  const orderedBones: OutBone[] = [];
  for (const b of doc.bones) {
    const parent = b.parentId ? (boneById.get(b.parentId) ?? null) : null;
    const ob: OutBone = { bone: b, parent };
    boneById.set(b.id, ob);
    if (!boneByName.has(b.name)) boneByName.set(b.name, ob);
    orderedBones.push(ob);
  }
  const rootBone = orderedBones[0] ?? null;

  // 2. Slots
  const slotById = new Map<string, OutSlot>();
  const slotByName = new Map<string, OutSlot>();
  const orderedSlots: OutSlot[] = [];
  for (const s of doc.slots) {
    const ob = boneById.get(s.boneId) ?? rootBone!;
    const os: OutSlot = { slot: s, bone: ob, setupAtt: null };
    slotById.set(s.id, os);
    if (!slotByName.has(s.name)) slotByName.set(s.name, os);
    orderedSlots.push(os);
  }

  // 3. Skins & TreeFolder hierarchy for skins
  const rootSkinFolder: OutTreeFolder = { name: null, parent: null, subfolders: [], items: [] };
  const skinFolderMap = new Map<string, OutTreeFolder>();
  const getSkinFolder = (parts: string[]): OutTreeFolder => {
    let cur = rootSkinFolder;
    let prefix = '';
    for (const part of parts) {
      prefix = prefix ? `${prefix}/${part}` : part;
      let sub = skinFolderMap.get(prefix);
      if (!sub) {
        sub = { name: part, parent: cur, subfolders: [], items: [] };
        cur.subfolders.push(sub);
        skinFolderMap.set(prefix, sub);
      }
      cur = sub;
    }
    return cur;
  };

  const defaultSkinDoc = doc.skins.find(s => s.name === 'default');
  const nonDefaultSkinsDoc = doc.skins.filter(s => s !== defaultSkinDoc);

  // Determine which (slotId, key) pairs exist in any non-default skin -> require SkinPlaceholder
  const placeholderMap = new Map<string, OutPlaceholder>();
  for (const sk of nonDefaultSkinsDoc) {
    for (const e of sk.entries) {
      const os = slotById.get(e.slotId);
      if (!os) continue;
      const mapKey = `${os.slot.id}\0${e.key}`;
      if (!placeholderMap.has(mapKey)) {
        placeholderMap.set(mapKey, { name: e.key, slot: os });
      }
    }
  }

  const outSkins: OutSkin[] = [];
  for (const sk of nonDefaultSkinsDoc) {
    const parts = sk.name.split('/').filter(Boolean);
    const leafName = parts.length > 0 ? parts[parts.length - 1] : sk.name;
    const folder = getSkinFolder(parts.slice(0, -1));
    const osk: OutSkin = {
      fullName: sk.name,
      leafName,
      folder,
      attachments: [],
      bones: [],
      constraints: [],
    };
    if (record(sk.preserved) && Array.isArray(sk.preserved.bones)) {
      for (const bn of sk.preserved.bones) {
        const b = typeof bn === 'string' ? boneByName.get(bn) : undefined;
        if (b) osk.bones.push(b);
      }
    }
    outSkins.push(osk);
  }

  // Build OutAttachment helper
  const boneIds = doc.bones.map(b => b.id);
  const attachmentKey = (skin: string | null | undefined, slot: string, key: string): string => `${skin ?? ''}\0${slot}\0${key}`;
  const bindings = new Map((skInput.bindings ?? []).map(item => [attachmentKey(item.skin, item.slot, item.key), item]));
  const storedWeights = new Map((skInput.storedWeights ?? []).map(item => [attachmentKey(item.skin, item.slot, item.key), item]));
  const boneIndex = new Map(doc.bones.map((b, i) => [b.id, i]));
  let setupWorld: BoneWorld[] | null = null;
  /** The setup transform of a bone, from its own values and its parents' alone, as Spine binds with. */
  const worldOf = (bone: OutBone): BoneWorld | undefined => {
    if (!setupWorld) {
      const pose = createSetupPose(doc);
      updateWorldTransforms(doc, pose);
      setupWorld = pose.world;
    }
    return setupWorld[boneIndex.get(bone.bone.id) ?? -1];
  };
  const buildVerticesInfo = (
    slot: OutSlot,
    identity: string,
    meshVerts: MeshAttachment['vertices'] | null,
    rawVerts?: unknown,
    rawVertCount?: number,
  ): Pick<OutAttachment, 'vertexCount' | 'weighted' | 'weightBones' | 'vertexWeights' | 'vertexBones' | 'unweightedVertices'> => {
    let decoded = meshVerts;
    if (!decoded && Array.isArray(rawVerts) && typeof rawVertCount === 'number' && rawVertCount > 0) {
      const nums = rawVerts.filter((n): n is number => typeof n === 'number');
      try {
        decoded = decodeMeshVertices(nums, rawVertCount * 2, boneIds);
      } catch {
        decoded = { weighted: false, xy: nums };
      }
    }
    if (!decoded) {
      return {
        vertexCount: 0,
        weighted: false,
        weightBones: [slot.bone],
        vertexWeights: [],
        vertexBones: [],
        unweightedVertices: [],
      };
    }
    if (!decoded.weighted) {
      const pts = decoded.xy;
      const vc = Math.floor(pts.length / 2);
      const vws: Array<{ weights: number[]; coords: number[] }> = [];
      for (let v = 0; v < vc; v++) {
        vws.push({ weights: [1], coords: [pts[v * 2] ?? 0, pts[v * 2 + 1] ?? 0] });
      }
      return {
        vertexCount: vc,
        weighted: false,
        weightBones: [slot.bone],
        vertexWeights: vws,
        vertexBones: [],
        unweightedVertices: [...pts],
      };
    }
    const vc = decoded.influences.length;
    const named = bindOrder(decoded.influences.map(inf => inf.boneIds.filter(bid => boneById.has(bid))));
    let uniqueBoneIds = named;
    const binding = bindings.get(identity);
    if (binding) {
      // The order the project bound the bones in. A bone that weighed on a vertex there and that the document no
      // longer names was taken off the mesh in Bonework; one that weighed on none stays bound. Bones that were
      // bound in Bonework come last.
      const stillNamed = new Set(named), idle = new Set(binding.idle);
      const kept = new Set(binding.bones.flatMap(name => {
        const id = boneByName.get(name)?.bone.id;
        return id !== undefined && (stillNamed.has(id) || idle.has(name)) ? [id] : [];
      }));
      uniqueBoneIds = [...kept, ...named.filter(id => !kept.has(id))];
    }
    if (uniqueBoneIds.length === 0) uniqueBoneIds.push(slot.bone.bone.id);
    const weightBones = uniqueBoneIds.map(id => boneById.get(id)!);
    const localIdx = new Map<string, number>(uniqueBoneIds.map((id, idx) => [id, idx]));
    const nb = weightBones.length;
    const stored = storedWeights.get(identity);
    const storedVertices = stored?.vertices?.length === vc ? stored.vertices : null;
    /** For each bone bound here, its place among the bones the project file bound, or -1. */
    const storedIdx = stored && storedVertices ? weightBones.map(b => stored.bones.indexOf(b.bone.name)) : null;
    const vws: Array<{ weights: number[]; coords: number[] }> = [];
    for (let v = 0; v < vc; v++) {
      const inf = decoded.influences[v];
      const wArr = new Array<number>(nb).fill(0);
      const cArr = new Array<number>(nb * 2).fill(0);
      const namedHere = new Set<number>();
      for (let k = 0; k < inf.boneIds.length; k++) {
        const bi = localIdx.get(inf.boneIds[k]);
        if (bi === undefined) continue;
        namedHere.add(bi);
        wArr[bi] = inf.weights[k] ?? 0;
        cArr[bi * 2] = inf.xs[k] ?? 0;
        cArr[bi * 2 + 1] = inf.ys[k] ?? 0;
      }
      if (namedHere.size < nb) {
        // Spine holds every vertex in the space of every bound bone and uses that when weight is painted onto a
        // bone later. A vertex that is as the project file has it keeps what the file stores; any other gets the
        // place it has in the setup pose, which is what Spine stores when it binds a bone.
        const sv = storedVertices?.[v];
        const unchanged = sv !== undefined && storedIdx !== null
          && sv.weights.every((w, k) => !w || storedIdx.some((si, bi) => si === k && namedHere.has(bi)))
          && [...namedHere].every(bi => {
            const si = storedIdx[bi];
            if (!wArr[bi]) return si < 0 || !sv.weights[si];
            return si >= 0 && sameFloat(sv.weights[si], wArr[bi])
              && sameFloat(sv.coords[si * 2], cArr[bi * 2]) && sameFloat(sv.coords[si * 2 + 1], cArr[bi * 2 + 1]);
          });
        let world: [number, number] | null | undefined;
        for (let bi = 0; bi < nb; bi++) {
          if (namedHere.has(bi)) continue;
          const si = storedIdx?.[bi] ?? -1;
          if (unchanged && sv && si >= 0) {
            cArr[bi * 2] = sv.coords[si * 2] ?? 0;
            cArr[bi * 2 + 1] = sv.coords[si * 2 + 1] ?? 0;
            continue;
          }
          if (world === undefined) {
            let x = 0, y = 0, sum = 0;
            for (const from of namedHere) {
              const w = wArr[from], m = worldOf(weightBones[from]);
              if (!w || !m) continue;
              const [px, py] = transformPoint(m, cArr[from * 2], cArr[from * 2 + 1]);
              x += px * w; y += py * w; sum += w;
            }
            world = Math.abs(sum) > 1e-9 ? [x / sum, y / sum] : null;
          }
          const m = worldOf(weightBones[bi]);
          if (!world || !m) continue;
          try {
            [cArr[bi * 2], cArr[bi * 2 + 1]] = inverseTransformPoint(m, world[0], world[1]);
          } catch {
            // A bone with zero scale has no space to place the vertex in.
          }
        }
      }
      vws.push({ weights: wArr, coords: cArr });
    }
    return {
      vertexCount: vc,
      weighted: true,
      weightBones,
      vertexWeights: vws,
      vertexBones: decoded.influences.map(inf => inf.boneIds.map(bid => localIdx.get(bid) ?? -1)),
      unweightedVertices: new Array<number>(vc * 2).fill(0),
    };
  };

  const hiddenAttachments = new Set(
    (skInput.notExported?.attachments ?? []).map(hidden => `${hidden.skin ?? ''}\0${hidden.slot}\0${hidden.key}`),
  );

  const makeOutAttachment = (os: OutSlot, key: string, att: Attachment, skin: OutSkin | null): OutAttachment | null => {
    const mapKey = `${os.slot.id}\0${key}`;
    const placeholder = skin ? (placeholderMap.get(mapKey) ?? null) : null;
    // An attachment of a named skin sits under a placeholder that carries the key, so it keeps its own name.
    // One of the default skin has no placeholder: its name is its key, and the image it shows goes into the path.
    const namesOf = (name: unknown, path: unknown): Pick<OutAttachment, 'attName' | 'imagePath'> => {
      const ownName = typeof name === 'string' && name ? name : key;
      const attName = skin ? ownName : key;
      const image = typeof path === 'string' && path ? path : ownName;
      return { attName, imagePath: image !== attName ? image : '' };
    };
    if (att.type === 'region') {
      return {
        classId: 0x2b,
        slot: os,
        keyName: key,
        ...namesOf(att.name, att.path),
        placeholder,
        skin,
        att,
        vertexCount: 0,
        weighted: false,
        weightBones: [],
        vertexWeights: [],
        vertexBones: [],
        unweightedVertices: [],
      };
    }
    if (att.type === 'mesh') {
      const vInfo = buildVerticesInfo(os, attachmentKey(skin?.fullName, os.slot.name, key), att.vertices);
      return {
        classId: 0x2e,
        slot: os,
        keyName: key,
        ...namesOf(att.name, att.path),
        placeholder,
        skin,
        att,
        ...vInfo,
      };
    }
    // Preserved Spine attachment types
    const raw = att.raw;
    if (att.spineType === 'linkedmesh') {
      return {
        classId: 0x2e,
        slot: os,
        keyName: key,
        ...namesOf(raw.name, raw.path),
        placeholder,
        skin,
        att,
        vertexCount: 0,
        weighted: false,
        weightBones: [],
        vertexWeights: [],
        vertexBones: [],
        unweightedVertices: [],
      };
    }
    if (att.spineType === 'boundingbox' || att.spineType === 'clipping' || att.spineType === 'path') {
      const cid = att.spineType === 'boundingbox' ? 0x34 : att.spineType === 'clipping' ? 0x54 : 0x45;
      const vc = typeof raw.vertexCount === 'number'
        ? raw.vertexCount
        : (Array.isArray(raw.vertices) ? Math.floor(raw.vertices.length / 2) : 0);
      const vInfo = buildVerticesInfo(os, attachmentKey(skin?.fullName, os.slot.name, key), null, raw.vertices, vc);
      return {
        classId: cid,
        slot: os,
        keyName: key,
        attName: namesOf(raw.name, undefined).attName,
        imagePath: '',
        placeholder,
        skin,
        att,
        ...vInfo,
      };
    }
    if (att.spineType === 'point') {
      return {
        classId: 0x53,
        slot: os,
        keyName: key,
        attName: namesOf(raw.name, undefined).attName,
        imagePath: '',
        placeholder,
        skin,
        att,
        vertexCount: 0,
        weighted: false,
        weightBones: [],
        vertexWeights: [],
        vertexBones: [],
        unweightedVertices: [],
      };
    }
    throw new Error('Unsupported Spine attachment: ' + att.spineType);
  };

  const allAttachmentsList: Array<{ kind: 'att'; obj: OutAttachment } | { kind: 'ph'; obj: OutPlaceholder }> = [];
  const defaultAttBySlotKey = new Map<string, OutAttachment>();
  const skinAttBySkinSlotKey = new Map<string, OutAttachment>();

  if (defaultSkinDoc) {
    for (const e of defaultSkinDoc.entries) {
      const os = slotById.get(e.slotId);
      if (!os) continue;
      const oa = makeOutAttachment(os, e.key, e.attachment, null);
      if (!oa) continue;
      defaultAttBySlotKey.set(`${os.slot.id}\0${e.key}`, oa);
      allAttachmentsList.push({ kind: 'att', obj: oa });
    }
  }

  for (const ph of placeholderMap.values()) {
    allAttachmentsList.push({ kind: 'ph', obj: ph });
  }

  for (let si = 0; si < nonDefaultSkinsDoc.length; si++) {
    const skDoc = nonDefaultSkinsDoc[si];
    const osk = outSkins[si];
    for (const e of skDoc.entries) {
      const os = slotById.get(e.slotId);
      if (!os) continue;
      const oa = makeOutAttachment(os, e.key, e.attachment, osk);
      if (!oa) continue;
      osk.attachments.push(oa);
      skinAttBySkinSlotKey.set(`${osk.fullName}\0${os.slot.name}\0${e.key}`, oa);
      allAttachmentsList.push({ kind: 'att', obj: oa });
    }
  }

  // Resolve linkedmesh parentMesh pointers
  for (const item of allAttachmentsList) {
    if (item.kind !== 'att') continue;
    const oa = item.obj;
    if (oa.att.type === 'preserved' && oa.att.spineType === 'linkedmesh') {
      const parentKey = typeof oa.att.raw.parent === 'string' ? oa.att.raw.parent : oa.keyName;
      const parentSkin = typeof oa.att.raw.skin === 'string' ? oa.att.raw.skin : 'default';
      oa.parentMesh = parentSkin === 'default'
        ? (defaultAttBySlotKey.get(`${oa.slot.slot.id}\0${parentKey}`) ?? null)
        : (skinAttBySkinSlotKey.get(`${parentSkin}\0${oa.slot.slot.name}\0${parentKey}`) ?? null);
    }
  }

  // Resolve slot setup attachments
  const resolveSlotAttRef = (os: OutSlot, keyName: string | null): OutAttRef | null => {
    if (!keyName) return null;
    const mapKey = `${os.slot.id}\0${keyName}`;
    const def = defaultAttBySlotKey.get(mapKey);
    if (def) return { kind: 'attachment', obj: def };
    const ph = placeholderMap.get(mapKey);
    if (ph) return { kind: 'placeholder', obj: ph };
    return null;
  };
  for (const os of orderedSlots) {
    os.setupAtt = resolveSlotAttRef(os, os.slot.attachmentName);
  }

  // 4. Constraints (IK, Transform, Path)
  const outIk: OutIk[] = [];
  const outIkByName = new Map<string, OutIk>();
  for (const raw of doc.extras.ik ?? []) {
    if (!record(raw) || typeof raw.name !== 'string' || !Array.isArray(raw.bones) || typeof raw.target !== 'string') continue;
    const target = boneByName.get(raw.target);
    const bones = raw.bones.map(n => boneByName.get(String(n))).filter((b): b is OutBone => Boolean(b));
    if (!target || bones.length === 0) continue;
    const item: OutIk = {
      classId: 0x38,
      name: raw.name,
      order: typeof raw.order === 'number' ? raw.order : 0,
      bones,
      target,
      mix: typeof raw.mix === 'number' ? raw.mix : 1,
      softness: typeof raw.softness === 'number' ? raw.softness : 0,
      bendPositive: raw.bendPositive !== false,
      compress: raw.compress === true,
      stretch: raw.stretch === true,
      uniform: raw.uniform === true,
      skins: [],
    };
    outIk.push(item);
    outIkByName.set(item.name, item);
  }

  const outTransform: OutTransform[] = [];
  const outTransformByName = new Map<string, OutTransform>();
  for (const raw of doc.extras.transform ?? []) {
    if (!record(raw) || typeof raw.name !== 'string' || !Array.isArray(raw.bones) || typeof raw.target !== 'string') continue;
    const target = boneByName.get(raw.target);
    const bones = raw.bones.map(n => boneByName.get(String(n))).filter((b): b is OutBone => Boolean(b));
    if (!target || bones.length === 0) continue;
    const item: OutTransform = {
      classId: 0x41,
      name: raw.name,
      order: typeof raw.order === 'number' ? raw.order : 0,
      bones,
      target,
      rotateMix: typeof raw.rotateMix === 'number' ? raw.rotateMix : 1,
      translateMix: typeof raw.translateMix === 'number' ? raw.translateMix : 1,
      scaleMix: typeof raw.scaleMix === 'number' ? raw.scaleMix : 1,
      shearMix: typeof raw.shearMix === 'number' ? raw.shearMix : 1,
      offsetRotation: typeof raw.rotation === 'number' ? raw.rotation : 0,
      offsetX: typeof raw.x === 'number' ? raw.x : 0,
      offsetY: typeof raw.y === 'number' ? raw.y : 0,
      offsetScaleX: typeof raw.scaleX === 'number' ? raw.scaleX : 0,
      offsetScaleY: typeof raw.scaleY === 'number' ? raw.scaleY : 0,
      offsetShearY: typeof raw.shearY === 'number' ? raw.shearY : 0,
      relative: raw.relative === true,
      local: raw.local === true,
      skins: [],
    };
    outTransform.push(item);
    outTransformByName.set(item.name, item);
  }

  const outPath: OutPath[] = [];
  const outPathByName = new Map<string, OutPath>();
  for (const raw of doc.extras.path ?? []) {
    if (!record(raw) || typeof raw.name !== 'string' || !Array.isArray(raw.bones) || typeof raw.target !== 'string') continue;
    const target = slotByName.get(raw.target);
    const bones = raw.bones.map(n => boneByName.get(String(n))).filter((b): b is OutBone => Boolean(b));
    if (!target || bones.length === 0) continue;
    const item: OutPath = {
      classId: 0x48,
      name: raw.name,
      order: typeof raw.order === 'number' ? raw.order : 0,
      bones,
      target,
      position: typeof raw.position === 'number' ? raw.position : 0,
      spacing: typeof raw.spacing === 'number' ? raw.spacing : 0,
      rotateMix: typeof raw.rotateMix === 'number' ? raw.rotateMix : 1,
      translateMix: typeof raw.translateMix === 'number' ? raw.translateMix : 1,
      offsetRotation: typeof raw.rotation === 'number' ? raw.rotation : 0,
      positionMode: POSITION_MODE_ORD[String(raw.positionMode ?? 'percent')] ?? 2,
      spacingMode: SPACING_MODE_ORD[String(raw.spacingMode ?? 'length')] ?? 1,
      rotateMode: ROTATE_MODE_ORD[String(raw.rotateMode ?? 'tangent')] ?? 1,
      skins: [],
    };
    outPath.push(item);
    outPathByName.set(item.name, item);
  }

  // Link skin-specific constraints
  for (let si = 0; si < nonDefaultSkinsDoc.length; si++) {
    const pres = nonDefaultSkinsDoc[si].preserved;
    if (!record(pres)) continue;
    const osk = outSkins[si];
    for (const n of Array.isArray(pres.ik) ? pres.ik : []) {
      const c = outIkByName.get(String(n));
      if (c) { osk.constraints.push(c); c.skins.push(osk); }
    }
    for (const n of Array.isArray(pres.transform) ? pres.transform : []) {
      const c = outTransformByName.get(String(n));
      if (c) { osk.constraints.push(c); c.skins.push(osk); }
    }
    for (const n of Array.isArray(pres.path) ? pres.path : []) {
      const c = outPathByName.get(String(n));
      if (c) { osk.constraints.push(c); c.skins.push(osk); }
    }
  }

  // A skin constraint that no skin lists stays bound to the skins it was bound to in the project.
  const keepBound = (kind: keyof Spine38ConstraintSkins, rawList: unknown, byName: ReadonlyMap<string, OutConstraint>): void => {
    for (const raw of Array.isArray(rawList) ? rawList : []) {
      const c = record(raw) && raw.skin === true && typeof raw.name === 'string' ? byName.get(raw.name) : undefined;
      if (!c || c.skins.length > 0) continue;
      const names = skInput.constraintSkins?.[kind][c.name] ?? [];
      c.skins.push(...outSkins.filter(osk => names.includes(osk.fullName)));
    }
  };
  keepBound('ik', doc.extras.ik, outIkByName);
  keepBound('transform', doc.extras.transform, outTransformByName);
  keepBound('path', doc.extras.path, outPathByName);

  const orderedConstraints: OutConstraint[] = [...outIk, ...outTransform, ...outPath]
    .sort((a, b) => a.order - b.order);

  // 5. Events
  const rootEventFolder: OutTreeFolder = { name: null, parent: null, subfolders: [], items: [] };
  const outEvents: OutEvent[] = [];
  const outEventByName = new Map<string, OutEvent>();
  const ensureEvent = (name: string, raw?: Record<string, unknown>): OutEvent => {
    const existing = outEventByName.get(name);
    if (existing) return existing;
    const ev: OutEvent = {
      name,
      intVal: raw && typeof raw.int === 'number' ? Math.trunc(raw.int) : 0,
      floatVal: raw && typeof raw.float === 'number' ? raw.float : 0,
      strVal: raw && typeof raw.string === 'string' ? raw.string : '',
      audioPath: raw && typeof raw.audio === 'string' ? raw.audio : null,
      volume: raw && typeof raw.volume === 'number' ? raw.volume : 1,
      balance: raw && typeof raw.balance === 'number' ? raw.balance : 0,
      folder: rootEventFolder,
    };
    outEvents.push(ev);
    outEventByName.set(name, ev);
    return ev;
  };
  if (record(doc.extras.events)) {
    for (const [name, val] of Object.entries(doc.extras.events)) {
      ensureEvent(name, record(val) ? val : undefined);
    }
  }
  for (const anim of doc.animations) {
    if (record(anim.preserved) && Array.isArray(anim.preserved.events)) {
      for (const item of anim.preserved.events) {
        if (record(item) && typeof item.name === 'string') ensureEvent(item.name);
      }
    }
  }

  // Object writers (mutually recursive via Kryo reference table!)
  const writeBone = (ob: OutBone): void => {
    const b = ob.bone;
    out.varInt(26, true);
    out.varInt(0x00, true); writeOwner();
    out.varInt(0x01, true); out.writeStringRef(b.name);
    out.varInt(0x02, true); out.bool(true);
    out.varInt(0x03, true); out.writeRefObject(ob.parent, writeBone);
    out.varInt(0x04, true); out.f32(b.x);
    out.varInt(0x05, true); out.f32(b.y);
    out.varInt(0x06, true); out.f32(b.rotation);
    out.varInt(0x07, true); out.f32(b.scaleX);
    out.varInt(0x08, true); out.f32(b.scaleY);
    out.varInt(0x09, true); out.f32(b.length);
    out.varInt(0x0a, true); out.f32(b.x);
    out.varInt(0x0b, true); out.f32(b.y);
    out.varInt(0x0c, true); out.f32(b.rotation);
    out.varInt(0x0d, true); out.f32(b.scaleX);
    out.varInt(0x0e, true); out.f32(b.scaleY);
    out.varInt(0x11, true); out.writeColorObj(b.color);
    // Each shear axis is a pair: the setup value, then the pose.
    out.varInt(0x17, true); out.f32(b.shearX);
    out.varInt(0x18, true); out.f32(b.shearX);
    out.varInt(0x19, true); out.f32(b.shearY);
    out.varInt(0x1a, true); out.f32(b.shearY);
    out.varInt(0x1b, true); out.writeEnumRef('TransformMode', TRANSFORM_MODE_ORD[b.transformMode] ?? 1);
    out.varInt(0x1c, true); out.writeStringRef('bone');
    out.varInt(0x1d, true); out.bool(false);
    out.varInt(0x1e, true); out.bool(true);
    out.varInt(0x1f, true);
    const memberships = outSkins.filter(sk => sk.bones.includes(ob));
    out.writeClassAndObject(0x0f, memberships, list => {
      out.varInt(list.length, true);
      for (const sk of list) out.writeClassAndObject(0x22, sk, writeSkin);
    });
    out.varInt(0x7e, true); out.bool(false);
  };

  const writePlaceholder = (ph: OutPlaceholder): void => {
    out.varInt(8, true);
    out.varInt(0x7d, true); out.bool(false);
    out.varInt(0x00, true); out.writeRefObject(ph.slot, writeSlot);
    out.varInt(0x01, true); out.writeStringRef(ph.name);
    out.varInt(0x04, true); out.u8(0);
    out.varInt(0x05, true); out.bool(true);
    out.varInt(0x20, true); out.u8(0);
    out.varInt(0x21, true); out.bool(true);
    out.varInt(0x23, true); out.u8(0);
  };

  const writeAttRef = (ref: OutAttRef | null): void => {
    if (!ref) { out.u8(0); return; }
    if (ref.kind === 'placeholder') {
      out.writeClassAndObject(0x2c, ref.obj, writePlaceholder);
    } else {
      out.writeClassAndObject(ref.obj.classId, ref.obj, writeAttachment);
    }
  };

  const writeSlot = (os: OutSlot): void => {
    const s = os.slot;
    const dark = s.darkColor ?? { r: 0, g: 0, b: 0, a: 1 };
    out.varInt(13, true);
    out.varInt(0x00, true); writeOwner();
    out.varInt(0x01, true); out.writeStringRef(s.name);
    out.varInt(0x02, true); out.writeRefObject(os.bone, writeBone);
    out.varInt(0x03, true); out.bool(true);
    out.varInt(0x04, true); out.writeColorObj(s.color);
    out.varInt(0x05, true); out.writeColorObj(s.color);
    out.varInt(0x07, true); out.writeEnumRef('BlendMode', BLEND_MODE_ORD[s.blend] ?? 1);
    out.varInt(0x08, true); writeAttRef(os.setupAtt);
    out.varInt(0x09, true); writeAttRef(os.setupAtt);
    out.varInt(0x0a, true); out.writeColorObj(dark);
    out.varInt(0x0b, true); out.writeColorObj(dark);
    out.varInt(0x0c, true); out.bool(s.darkColor !== null);
    out.varInt(0x7e, true); out.bool(false);
  };

  const writeBaseAttFields = (oa: OutAttachment): void => {
    out.varInt(0x00, true); out.writeRefObject(oa.slot, writeSlot);
    out.varInt(0x01, true); out.writeStringRef(oa.attName);
    out.varInt(0x04, true); out.writeRefObject(oa.placeholder, writePlaceholder);
    out.varInt(0x05, true); out.bool(!hiddenAttachments.has(`${oa.skin?.fullName ?? ''}\0${oa.slot.slot.name}\0${oa.keyName}`));
    out.varInt(0x20, true); out.writeRefObject(oa.skin, writeSkin);
    out.varInt(0x21, true); out.bool(true);
    out.varInt(0x23, true); out.u8(0);
  };

  const writeWeightsObj = (oa: OutAttachment, isMeshWeights: boolean, geometry = oa): void => {
    const wObj = {};
    out.writeClassAndObject(isMeshWeights ? 0x47 : 0x35, wObj, () => {
      out.varInt(4, true);
      out.varInt(0x00, true); out.writeClassAndObject(oa.classId, oa, writeAttachment);
      out.varInt(0x01, true);
      const bonesList = {};
      out.writeClassAndObject(0x0f, bonesList, () => {
        out.varInt(geometry.weightBones.length, true);
        for (const wb of geometry.weightBones) out.writeClassAndObject(0x0c, wb, writeBone);
      });
      out.varInt(0x02, true);
      const vwList = {};
      out.writeClassAndObject(0x0f, vwList, () => {
        out.varInt(geometry.vertexWeights.length, true);
        for (const vw of geometry.vertexWeights) {
          const vwObj = {};
          out.writeClassAndObject(0x36, vwObj, () => {
            out.varInt(2, true);
            out.varInt(0x00, true); out.writeFloatArray(vw.weights);
            out.varInt(0x01, true); out.writeFloatArray(vw.coords);
          });
        }
      });
      out.varInt(0x03, true);
      if (isMeshWeights) {
        out.writeFloatArray([]);
      } else {
        out.varInt(0x11, true);
        out.writeRefObject({}, () => {});
      }
    });
  };

  const writeAttachment = (oa: OutAttachment): void => {
    if (oa.att.type === 'region') {
      const r: RegionAttachment = oa.att;
      out.varInt(16, true);
      out.varInt(0x06, true); out.f32(r.x);
      out.varInt(0x07, true); out.f32(r.y);
      out.varInt(0x08, true); out.f32(r.scaleX);
      out.varInt(0x09, true); out.f32(r.scaleY);
      out.varInt(0x0a, true); out.f32(r.rotation);
      out.varInt(0x0b, true); out.f32(r.width);
      out.varInt(0x0c, true); out.f32(r.height);
      out.varInt(0x0d, true); out.writeStringRef(oa.imagePath);
      out.varInt(0x0e, true); out.writeColorObj(r.color);
      writeBaseAttFields(oa);
      return;
    }

    if (oa.att.type === 'mesh' || oa.att.spineType === 'linkedmesh') {
      // Spine's editor expects real geometry even for a linked mesh. Only the
      // runtime JSON format permits dropping the inherited arrays.
      const linked = oa.att.type === 'preserved' ? oa.att.raw : undefined;
      let source = oa;
      const visited = new Set<OutAttachment>();
      while (source.parentMesh) {
        if (visited.has(source)) throw new Error('Cyclic linked mesh: ' + oa.keyName);
        visited.add(source);
        source = source.parentMesh;
      }
      if (source.att.type !== 'mesh') throw new Error('Cannot resolve mesh parent: ' + oa.keyName);
      const m = source.att;
      const edges = m.edges?.length ? m.edges.map(index => index / 2) : defaultHullEdges(m.hull);
      out.varInt(27, true);
      out.varInt(0x0c, true); out.writeFloatArray(m.uvs);
      out.varInt(0x0d, true); out.writeShortArray(m.triangles);
      out.varInt(0x0e, true); out.writeStringRef(oa.imagePath);
      out.varInt(0x10, true); out.f32(typeof linked?.width === 'number' ? linked.width : m.width ?? 32);
      out.varInt(0x11, true); out.f32(typeof linked?.height === 'number' ? linked.height : m.height ?? 32);
      out.varInt(0x1a, true); out.writeClassAndObject(0x2e, oa.parentMesh ?? null, writeAttachment);
      out.varInt(0x1b, true); out.bool(!!linked && linked.deform !== false);
      out.varInt(0x22, true); out.u8(0);
      out.varInt(0x07, true); out.varInt(m.hull * 2, false);
      out.varInt(0x08, true); out.writeIntArray(edges);
      out.varInt(0x09, true); out.f32(0);
      out.varInt(0x0a, true); out.f32(1);
      out.varInt(0x0b, true); out.f32(1);
      out.varInt(0x12, true); out.writeFloatArray(source.unweightedVertices);
      out.varInt(0x13, true); out.f32(0);
      out.varInt(0x14, true); out.f32(1);
      out.varInt(0x15, true); out.f32(1);
      out.varInt(0x1c, true); writeWeightsObj(oa, true, source);
      out.varInt(0x1e, true); out.bool(source.weighted);
      out.varInt(0x1f, true);
      if (linked) out.writeColorHexObj(typeof linked.color === 'string' ? linked.color : 'ffffffff');
      else out.writeColorObj(m.color);
      writeBaseAttFields(oa);
      return;
    }

    const raw = oa.att.raw;
    if (oa.att.spineType === 'point') {
      const colorHex = typeof raw.color === 'string' ? raw.color : 'f1f100ff';
      out.varInt(11, true);
      out.varInt(0x06, true); out.f32(typeof raw.x === 'number' ? raw.x : 0);
      out.varInt(0x07, true); out.f32(typeof raw.y === 'number' ? raw.y : 0);
      out.varInt(0x08, true); out.f32(typeof raw.rotation === 'number' ? raw.rotation : 0);
      out.varInt(0x09, true); out.writeColorHexObj(colorHex);
      writeBaseAttFields(oa);
      return;
    }

    // BoundingBox (0x34), Clipping (0x54), Path (0x45)
    const edges = oa.classId === 0x45 ? [1, Math.max(1, oa.vertexCount - 2)] : defaultHullEdges(oa.vertexCount);
    const extraCount = oa.classId === 0x34 ? 0 : oa.classId === 0x54 ? 1 : 3;
    out.varInt(19 + extraCount, true);
    if (oa.classId === 0x54) {
      const endSlot = typeof raw.end === 'string' ? (slotByName.get(raw.end) ?? null) : null;
      out.varInt(0x0c, true); out.writeRefObject(endSlot, writeSlot);
    } else if (oa.classId === 0x45) {
      const lengths = Array.isArray(raw.lengths) ? raw.lengths.filter((n): n is number => typeof n === 'number') : [];
      // Spine keeps one length per knot and replaces a list of another size with zeros.
      while (lengths.length > 0 && lengths.length < oa.vertexCount / 3) lengths.push(lengths[lengths.length - 1]);
      out.varInt(0x0c, true); out.bool(raw.closed === true);
      out.varInt(0x0d, true); out.bool(raw.constantSpeed !== false);
      out.varInt(0x0f, true);
      out.writeRefObject({}, () => {
        out.varInt(lengths.length + 1, true);
        for (const lv of lengths) out.f32(lv);
      });
    }
    const defaultPolyHex = oa.classId === 0x34 ? '60ef00ff' : oa.classId === 0x54 ? 'ce3a3aff' : 'ff7f00ff';
    const colorHex = typeof raw.color === 'string' ? raw.color : defaultPolyHex;
    out.varInt(0x07, true); out.varInt(oa.vertexCount * 2, false);
    out.varInt(0x08, true); out.writeIntArray(edges);
    out.varInt(0x09, true); out.f32(0);
    out.varInt(0x0a, true); out.f32(1);
    out.varInt(0x0b, true); out.f32(1);
    out.varInt(0x12, true); out.writeFloatArray(oa.unweightedVertices);
    out.varInt(0x13, true); out.f32(0);
    out.varInt(0x14, true); out.f32(1);
    out.varInt(0x15, true); out.f32(1);
    out.varInt(0x1c, true); writeWeightsObj(oa, false);
    out.varInt(0x1e, true); out.bool(oa.weighted);
    out.varInt(0x1f, true); out.writeColorHexObj(colorHex);
    writeBaseAttFields(oa);
  };

  const writeConstraint = (c: OutConstraint): void => {
    if (c.classId === 0x38) {
      out.varInt(16, true);
      out.varInt(0x00, true); writeOwner();
      out.varInt(0x01, true); out.writeStringRef(c.name);
      out.varInt(0x02, true);
      out.writeClassAndObject(0x0f, c.bones, list => {
        out.varInt(list.length, true);
        for (const b of list) out.writeClassAndObject(0x0c, b, writeBone);
      });
      out.varInt(0x03, true); out.writeRefObject(c.target, writeBone);
      // Each setting that can be keyed is a pair: the setup value, then the pose.
      const bend = c.bendPositive ? 1 : -1;
      out.varInt(0x04, true); out.varInt(bend, false);
      out.varInt(0x05, true); out.f32(c.mix);
      out.varInt(0x06, true); out.f32(c.mix);
      out.varInt(0x08, true); out.varInt(bend, false);
      out.varInt(0x09, true); out.bool(c.stretch);
      out.varInt(0x0a, true); out.bool(c.stretch);
      out.varInt(0x0b, true); out.bool(c.compress);
      out.varInt(0x0c, true); out.bool(c.compress);
      out.varInt(0x0d, true); out.bool(c.uniform);
      out.varInt(0x0e, true); out.f32(c.softness);
      out.varInt(0x0f, true); out.f32(c.softness);
      out.varInt(0x16, true);
      out.writeClassAndObject(0x0f, c.skins, list => {
        out.varInt(list.length, true);
        for (const sk of list) out.writeClassAndObject(0x22, sk, writeSkin);
      });
      return;
    }
    if (c.classId === 0x41) {
      out.varInt(22, true);
      out.varInt(0x00, true); writeOwner();
      out.varInt(0x01, true); out.writeStringRef(c.name);
      out.varInt(0x03, true); out.writeRefObject(c.target, writeBone);
      out.varInt(0x04, true); out.f32(c.translateMix);
      out.varInt(0x05, true); out.f32(c.translateMix);
      out.varInt(0x06, true); out.f32(c.offsetX);
      out.varInt(0x07, true); out.f32(c.offsetY);
      out.varInt(0x08, true); out.f32(c.rotateMix);
      out.varInt(0x09, true); out.f32(c.rotateMix);
      out.varInt(0x0a, true); out.f32(c.scaleMix);
      out.varInt(0x0b, true); out.f32(c.scaleMix);
      out.varInt(0x0c, true); out.f32(c.shearMix);
      out.varInt(0x0d, true); out.f32(c.shearMix);
      out.varInt(0x0e, true); out.f32(c.offsetRotation);
      out.varInt(0x0f, true); out.bool(false);
      out.varInt(0x10, true); out.f32(c.offsetScaleX);
      out.varInt(0x11, true); out.f32(c.offsetScaleY);
      out.varInt(0x12, true); out.f32(c.offsetShearY);
      out.varInt(0x13, true);
      out.writeClassAndObject(0x0f, c.bones, list => {
        out.varInt(list.length, true);
        for (const b of list) out.writeClassAndObject(0x0c, b, writeBone);
      });
      out.varInt(0x14, true); out.bool(c.local);
      out.varInt(0x15, true); out.bool(c.relative);
      out.varInt(0x16, true);
      out.writeClassAndObject(0x0f, c.skins, list => {
        out.varInt(list.length, true);
        for (const sk of list) out.writeClassAndObject(0x22, sk, writeSkin);
      });
      return;
    }
    // 3.8.75 encodes path skin membership in the skin list (0x16).
    out.varInt(18, true);
    out.varInt(0x00, true); writeOwner();
    out.varInt(0x01, true); out.writeStringRef(c.name);
    out.varInt(0x02, true);
    out.writeClassAndObject(0x0f, c.bones, list => {
      out.varInt(list.length, true);
      for (const b of list) out.writeClassAndObject(0x0c, b, writeBone);
    });
    out.varInt(0x03, true); out.writeRefObject(c.target, writeSlot);
    out.varInt(0x04, true); out.f32(c.position);
    out.varInt(0x05, true); out.f32(c.position);
    out.varInt(0x06, true); out.f32(c.translateMix);
    out.varInt(0x07, true); out.f32(c.translateMix);
    out.varInt(0x08, true); out.f32(c.rotateMix);
    out.varInt(0x09, true); out.f32(c.rotateMix);
    out.varInt(0x0a, true); out.f32(c.offsetRotation);
    out.varInt(0x0b, true); out.bool(true);
    out.varInt(0x0c, true); out.f32(c.spacing);
    out.varInt(0x0d, true); out.f32(c.spacing);
    out.varInt(0x0e, true); out.writeEnumRef('SpacingMode', c.spacingMode);
    out.varInt(0x0f, true); out.writeEnumRef('RotateMode', c.rotateMode);
    out.varInt(0x10, true); out.writeEnumRef('PositionMode', c.positionMode);
    out.varInt(0x16, true);
    out.writeClassAndObject(0x0f, c.skins, list => {
      out.varInt(list.length, true);
      for (const sk of list) out.writeClassAndObject(0x22, sk, writeSkin);
    });
  };

  const writeSkin = (osk: OutSkin): void => {
    out.varInt(8, true);
    out.varInt(0x00, true); writeOwner();
    out.varInt(0x01, true); out.writeStringRef(osk.leafName);
    out.varInt(0x02, true);
    out.writeClassAndObject(0x0f, osk.attachments, list => {
      out.varInt(list.length, true);
      for (const a of list) out.writeClassAndObject(a.classId, a, writeAttachment);
    });
    out.varInt(0x04, true); out.bool(!skInput.notExported?.skins.includes(osk.fullName)); // Export, in Spine
    out.varInt(0x05, true); out.writeClassAndObject(0x6c, osk.folder, writeTreeFolder);
    out.varInt(0x06, true);
    out.writeClassAndObject(0x0f, osk.bones, list => {
      out.varInt(list.length, true);
      for (const b of list) out.writeClassAndObject(0x0c, b, writeBone);
    });
    out.varInt(0x07, true);
    out.writeClassAndObject(0x0f, osk.constraints, list => {
      out.varInt(list.length, true);
      for (const c of list) out.writeClassAndObject(c.classId, c, writeConstraint);
    });
    out.varInt(0x7e, true); out.bool(false);
  };

  for (const osk of outSkins) {
    osk.folder.items.push({ classId: 0x22, obj: osk, write: () => writeSkin(osk) });
  }

  const writeEvent = (ev: OutEvent): void => {
    out.varInt(10, true);
    out.varInt(0x00, true); writeOwner();
    out.varInt(0x02, true); out.writeStringRef(ev.name);
    out.varInt(0x03, true); out.varInt(ev.intVal, false);
    out.varInt(0x04, true); out.f32(ev.floatVal);
    out.varInt(0x05, true); out.writeStringRef(ev.strVal);
    out.varInt(0x06, true); out.writeStringRef(ev.audioPath ?? '');
    out.varInt(0x07, true); out.bool(false);
    out.varInt(0x08, true); out.f32(ev.volume);
    out.varInt(0x09, true); out.f32(ev.balance);
    out.varInt(0x0a, true); out.writeClassAndObject(0x6c, ev.folder, writeTreeFolder);
  };

  for (const ev of outEvents) {
    rootEventFolder.items.push({ classId: 0x23, obj: ev, write: () => writeEvent(ev) });
  }

  // 6. Animations
  const rootAnimFolder: OutTreeFolder = { name: null, parent: null, subfolders: [], items: [] };

  interface BuiltKey {
    frame: number;
    curve?: Curve;
    v1?: number;
    v2?: number;
    v3?: number;
    v4?: number;
    v1Bits?: number;
    v2Bits?: number;
    att?: OutAttRef | null;
    eventInst?: { ev: OutEvent; intVal: number; floatVal: number; strVal: string | null; volume: number; balance: number } | null;
    drawOrderOffsets?: { slot: OutSlot; offset: number }[] | null;
    deformValues?: { total: number; values: Float32Array } | null;
    f11?: number;
  }

  interface BuiltTimeline {
    ord: number;
    slot?: OutSlot | null;
    event?: OutEvent | null;
    attachment?: OutAttachment | null;
    ik?: OutIk | null;
    tf?: OutTransform | null;
    pc?: OutPath | null;
    keys: BuiltKey[];
  }

  // Spine keeps a draw order key as the slots that move and by how many places, like its JSON.
  const slotSetupIndex = new Map(orderedSlots.map((os, index) => [os, index]));
  const drawOrderOffsets = (order: readonly string[] | null | undefined): { slot: OutSlot; offset: number }[] => {
    if (!order) return [];
    const positions = order.map(slotId => slotSetupIndex.get(slotById.get(slotId)!) ?? -1);
    if (positions.length !== orderedSlots.length) return [];
    return encodeDrawOrder(positions).map(({ slotIndex, offset }) => ({ slot: orderedSlots[slotIndex], offset }));
  };

  const outAnimations: Array<{ anim: Animation; write: () => void }> = [];

  for (const anim of doc.animations) {
    const animObj = {};
    const groupMap = new Map<OutBone, BuiltTimeline[]>();
    // Spine identifies a global group by its first channel. Combining draw order
    // and events in a single null-target group silently drops the event keys.
    const globalGroups: [null, BuiltTimeline[]][] = [];
    const addTl = (target: OutBone | null, tl: BuiltTimeline): void => {
      if (tl.keys.length === 0) return;
      if (!target) {
        globalGroups.push([null, [tl]]);
        return;
      }
      let list = groupMap.get(target);
      if (!list) { list = []; groupMap.set(target, list); }
      list.push(tl);
    };

    // Bone timelines
    for (const [boneId, btl] of Object.entries(anim.bones)) {
      const ob = boneById.get(boneId);
      if (!ob) continue;
      if (btl.rotate && btl.rotate.length > 0) {
        addTl(ob, {
          ord: 26,
          keys: btl.rotate.map(k => ({ frame: k.time * fps, curve: k.curve, v1: k.angle })),
        });
      }
      if (btl.translate && btl.translate.length > 0) {
        addTl(ob, {
          ord: 25,
          keys: btl.translate.map(k => ({ frame: k.time * fps, curve: k.curve, v1: k.x, v2: k.y })),
        });
      }
      if (btl.scale && btl.scale.length > 0) {
        addTl(ob, {
          ord: 24,
          keys: btl.scale.map(k => ({ frame: k.time * fps, curve: k.curve, v1: k.x, v2: k.y })),
        });
      }
      if (btl.shear && btl.shear.length > 0) {
        addTl(ob, {
          ord: 68,
          keys: btl.shear.map(k => ({ frame: k.time * fps, curve: k.curve, v1: k.x, v2: k.y })),
        });
      }
    }

    // Slot timelines
    for (const [slotId, stl] of Object.entries(anim.slots)) {
      const os = slotById.get(slotId);
      if (!os) continue;
      if (stl.attachment && stl.attachment.length > 0) {
        addTl(os.bone, {
          ord: 27,
          slot: os,
          keys: stl.attachment.map(k => ({
            frame: k.time * fps,
            att: resolveSlotAttRef(os, k.name),
          })),
        });
      }
      if (stl.color && stl.color.length > 0) {
        addTl(os.bone, {
          ord: 81,
          slot: os,
          keys: stl.color.map(k => ({
            frame: k.time * fps,
            curve: k.curve,
            v1Bits: packLibgdxColorBits(k.color.r, k.color.g, k.color.b, k.color.a),
            v3: k.color.a,
          })),
        });
      } else if (record(stl.preserved) && Array.isArray(stl.preserved.twoColor) && stl.preserved.twoColor.length > 0) {
        const tcKeys: BuiltKey[] = [];
        for (const raw of stl.preserved.twoColor) {
          if (!record(raw)) continue;
          const t = typeof raw.time === 'number' ? raw.time : 0;
          const light = typeof raw.light === 'string' ? parseColor(raw.light) : WHITE;
          const dark = typeof raw.dark === 'string' ? parseColor(`${raw.dark.slice(0, 6)}ff`) : { r: 0, g: 0, b: 0, a: 1 };
          tcKeys.push({
            frame: t * fps,
            curve: parseCurveFromRaw(raw),
            v1Bits: packLibgdxColorBits(light.r, light.g, light.b, light.a),
            v2Bits: packLibgdxColorBits(dark.r, dark.g, dark.b, 1),
            v3: light.a,
          });
        }
        addTl(os.bone, { ord: 81, slot: os, keys: tcKeys });
      }
    }

    // DrawOrder timeline
    if (anim.drawOrder && anim.drawOrder.length > 0) {
      addTl(null, {
        ord: 40,
        keys: anim.drawOrder.map(k => ({
          frame: k.time * fps,
          drawOrderOffsets: drawOrderOffsets(k.order),
        })),
      });
    }

    // Preserved timelines: ik, transform, path, deform, events
    if (record(anim.preserved)) {
      if (record(anim.preserved.ik)) {
        for (const [ikName, rawList] of Object.entries(anim.preserved.ik)) {
          const ik = outIkByName.get(ikName);
          if (!ik || !Array.isArray(rawList)) continue;
          addTl(ik.target, {
            ord: 57,
            ik,
            keys: rawList.filter(record).map(rk => ({
              frame: (typeof rk.time === 'number' ? rk.time : 0) * fps,
              curve: parseCurveFromRaw(rk),
              v1: typeof rk.mix === 'number' ? rk.mix : 1,
              v2: rk.bendPositive === false ? -1 : 1,
              v3: rk.stretch === true ? 1 : 0,
              v4: rk.compress === true ? 1 : 0,
              f11: typeof rk.softness === 'number' ? rk.softness : 0,
            })),
          });
        }
      }

      if (record(anim.preserved.transform)) {
        for (const [tfName, rawList] of Object.entries(anim.preserved.transform)) {
          const tf = outTransformByName.get(tfName);
          if (!tf || !Array.isArray(rawList)) continue;
          addTl(tf.target, {
            ord: 67,
            tf,
            keys: rawList.filter(record).map(rk => ({
              frame: (typeof rk.time === 'number' ? rk.time : 0) * fps,
              curve: parseCurveFromRaw(rk),
              v1: typeof rk.rotateMix === 'number' ? rk.rotateMix : 1,
              v2: typeof rk.translateMix === 'number' ? rk.translateMix : 1,
              v3: typeof rk.scaleMix === 'number' ? rk.scaleMix : 1,
              v4: typeof rk.shearMix === 'number' ? rk.shearMix : 1,
            })),
          });
        }
      }

      const paths = anim.preserved.path ?? anim.preserved.paths;
      if (record(paths)) {
        for (const [pcName, rawChannels] of Object.entries(paths)) {
          const pc = outPathByName.get(pcName);
          if (!pc || !record(rawChannels)) continue;
          if (Array.isArray(rawChannels.position)) {
            addTl(pc.target.bone, {
              ord: 74,
              pc,
              keys: rawChannels.position.filter(record).map(rk => ({
                frame: (typeof rk.time === 'number' ? rk.time : 0) * fps,
                curve: parseCurveFromRaw(rk),
                v1: typeof rk.position === 'number' ? rk.position : 0,
              })),
            });
          }
          if (Array.isArray(rawChannels.spacing)) {
            addTl(pc.target.bone, {
              ord: 73,
              pc,
              keys: rawChannels.spacing.filter(record).map(rk => ({
                frame: (typeof rk.time === 'number' ? rk.time : 0) * fps,
                curve: parseCurveFromRaw(rk),
                v1: typeof rk.spacing === 'number' ? rk.spacing : 0,
              })),
            });
          }
          if (Array.isArray(rawChannels.mix)) {
            addTl(pc.target.bone, {
              ord: 75,
              pc,
              keys: rawChannels.mix.filter(record).map(rk => ({
                frame: (typeof rk.time === 'number' ? rk.time : 0) * fps,
                curve: parseCurveFromRaw(rk),
                v1: typeof rk.rotateMix === 'number' ? rk.rotateMix : 1,
                v2: typeof rk.translateMix === 'number' ? rk.translateMix : 1,
              })),
            });
          }
        }
      }

      const deforms = anim.preserved.deform ?? anim.preserved.ffd;
      if (record(deforms)) {
        for (const [skinName, bySlot] of Object.entries(deforms)) {
          if (!record(bySlot)) continue;
          for (const [slotName, byKey] of Object.entries(bySlot)) {
            const os = slotByName.get(slotName);
            if (!os || !record(byKey)) continue;
            for (const [attKey, rawList] of Object.entries(byKey)) {
              if (!Array.isArray(rawList)) continue;
              const oa = skinName === 'default'
                ? defaultAttBySlotKey.get(`${os.slot.id}\0${attKey}`)
                : skinAttBySkinSlotKey.get(`${skinName}\0${slotName}\0${attKey}`);
              if (!oa) continue;
              const targetAtt = oa.parentMesh ?? oa;
              const nb = targetAtt.weighted ? targetAtt.weightBones.length : 1;
              const total = Math.max(0, targetAtt.vertexCount * nb * 2);
              const dKeys: BuiltKey[] = rawList.filter(record).map(rk => {
                const offset = typeof rk.offset === 'number' ? rk.offset : 0;
                const verts = Array.isArray(rk.vertices) ? rk.vertices.filter((n): n is number => typeof n === 'number') : [];
                const expanded = new Float32Array(total);
                if (verts.length > 0 && total > 0) {
                  if (targetAtt.weighted) {
                    // The key has one x, y pair per bone of each vertex, in the order the vertex names its bones.
                    // Spine keeps a pair for every bound bone of every vertex.
                    let at = -offset;
                    for (let v = 0; v < targetAtt.vertexCount; v++) {
                      for (const bone of targetAtt.vertexBones[v] ?? []) {
                        if (bone >= 0) {
                          expanded[(v * nb + bone) * 2] = verts[at] ?? 0;
                          expanded[(v * nb + bone) * 2 + 1] = verts[at + 1] ?? 0;
                        }
                        at += 2;
                      }
                    }
                  } else {
                    for (let i = 0; i < verts.length && offset + i < total; i++) {
                      expanded[offset + i] = verts[i];
                    }
                  }
                }
                return {
                  frame: (typeof rk.time === 'number' ? rk.time : 0) * fps,
                  curve: parseCurveFromRaw(rk),
                  deformValues: { total, values: expanded },
                };
              });
              addTl(os.bone, { ord: 51, slot: os, attachment: oa, keys: dKeys });
            }
          }
        }
      }

      if (Array.isArray(anim.preserved.events)) {
        const byEvent = new Map<OutEvent, BuiltKey[]>();
        for (const rawEv of anim.preserved.events) {
          if (!record(rawEv) || typeof rawEv.name !== 'string') continue;
          const ev = ensureEvent(rawEv.name);
          let list = byEvent.get(ev);
          if (!list) { list = []; byEvent.set(ev, list); }
          list.push({
            frame: (typeof rawEv.time === 'number' ? rawEv.time : 0) * fps,
            eventInst: {
              ev,
              intVal: typeof rawEv.int === 'number' ? Math.trunc(rawEv.int) : ev.intVal,
              floatVal: typeof rawEv.float === 'number' ? rawEv.float : ev.floatVal,
              strVal: typeof rawEv.string === 'string' ? rawEv.string : ev.strVal,
              volume: typeof rawEv.volume === 'number' ? rawEv.volume : ev.volume,
              balance: typeof rawEv.balance === 'number' ? rawEv.balance : ev.balance,
            },
          });
        }
        for (const [ev, keys] of byEvent) {
          addTl(null, { ord: 36, event: ev, keys });
        }
      }
    }

    const writeAnim = (): void => {
      out.varInt(7, true);
      out.varInt(0x00, true); writeOwner();
      out.varInt(0x01, true); out.writeStringRef(anim.name);
      out.varInt(0x02, true);
      const groupsEntries = [...groupMap, ...globalGroups];
      const groupsArr = {};
      out.writeClassAndObject(0x0f, groupsArr, () => {
        out.varInt(groupsEntries.length, true);
        for (const [targetBone, timelines] of groupsEntries) {
          const groupObj = {};
          const writeGroup = (): void => {
            out.varInt(4, true);
            out.varInt(0x00, true); out.writeRefObject(animObj, writeAnim);
            out.varInt(0x01, true); out.writeRefObject(targetBone, writeBone);
            out.varInt(0x02, true);
            const tlListObj = {};
            out.writeClassAndObject(0x0f, tlListObj, () => {
              out.varInt(timelines.length, true);
              for (const tl of timelines) {
                const tlObj = {};
                const writeTl = (): void => {
                  out.varInt(9, true);
                  out.varInt(0x00, true); out.writeRefObject(groupObj, writeGroup);
                  out.varInt(0x01, true); out.writeEnumRef('Channel', tl.ord);
                  out.varInt(0x02, true);
                  const keysListObj = {};
                  out.writeClassAndObject(0x0f, keysListObj, () => {
                    out.varInt(tl.keys.length, true);
                    for (const k of tl.keys) {
                      const keyObj = {};
                      out.writeClassAndObject(0x52, keyObj, () => {
                        const cf = curveFields(k.curve);
                        out.varInt(17, true);
                        out.varInt(0x00, true); out.writeRefObject(groupObj, writeGroup);
                        out.varInt(0x01, true); out.writeRefObject(tlObj, writeTl);
                        out.varInt(0x02, true); out.f32(k.frame);
                        out.varInt(0x03, true); out.writeEnumRef('CurveType', cf.ord);
                        out.varInt(0x04, true); out.f32(cf.cx1);
                        out.varInt(0x05, true); out.f32(cf.cy1);
                        out.varInt(0x06, true); out.f32(cf.cx2);
                        out.varInt(0x07, true); out.f32(cf.cy2);
                        out.varInt(0x08, true);
                        if (k.v1Bits !== undefined) out.u32(k.v1Bits); else out.f32(k.v1 ?? 0);
                        out.varInt(0x09, true);
                        if (k.v2Bits !== undefined) out.u32(k.v2Bits); else out.f32(k.v2 ?? 0);
                        out.varInt(0x0a, true); out.f32(k.v3 ?? 0);
                        out.varInt(0x0b, true); out.f32(k.v4 ?? 0);
                        out.varInt(0x0d, true); writeAttRef(k.att ?? null);
                        out.varInt(0x0e, true);
                        if (k.eventInst) {
                          const ei = k.eventInst;
                          out.writeRefObject({}, () => {
                            out.varInt(6, true);
                            out.varInt(0x01, true); out.writeRefObject(ei.ev, writeEvent);
                            out.varInt(0x02, true); out.varInt(ei.intVal, false);
                            out.varInt(0x03, true); out.f32(ei.floatVal);
                            out.varInt(0x04, true); out.writeStringRef(ei.strVal);
                            out.varInt(0x05, true); out.f32(ei.volume);
                            out.varInt(0x06, true); out.f32(ei.balance);
                          });
                        } else {
                          out.u8(0);
                        }
                        out.varInt(0x0f, true);
                        if (k.drawOrderOffsets) {
                          out.writeClassAndObject(0x0f, k.drawOrderOffsets, list => {
                            out.varInt(list.length, true);
                            for (const entry of list) {
                              out.writeClassAndObject(0x27, entry, () => {
                                out.varInt(2, true);
                                out.varInt(0x00, true); out.writeRefObject(entry.slot, writeSlot);
                                out.varInt(0x01, true); out.varInt(entry.offset, false);
                              });
                            }
                          });
                        } else {
                          out.u8(0);
                        }
                        out.varInt(0x10, true);
                        if (k.deformValues) {
                          const dv = k.deformValues;
                          out.writeClassAndObject(0x6b, dv, () => {
                            // Blocks of 128 values, each led by the count of its non-zero values.
                            // A block without any carries no values.
                            out.varInt(dv.total, true);
                            out.varInt(Math.ceil(dv.total / DEFORM_BLOCK), true);
                            for (let start = 0; start < dv.total; start += DEFORM_BLOCK) {
                              const block = dv.values.subarray(start, start + DEFORM_BLOCK);
                              const nonZero = block.reduce((count, value) => count + (value !== 0 ? 1 : 0), 0);
                              out.u8(nonZero);
                              if (nonZero > 0) for (const value of block) out.f32(value);
                            }
                          });
                        } else {
                          out.u8(0);
                        }
                        out.varInt(0x11, true); out.f32(k.f11 ?? 0);
                      });
                    }
                  });
                  out.varInt(0x03, true); out.writeRefObject(tl.slot ?? null, writeSlot);
                  out.varInt(0x04, true); out.writeRefObject(tl.event ?? null, writeEvent);
                  out.varInt(0x05, true);
                  if (tl.attachment) out.writeClassAndObject(tl.attachment.classId, tl.attachment, writeAttachment);
                  else out.u8(0);
                  out.varInt(0x06, true);
                  if (tl.ik) out.writeClassAndObject(0x38, tl.ik, writeConstraint);
                  else out.u8(0);
                  out.varInt(0x07, true);
                  if (tl.tf) out.writeClassAndObject(0x41, tl.tf, writeConstraint);
                  else out.u8(0);
                  out.varInt(0x08, true);
                  if (tl.pc) out.writeClassAndObject(0x48, tl.pc, writeConstraint);
                  else out.u8(0);
                };
                out.writeClassAndObject(0x14, tlObj, writeTl);
              }
            });
            out.varInt(0x04, true); out.bool(true);
          };
          out.writeClassAndObject(0x13, groupObj, writeGroup);
        }
      });
      out.varInt(0x03, true); out.bool(false);
      out.varInt(0x05, true); out.bool(!skInput.notExported?.animations.includes(anim.name)); // Export, in Spine
      out.varInt(0x06, true); out.bool(true);
      out.varInt(0x07, true); out.writeClassAndObject(0x6c, rootAnimFolder, writeTreeFolder);
    };

    rootAnimFolder.items.push({ classId: 0x12, obj: animObj, write: writeAnim });
    outAnimations.push({ anim, write: () => out.writeClassAndObject(0x12, animObj, writeAnim) });
  }

  // Write the Skeleton object (classId 0x0b)
  out.writeClassAndObject(0x0b, skelObj, () => {
    out.varInt(31, true);
    out.varInt(0x00, true); out.varInt(2, true);
    out.varInt(0x01, true); out.writeStringRef(skInput.name || 'skeleton');
    out.varInt(0x02, true); out.bool(true);
    out.varInt(0x03, true); out.writeStringRef(imagesRelPath);
    out.varInt(0x04, true);
    out.writeClassAndObject(0x0f, orderedBones, list => {
      out.varInt(list.length, true);
      for (const b of list) out.writeClassAndObject(0x0c, b, writeBone);
    });
    out.varInt(0x06, true);
    out.writeClassAndObject(0x0f, allAttachmentsList, list => {
      out.varInt(list.length, true);
      for (const it of list) {
        if (it.kind === 'ph') out.writeClassAndObject(0x2c, it.obj, writePlaceholder);
        else out.writeClassAndObject(it.obj.classId, it.obj, writeAttachment);
      }
    });
    out.varInt(0x07, true);
    out.writeClassAndObject(0x0f, outAnimations, list => {
      out.varInt(list.length, true);
      for (const a of list) a.write();
    });
    out.varInt(0x08, true);
    out.writeClassAndObject(0x0f, outSkins, list => {
      out.varInt(list.length, true);
      for (const sk of list) out.writeClassAndObject(0x22, sk, writeSkin);
    });
    out.varInt(0x0a, true);
    out.writeClassAndObject(0x0f, outEvents, list => {
      out.varInt(list.length, true);
      for (const ev of list) out.writeClassAndObject(0x23, ev, writeEvent);
    });
    out.varInt(0x0d, true);
    out.writeClassAndObject(0x0f, orderedSlots, list => {
      out.varInt(list.length, true);
      for (const s of list) out.writeClassAndObject(0x0d, s, writeSlot);
    });
    out.varInt(0x0e, true); out.writeEmptyArrayList();
    out.varInt(0x10, true);
    out.writeClassAndObject(0x0f, outIk, list => {
      out.varInt(list.length, true);
      for (const c of list) out.writeClassAndObject(0x38, c, writeConstraint);
    });
    out.varInt(0x16, true);
    out.writeClassAndObject(0x0f, outTransform, list => {
      out.varInt(list.length, true);
      for (const c of list) out.writeClassAndObject(0x41, c, writeConstraint);
    });
    out.varInt(0x17, true);
    out.writeClassAndObject(0x0f, outPath, list => {
      out.varInt(list.length, true);
      for (const c of list) out.writeClassAndObject(0x48, c, writeConstraint);
    });
    out.varInt(0x18, true);
    out.writeRefObject(skInput.bounds ?? null, bounds => {
      // A Java float[4]: Kryo writes length + 1. Spine rejects the project for any other length.
      out.varInt(5, true); out.f32(bounds.x); out.f32(bounds.y); out.f32(bounds.w); out.f32(bounds.h);
    });
    out.varInt(0x19, true);
    out.writeClassAndObject(0x0f, orderedConstraints, list => {
      out.varInt(list.length, true);
      for (const c of list) out.writeClassAndObject(c.classId, c, writeConstraint);
    });
    for (let tag = 0x1a; tag <= 0x20; tag++) {
      out.varInt(tag, true);
      out.writeClassAndObject(0x50, {}, () => {
        out.varInt(1); out.varInt(0); out.bool(false);
      });
    }
    out.varInt(0x21, true);
    out.writeRefObject(outSkins.find(osk => osk.fullName === skInput.selectedSkin) ?? null, writeSkin);
    out.varInt(0x22, true); out.writeStringRef(skInput.audioPath ?? '');
    out.varInt(0x23, true); out.bool(true);
    out.varInt(0x24, true); out.writeEmptyArrayList();
    out.varInt(0x25, true); out.writeClassAndObject(0x6c, rootAnimFolder, writeTreeFolder);
    out.varInt(0x26, true); out.writeClassAndObject(0x6c, rootSkinFolder, writeTreeFolder);
    out.varInt(0x28, true); out.writeClassAndObject(0x6c, rootEventFolder, writeTreeFolder);
    out.varInt(0x7e, true); out.bool(false);
  });
}

