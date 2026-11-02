import type { Id } from '../../core/ids';
import {
  createAnimation,
  type Animation, type AttachmentKey, type Bone, type BoneTimelines, type ColorKey, type DrawOrderKey,
  type RotateKey, type Slot, type SlotTimelines, type Vec2Key,
} from '../../core/model';
import { parseCurveJson } from './curves';
import { decodeDrawOrder, type DrawOrderOffset } from './draw-order';
import {
  asArray, asObject, colorOf, fail, field, optNumber, reqNumber, reqString,
  type JsonObject,
} from './json-values';

/** The bones and slots an animation may refer to by name. When names repeat, the first one wins. */
export interface SkeletonNames {
  bones: ReadonlyMap<string, Bone>;
  slots: readonly Slot[];
  slotIndex: ReadonlyMap<string, number>;
}

/** Reads the `animations` object, in file order. Timelines Bonework cannot edit go to `preserved` with a warning. */
export function readAnimations(raw: unknown, names: SkeletonNames, warnings: string[]): Animation[] {
  if (raw === undefined) return [];
  return Object.entries(asObject(raw, 'animations')).map(([name, def]) =>
    readAnimation(name, asObject(def, `animations.${name}`), names, warnings));
}

function readAnimation(name: string, def: JsonObject, names: SkeletonNames, warnings: string[]): Animation {
  const anim = createAnimation(name);
  const path = `animations.${name}`;
  const preserved: Array<[string, unknown]> = [];
  for (const [section, value] of Object.entries(def)) {
    switch (section) {
      case 'bones': anim.bones = readBoneTimelines(name, value, `${path}.bones`, names, warnings); break;
      case 'slots': anim.slots = readSlotTimelines(name, value, `${path}.slots`, names, warnings); break;
      case 'drawOrder': anim.drawOrder = readDrawOrder(name, value, `${path}.drawOrder`, names, warnings); break;
      default:
        preserved.push([section, value]);
        warnings.push(section === 'deform'
          ? `Animation '${name}': deform timelines are preserved; mesh deformation previews and unweighted vertex keys can be edited.`
          : section === 'ik'
            ? `Animation '${name}': IK timelines are preserved; supported IK mix and bend keys can be edited.`
            : section === 'events'
              ? `Animation '${name}': event timelines are preserved and can be edited.`
              : section === 'transform' || section === 'path'
                ? `Animation '${name}': ${section} timelines are preserved; supported constraint keys can be edited.`
            : `Animation '${name}': ${section} timelines are kept on export but cannot be edited in this version.`);
    }
  }
  anim.preserved = Object.fromEntries(preserved);
  return anim;
}

/**
 * The keys of one timeline. A missing `time` is 0. Keys that are not in time order are sorted (a stable sort,
 * so keys with the same time keep their order) and `outOfOrder` is added to the warnings.
 */
function readKeys<K extends { time: number }>(
  raw: unknown, path: string, readKey: (o: JsonObject, path: string) => K, outOfOrder: string, warnings: string[],
): K[] {
  const keys = asArray(raw, path).map((item, i) => {
    const keyPath = `${path}[${i}]`;
    return readKey(asObject(item, keyPath), keyPath);
  });
  if (keys.some((k, i) => i > 0 && k.time < keys[i - 1].time)) {
    warnings.push(outOfOrder);
    keys.sort((a, b) => a.time - b.time);
  }
  return keys;
}

const timeOf = (o: JsonObject, path: string): number => optNumber(o, 'time', 0, path);

const readRotateKey = (o: JsonObject, path: string): RotateKey =>
  ({ time: timeOf(o, path), angle: optNumber(o, 'angle', 0, path), curve: parseCurveJson(o, path) });

/** translate and shear default to 0, scale to 1. */
const vec2Reader = (fallback: number) => (o: JsonObject, path: string): Vec2Key =>
  ({ time: timeOf(o, path), x: optNumber(o, 'x', fallback, path), y: optNumber(o, 'y', fallback, path), curve: parseCurveJson(o, path) });

const readColorKey = (o: JsonObject, path: string): ColorKey =>
  ({ time: timeOf(o, path), color: colorOf(field(o, 'color'), `${path}.color`), curve: parseCurveJson(o, path) });

/** A missing or null `name` hides the attachment. */
function readAttachmentKey(o: JsonObject, path: string): AttachmentKey {
  const time = timeOf(o, path);
  const name = field(o, 'name');
  if (name === undefined || name === null) return { time, name: null };
  if (typeof name !== 'string') fail(`Expected a string at ${path}.name`);
  return { time, name };
}

function readBoneTimelines(
  anim: string, raw: unknown, path: string, names: SkeletonNames, warnings: string[],
): Record<Id, BoneTimelines> {
  const entries: Array<[Id, BoneTimelines]> = [];
  for (const [boneName, value] of Object.entries(asObject(raw, path))) {
    const bone = names.bones.get(boneName);
    if (bone === undefined) fail(`Animation '${anim}' references unknown bone '${boneName}'.`);
    const bonePath = `${path}.${boneName}`;
    const timelines: BoneTimelines = {};
    for (const [kind, keys] of Object.entries(asObject(value, bonePath))) {
      const keysPath = `${bonePath}.${kind}`;
      const outOfOrder = `Animation '${anim}': keys out of order on bone '${boneName}' ${kind}; sorted by time.`;
      switch (kind) {
        case 'rotate': timelines.rotate = readKeys(keys, keysPath, readRotateKey, outOfOrder, warnings); break;
        case 'translate': timelines.translate = readKeys(keys, keysPath, vec2Reader(0), outOfOrder, warnings); break;
        case 'scale': timelines.scale = readKeys(keys, keysPath, vec2Reader(1), outOfOrder, warnings); break;
        case 'shear': timelines.shear = readKeys(keys, keysPath, vec2Reader(0), outOfOrder, warnings); break;
        default:
          // Spine 3.6-3.8 has no other bone timeline, and BoneTimelines has nowhere to keep one.
          warnings.push(`Animation '${anim}': ${kind} timelines on bone '${boneName}' are not supported and were dropped.`);
      }
    }
    entries.push([bone.id, timelines]);
  }
  return Object.fromEntries(entries);
}

function readSlotTimelines(
  anim: string, raw: unknown, path: string, names: SkeletonNames, warnings: string[],
): Record<Id, SlotTimelines> {
  const entries: Array<[Id, SlotTimelines]> = [];
  for (const [slotName, value] of Object.entries(asObject(raw, path))) {
    const index = names.slotIndex.get(slotName);
    if (index === undefined) fail(`Animation '${anim}' references unknown slot '${slotName}'.`);
    const slotPath = `${path}.${slotName}`;
    const timelines: SlotTimelines = {};
    const preserved: Array<[string, unknown]> = [];
    for (const [kind, keys] of Object.entries(asObject(value, slotPath))) {
      const keysPath = `${slotPath}.${kind}`;
      const outOfOrder = `Animation '${anim}': keys out of order on slot '${slotName}' ${kind}; sorted by time.`;
      switch (kind) {
        case 'attachment': timelines.attachment = readKeys(keys, keysPath, readAttachmentKey, outOfOrder, warnings); break;
        case 'color': timelines.color = readKeys(keys, keysPath, readColorKey, outOfOrder, warnings); break;
        default:   // twoColor and the like
          preserved.push([kind, keys]);
          warnings.push(`Animation '${anim}': ${kind} timelines on slot '${slotName}' are kept on export but cannot be edited in this version.`);
      }
    }
    if (preserved.length > 0) timelines.preserved = Object.fromEntries(preserved);
    entries.push([names.slots[index].id, timelines]);
  }
  return Object.fromEntries(entries);
}

/** Offsets name their slots; a key without offsets, or with an empty list, is the setup order (`order: null`). */
function readDrawOrder(anim: string, raw: unknown, path: string, names: SkeletonNames, warnings: string[]): DrawOrderKey[] {
  const readKey = (o: JsonObject, keyPath: string): DrawOrderKey => {
    const time = timeOf(o, keyPath);
    const rawOffsets = field(o, 'offsets');
    if (rawOffsets === undefined) return { time, order: null };
    const offsetsPath = `${keyPath}.offsets`;
    const list = asArray(rawOffsets, offsetsPath);
    if (list.length === 0) return { time, order: null };
    const offsets = list.map((item, i): DrawOrderOffset => {
      const offsetPath = `${offsetsPath}[${i}]`;
      const entry = asObject(item, offsetPath);
      const slotName = reqString(entry, 'slot', offsetPath);
      const slotIndex = names.slotIndex.get(slotName);
      if (slotIndex === undefined) fail(`Animation '${anim}' references unknown slot '${slotName}'.`);
      return { slotIndex, offset: reqNumber(entry, 'offset', offsetPath) };
    });
    return { time, order: decodeDrawOrder(names.slots.length, offsets).map(i => names.slots[i].id) };
  };
  return readKeys(raw, path, readKey, `Animation '${anim}': keys out of order on drawOrder; sorted by time.`, warnings);
}
