import { setupBounds } from '../../core/bounds';
import { normalizedConstraintExtras } from '../../core/constraint-order';
import { DEFAULT_BONE_COLOR, formatColor, WHITE, type RGBA } from '../../core/color';
import type { Id } from '../../core/ids';
import { getIndex, type DocIndex } from '../../core/lookup';
import type {
  Animation, Attachment, AttachmentKey, Bone, BoneTimelines, ColorKey, Curve, DrawOrderKey, MeshAttachment,
  RegionAttachment, RotateKey, SkeletonDoc, Skin, Slot, SlotTimelines, Vec2Key,
} from '../../core/model';
import { roundNum } from '../numbers';
import { sha1Base64 } from '../sha1';
import { curveToJson, parseCurveJson } from './curves';
import { encodeDrawOrder } from './draw-order';
import { encodeMeshVertices } from './mesh';

export const EXPORT_SPINE_VERSION = '3.8.99';
const IMAGES_PATH = './images/';

type Json = Record<string, unknown>;

const WHITE_HEX = formatColor(WHITE);
const BONE_COLOR_HEX = formatColor(DEFAULT_BONE_COLOR);

// Every number that is written goes through roundNum (6 decimals, never -0), except the integers that are
// indices or counts (triangles, edges, hull, draw order offsets). A field is left out when its rounded value
// is the default, so a value that rounds to the default is never written.
// Objects keyed by user text (skin attachments, timelines by name, preserved sections) are built with
// Object.fromEntries or spread, which keep a key such as "__proto__" as a property of the object itself.
// Preserved data is written as it was read, with two changes for 3.6/3.7 input: curves are converted to the 3.8 form and the
// path constraint section "paths" is renamed "path" (see upgradeCurves and writeAnimation).

/** Sets `out[key]` to the rounded `value`, unless that is `fallback`. */
function putNum(out: Json, key: string, value: number, fallback: number): void {
  const v = roundNum(value);
  if (v !== fallback) out[key] = v;
}

/** Sets `out[key]` to the color as hex, unless that is `fallbackHex`. */
function putColor(out: Json, key: string, color: RGBA, fallbackHex: string): void {
  const hex = formatColor(color);
  if (hex !== fallbackHex) out[key] = hex;
}

const roundAll = (values: readonly number[]): number[] => values.map(roundNum);

/** The array index of `id`; a document that refers to something it does not contain cannot be written. */
function indexOf(map: ReadonlyMap<Id, number>, id: Id, what: string): number {
  const i = map.get(id);
  if (i === undefined) throw new Error(`The document refers to unknown ${what} ${id}`);
  return i;
}

/**
 * Writes `doc` as Spine 3.8 JSON (compact, one line), with skeleton.spine = EXPORT_SPINE_VERSION. `skeleton.hash` is the SHA-1 of the same text without
 * the hash property, so the output is a function of the document alone.
 * Throws Error when the document refers to a bone or slot it does not contain, or has a draw order that is
 * not a permutation of its slots.
 */
export interface SpineWriteOptions {
  prettyPrint?: boolean;
  nonessential?: boolean;
  /** Bonework metadata ignored by Spine runtimes; 3.8 atlas syntax has no PMA field. */
  atlasPremultiplied?: boolean;
}

export function writeSpineJson(doc: SkeletonDoc, options: SpineWriteOptions = {}): string {
  const ix = getIndex(doc);
  const bounds = setupBounds(doc);
  const skeleton: Json = {
    spine: EXPORT_SPINE_VERSION,
    x: roundNum(bounds.x), y: roundNum(bounds.y), width: roundNum(bounds.width), height: roundNum(bounds.height),
    fps: roundNum(doc.fps), images: IMAGES_PATH,
  };
  if (options.atlasPremultiplied !== undefined) skeleton.bonework = { atlasPremultiplied: options.atlasPremultiplied };
  const { ik, transform, path, events } = normalizedConstraintExtras(doc);
  const root: Json = { skeleton, bones: doc.bones.map(b => writeBone(b, doc, ix)), slots: doc.slots.map(s => writeSlot(s, doc, ix)) };
  if (ik !== undefined && ik.length > 0) root.ik = ik;
  if (transform !== undefined && transform.length > 0) root.transform = transform;
  if (path !== undefined && path.length > 0) root.path = path;
  root.skins = doc.skins.map(k => writeSkin(k, doc, ix));
  if (events !== undefined && Object.keys(events).length > 0) root.events = events;
  root.animations = Object.fromEntries(doc.animations.map(a => [a.name, writeAnimation(a, doc, ix)]));
  if (options.nonessential === false) omitEditorData(root);
  root.skeleton = { hash: sha1Base64(JSON.stringify(root)), ...skeleton };
  return JSON.stringify(root, null, options.prettyPrint ? 2 : undefined);
}

/** Keep runtime fields (including bone lengths and region sizes). Never mutate the document. */
function omitEditorData(root: Json): void {
  const skeleton = root.skeleton as Json;
  delete skeleton.fps; delete skeleton.images;
  for (const bone of root.bones as Json[]) delete bone.color;
  for (const skin of root.skins as Json[]) {
    for (const slot of Object.values(skin.attachments as Record<string, Json>)) {
      for (const [key, value] of Object.entries(slot)) {
        const att = { ...(value as Json) };
        if (att.type === 'mesh' || att.type === 'linkedmesh') {
          delete att.edges; delete att.width; delete att.height;
        }
        if (att.type === 'boundingbox' || att.type === 'path' || att.type === 'point' || att.type === 'clipping') delete att.color;
        slot[key] = att;
      }
    }
  }
}

function writeBone(b: Bone, doc: SkeletonDoc, ix: DocIndex): Json {
  const out: Json = { name: b.name };
  if (b.parentId !== null) out.parent = doc.bones[indexOf(ix.boneIndex, b.parentId, 'bone')].name;
  putNum(out, 'length', b.length, 0);
  if (b.transformMode !== 'normal') out.transform = b.transformMode;
  if (b.skinRequired) out.skin = true;
  putNum(out, 'x', b.x, 0);
  putNum(out, 'y', b.y, 0);
  putNum(out, 'rotation', b.rotation, 0);
  putNum(out, 'scaleX', b.scaleX, 1);
  putNum(out, 'scaleY', b.scaleY, 1);
  putNum(out, 'shearX', b.shearX, 0);
  putNum(out, 'shearY', b.shearY, 0);
  putColor(out, 'color', b.color, BONE_COLOR_HEX);
  return out;
}

function writeSlot(s: Slot, doc: SkeletonDoc, ix: DocIndex): Json {
  const out: Json = { name: s.name, bone: doc.bones[indexOf(ix.boneIndex, s.boneId, 'bone')].name };
  putColor(out, 'color', s.color, WHITE_HEX);
  if (s.darkColor !== null) out.dark = formatColor(s.darkColor, false);
  if (s.attachmentName !== null) out.attachment = s.attachmentName;
  if (s.blend !== 'normal') out.blend = s.blend;
  return out;
}

/** `{ name, attachments, ...preserved }`; the attachments are grouped by slot in slot order, each slot in entry order. */
function writeSkin(skin: Skin, doc: SkeletonDoc, ix: DocIndex): Json {
  const bySlot = new Map<number, Array<[string, Json]>>();
  for (const e of skin.entries) {
    const slot = indexOf(ix.slotIndex, e.slotId, 'slot');
    const list = bySlot.get(slot) ?? [];
    list.push([e.key, writeAttachment(e.key, e.attachment, ix)]);
    bySlot.set(slot, list);
  }
  const attachments = Object.fromEntries(
    [...bySlot].sort((a, b) => a[0] - b[0]).map(([slot, list]) => [doc.slots[slot].name, Object.fromEntries(list)]));
  return { name: skin.name, attachments, ...skin.preserved };
}

function writeAttachment(key: string, att: Attachment, ix: DocIndex): Json {
  switch (att.type) {
    case 'preserved': return att.raw;
    case 'region': return writeRegion(key, att);
    case 'mesh': return writeMesh(key, att, ix);
  }
}

/** `name` when it is not the key, `path` when it is set and not the name. */
function putNames(out: Json, key: string, att: RegionAttachment | MeshAttachment): void {
  if (att.name !== key) out.name = att.name;
  if (att.path !== undefined && att.path !== att.name) out.path = att.path;
}

function writeRegion(key: string, att: RegionAttachment): Json {
  const out: Json = {};
  putNames(out, key, att);
  putNum(out, 'x', att.x, 0);
  putNum(out, 'y', att.y, 0);
  putNum(out, 'scaleX', att.scaleX, 1);
  putNum(out, 'scaleY', att.scaleY, 1);
  putNum(out, 'rotation', att.rotation, 0);
  out.width = roundNum(att.width);
  out.height = roundNum(att.height);
  putColor(out, 'color', att.color, WHITE_HEX);
  return out;
}

function writeMesh(key: string, att: MeshAttachment, ix: DocIndex): Json {
  const out: Json = { type: 'mesh' };
  putNames(out, key, att);
  putColor(out, 'color', att.color, WHITE_HEX);
  out.uvs = roundAll(att.uvs);
  out.triangles = att.triangles;
  out.vertices = roundAll(encodeMeshVertices(att.vertices, ix.boneIndex));   // bone indices follow the current bone order
  out.hull = att.hull;
  if (att.edges !== undefined) out.edges = att.edges;
  if (att.width !== undefined) out.width = roundNum(att.width);
  if (att.height !== undefined) out.height = roundNum(att.height);
  return out;
}

/**
 * The timelines in the order slots, bones, drawOrder, then the preserved sections. Bones and slots follow the
 * skeleton order. Empty timelines are left out: Spine runtimes fail on a timeline without keys.
 */
function writeAnimation(anim: Animation, doc: SkeletonDoc, ix: DocIndex): Json {
  const out: Json = {};
  const slots = namedTimelines(anim.slots, ix.slotIndex, 'slot', doc.slots, writeSlotTimelines);
  if (slots.length > 0) out.slots = Object.fromEntries(slots);
  const bones = namedTimelines(anim.bones, ix.boneIndex, 'bone', doc.bones, writeBoneTimelines);
  if (bones.length > 0) out.bones = Object.fromEntries(bones);
  if (anim.drawOrder !== undefined && anim.drawOrder.length > 0) out.drawOrder = writeDrawOrder(anim.drawOrder, doc, ix);
  // 3.6 named the path constraint timelines "paths", 3.8 reads "path"; an animation that has both keeps both as they are.
  const renamePaths = !Object.hasOwn(anim.preserved, 'path');
  const depths: Record<string, number> = { ik: 1, transform: 1, path: 2, paths: 2, deform: 3, ffd: 3, events: 0 };
  const preserved = Object.entries(anim.preserved).flatMap(([section, value]): Array<[string, unknown]> => {
    const cleaned = Object.hasOwn(depths, section) ? pruneEmptyTimelines(value, depths[section]) : upgradeCurves(value);
    return cleaned === undefined ? [] : [[section === 'paths' && renamePaths ? 'path' : section, cleaned]];
  });
  return { ...out, ...Object.fromEntries(preserved) };
}

/** Only prune timeline containers. An empty vertices array inside a deform key means reset. */
function pruneEmptyTimelines(value: unknown, depth: number): unknown {
  if (depth === 0) return Array.isArray(value) && value.length === 0 ? undefined : upgradeCurves(value);
  if (Array.isArray(value)) return value.length === 0 ? undefined : upgradeCurves(value);
  if (!value || typeof value !== 'object') return value;
  const entries = Object.entries(value).flatMap(([key, child]): Array<[string, unknown]> => {
    const cleaned = pruneEmptyTimelines(child, depth - 1);
    return cleaned === undefined ? [] : [[key, cleaned]];
  });
  return entries.length ? Object.fromEntries(entries) : undefined;
}

/** `[name, json]` for each bone or slot that has timelines, in skeleton order, without the ones that write nothing. */
function namedTimelines<T>(
  byId: Readonly<Record<Id, T>>, indices: ReadonlyMap<Id, number>, what: string, items: ReadonlyArray<{ name: string }>,
  write: (timelines: T) => Json,
): Array<[string, Json]> {
  return Object.entries(byId)
    .map(([id, timelines]): [number, Json] => [indexOf(indices, id, what), write(timelines)])
    .sort((a, b) => a[0] - b[0])
    .filter(([, json]) => Object.keys(json).length > 0)
    .map(([i, json]): [string, Json] => [items[i].name, json]);
}

/** A key starts with its time, left out when 0. */
function keyAt(time: number): Json {
  const out: Json = {};
  putNum(out, 'time', time, 0);
  return out;
}

/** The curve with its numbers rounded first, so that a control point that rounds to its default is not written. */
function curveJson(curve: Curve): Json {
  if (curve.type !== 'bezier') return curveToJson(curve);
  return curveToJson({
    type: 'bezier', cx1: roundNum(curve.cx1), cy1: roundNum(curve.cy1), cx2: roundNum(curve.cx2), cy2: roundNum(curve.cy2),
  });
}

/** Spine 3.6 and 3.7 write a bezier as `curve: [cx1, cy1, cx2, cy2]`, which 3.8 runtimes cannot read; 3.8 has no "linear" curve either. */
function isOldCurve(v: unknown): boolean {
  return v === 'linear' || (Array.isArray(v) && v.length === 4 && v.every(n => typeof n === 'number' && Number.isFinite(n)));
}

/**
 * A copy of preserved timeline data (deform, twoColor, ik, ...) with the curve of every key in the 3.8 form, like the
 * keys Bonework writes itself: `curve: [...]` becomes `curve`, `c2`, `c3`, `c4` (rounded), `curve: "linear"` is dropped.
 * Everything else is copied as it is. Only a list of four numbers counts as a curve, because an attachment can be called
 * "curve" and then holds a list of keys.
 */
function upgradeCurves(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(upgradeCurves);
  if (typeof value !== 'object' || value === null) return value;
  const o = value as Json;
  return Object.fromEntries(Object.entries(o).flatMap(([key, v]): Array<[string, unknown]> =>
    key === 'curve' && isOldCurve(v)
      ? Object.entries(curveJson(parseCurveJson(o, 'preserved timeline')))
      : [[key, upgradeCurves(v)]]));
}

function writeRotateKey(k: RotateKey): Json {
  const out = keyAt(k.time);
  putNum(out, 'angle', k.angle, 0);
  return { ...out, ...curveJson(k.curve) };
}

/** translate and shear leave out 0, scale leaves out 1. */
const vec2Writer = (fallback: number) => (k: Vec2Key): Json => {
  const out = keyAt(k.time);
  putNum(out, 'x', k.x, fallback);
  putNum(out, 'y', k.y, fallback);
  return { ...out, ...curveJson(k.curve) };
};

function writeColorKey(k: ColorKey): Json {
  return { ...keyAt(k.time), color: formatColor(k.color), ...curveJson(k.curve) };
}

/** `name` is always written, as `null` when the key hides the attachment. */
function writeAttachmentKey(k: AttachmentKey): Json {
  return { ...keyAt(k.time), name: k.name };
}

function writeBoneTimelines(t: BoneTimelines): Json {
  const out: Json = {};
  if (t.rotate !== undefined && t.rotate.length > 0) out.rotate = t.rotate.map(writeRotateKey);
  if (t.translate !== undefined && t.translate.length > 0) out.translate = t.translate.map(vec2Writer(0));
  if (t.scale !== undefined && t.scale.length > 0) out.scale = t.scale.map(vec2Writer(1));
  if (t.shear !== undefined && t.shear.length > 0) out.shear = t.shear.map(vec2Writer(0));
  return out;
}

function writeSlotTimelines(t: SlotTimelines): Json {
  const out: Json = {};
  if (t.attachment !== undefined && t.attachment.length > 0) out.attachment = t.attachment.map(writeAttachmentKey);
  if (t.color !== undefined && t.color.length > 0) out.color = t.color.map(writeColorKey);
  const preserved = Object.fromEntries(Object.entries(t.preserved ?? {}).flatMap(([key, value]): Array<[string, unknown]> => {
    const cleaned = key === 'twoColor' ? pruneEmptyTimelines(value, 0) : upgradeCurves(value);
    return cleaned === undefined ? [] : [[key, cleaned]];
  }));
  return { ...out, ...preserved };
}

/** A key with `order: null`, or an order equal to the setup order, is just its time; otherwise it lists the offsets by slot name. */
function writeDrawOrder(keys: readonly DrawOrderKey[], doc: SkeletonDoc, ix: DocIndex): Json[] {
  return keys.map(k => {
    const out = keyAt(k.time);
    if (k.order === null) return out;
    if (k.order.length !== doc.slots.length) throw new Error('Draw order does not list every slot');
    const offsets = encodeDrawOrder(k.order.map(id => indexOf(ix.slotIndex, id, 'slot')));
    if (offsets.length > 0) out.offsets = offsets.map(o => ({ slot: doc.slots[o.slotIndex].name, offset: o.offset }));
    return out;
  });
}
