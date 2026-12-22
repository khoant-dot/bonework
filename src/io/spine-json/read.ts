import { WHITE } from '../../core/color';
import type { Id } from '../../core/ids';
import {
  createBone, createRegion, createSkin, createSlot,
  type Animation, type Attachment, type AttachmentRef, type BlendMode, type Bone, type MeshAttachment, type PreservedData,
  type RegionAttachment, type SkeletonDoc, type Skin, type Slot, type TransformMode,
} from '../../core/model';
import { SpineFormatError } from './errors';
import {
  asArray, asObject, fail, field, isObject, numberArray, optBoolean, optColor, optNumber, optString, reqNumber, reqString,
  type JsonObject,
} from './json-values';
import { decodeMeshVertices } from './mesh';
import { readAnimations, type SkeletonNames } from './read-animations';

export interface SpineReadResult { doc: SkeletonDoc; warnings: string[]; version: string | null; imagesPath: string | null; atlasPremultiplied?: boolean }

const ARE_KEPT = 'are kept on export but cannot be edited in this version.';
const TRANSFORM_MODES: readonly TransformMode[] = ['normal', 'onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection'];
const BLEND_MODES: readonly BlendMode[] = ['normal', 'additive', 'multiply', 'screen'];

/**
 * Reads the JSON of a Spine 3.6, 3.7 or 3.8 skeleton. Whatever Bonework cannot edit is kept in the doc
 * (`extras`, `preserved`) and reported in `warnings`. A file it cannot read throws SpineFormatError.
 * Bones must come parent first, the way Spine writes them.
 */
export function readSpineJson(text: string): SpineReadResult {
  const { root, skeleton, bones: rawBones } = parseRoot(text);
  const warnings: string[] = [];
  const version = readVersion(skeleton, warnings);
  const fps = optNumber(skeleton, 'fps', 30, 'skeleton');
  const images = optString(skeleton, 'images', 'skeleton');
  const metadata = field(skeleton, 'bonework');
  const atlasPremultiplied = isObject(metadata) && typeof metadata.atlasPremultiplied === 'boolean' ? metadata.atlasPremultiplied : undefined;
  const { list: bones, byName: boneByName } = readBones(rawBones, warnings);
  const slots = readSlots(field(root, 'slots'), boneByName);
  const slotIndex = new Map<string, number>();
  slots.forEach((s, i) => { if (!slotIndex.has(s.name)) slotIndex.set(s.name, i); });
  const names: SkeletonNames = { bones: boneByName, slots, slotIndex };
  const skins = readSkins(field(root, 'skins'), names, bones.map(b => b.id), warnings);
  const animations = readAnimations(field(root, 'animations'), names, warnings);
  const extras = { ...readExtras(root, warnings), ...readProjectData(metadata, bones, slots, skins, animations) };
  return {
    doc: { bones, slots, skins, animations, fps, extras },
    warnings,
    version,
    imagesPath: images === undefined || images === '' ? null : images,
    ...(atlasPremultiplied === undefined ? {} : { atlasPremultiplied }),
  };
}

/**
 * What Bonework's reader of a Spine project adds under `skeleton.bonework`: the Export switches and the bones meshes
 * are bound to, by name. Here they turn into ids. A name that is not in the skeleton is skipped; `skin: null` is
 * the default skin.
 */
function readProjectData(
  metadata: unknown, bones: readonly Bone[], slots: readonly Slot[], skins: readonly Skin[], animations: readonly Animation[],
): Pick<PreservedData, 'notExported' | 'bindings'> {
  if (!isObject(metadata)) return {};
  const first = <T extends { id: Id; name: string }>(list: readonly T[]): Map<string, Id> => {
    const map = new Map<string, Id>();
    for (const item of list) if (!map.has(item.name)) map.set(item.name, item.id);
    return map;
  };
  const boneIds = first(bones), slotIds = first(slots), skinIds = first(skins), animationIds = first(animations);
  const idsOf = (value: unknown, ids: ReadonlyMap<string, Id>): Id[] =>
    (Array.isArray(value) ? value : []).flatMap(name => typeof name === 'string' && ids.has(name) ? [ids.get(name)!] : []);
  const refOf = (value: unknown): AttachmentRef | null => {
    if (!isObject(value) || typeof value.slot !== 'string' || typeof value.key !== 'string') return null;
    const skinId = skinIds.get(typeof value.skin === 'string' ? value.skin : 'default'), slotId = slotIds.get(value.slot);
    return skinId === undefined || slotId === undefined ? null : { skinId, slotId, key: value.key };
  };
  const out: Pick<PreservedData, 'notExported' | 'bindings'> = {};
  const hidden = metadata.notExported;
  if (isObject(hidden)) {
    out.notExported = {
      skins: idsOf(hidden.skins, skinIds), animations: idsOf(hidden.animations, animationIds),
      attachments: (Array.isArray(hidden.attachments) ? hidden.attachments : []).flatMap(item => refOf(item) ?? []),
    };
  }
  if (Array.isArray(metadata.bindings)) {
    out.bindings = metadata.bindings.flatMap(item => {
      const ref = refOf(item);
      return ref && isObject(item) ? [{ ...ref, boneIds: idsOf(item.bones, boneIds), idle: idsOf(item.idle, boneIds) }] : [];
    });
  }
  return out;
}

function parseRoot(text: string): { root: JsonObject; skeleton: JsonObject; bones: unknown[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch (e) {
    throw new SpineFormatError(`Invalid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (isObject(parsed)) {
    const skeleton = field(parsed, 'skeleton');
    const bones = field(parsed, 'bones');
    if (isObject(skeleton) && Array.isArray(bones)) return { root: parsed, skeleton, bones };
  }
  return fail('Not a Spine skeleton file (missing "skeleton" or "bones").');
}

function readVersion(skeleton: JsonObject, warnings: string[]): string | null {
  const version = optString(skeleton, 'spine', 'skeleton');
  if (version === undefined || version === '') {
    warnings.push('No Spine version in file; reading it as 3.8.');
    return null;
  }
  const m = /^(\d+)\.(\d+)/.exec(version);
  if (m === null || Number(m[1]) !== 3 || Number(m[2]) < 6 || Number(m[2]) > 8) {
    return fail(`Spine ${version} is not supported (3.6–3.8 only).`);
  }
  return version;
}

/** Bones in file order. A parent is looked up among the bones before it only; when names repeat, the first bone wins. */
function readBones(raw: unknown[], warnings: string[]): { list: Bone[]; byName: Map<string, Bone> } {
  const list: Bone[] = [];
  const byName = new Map<string, Bone>();
  raw.forEach((item, i) => {
    const path = `bones[${i}]`;
    const o = asObject(item, path);
    const name = reqString(o, 'name', path);
    const parentName = optString(o, 'parent', path);
    let parentId: Id | null = null;
    if (parentName === undefined) {
      if (i > 0) fail(`Bone '${name}' has no parent; only the first bone can be the root.`);
    } else {
      const parent = byName.get(parentName);
      if (parent === undefined) fail(`Bone '${name}' has unknown parent '${parentName}'.`);
      parentId = parent.id;
    }
    const bone = createBone(name, parentId);
    bone.length = optNumber(o, 'length', bone.length, path);
    bone.x = optNumber(o, 'x', bone.x, path);
    bone.y = optNumber(o, 'y', bone.y, path);
    bone.rotation = optNumber(o, 'rotation', bone.rotation, path);
    bone.scaleX = optNumber(o, 'scaleX', bone.scaleX, path);
    bone.scaleY = optNumber(o, 'scaleY', bone.scaleY, path);
    bone.shearX = optNumber(o, 'shearX', bone.shearX, path);
    bone.shearY = optNumber(o, 'shearY', bone.shearY, path);
    const mode = optString(o, 'transform', path) ?? bone.transformMode;
    if (!isTransformMode(mode)) fail(`Invalid transform mode '${mode}' at ${path}.transform`);
    bone.transformMode = mode;
    if (mode !== 'normal') warnings.push(`Bone '${name}' uses transform mode '${mode}'; constraint interactions may not preview exactly.`);
    bone.skinRequired = optBoolean(o, 'skin', path);
    bone.color = optColor(o, 'color', path) ?? bone.color;
    list.push(bone);
    if (!byName.has(name)) byName.set(name, bone);
  });
  return { list, byName };
}

function isTransformMode(v: string): v is TransformMode {
  return (TRANSFORM_MODES as readonly string[]).includes(v);
}

function isBlendMode(v: string): v is BlendMode {
  return (BLEND_MODES as readonly string[]).includes(v);
}

function readSlots(raw: unknown, bones: ReadonlyMap<string, Bone>): Slot[] {
  if (raw === undefined) return [];
  return asArray(raw, 'slots').map((item, i) => {
    const path = `slots[${i}]`;
    const o = asObject(item, path);
    const name = reqString(o, 'name', path);
    const boneName = reqString(o, 'bone', path);
    const bone = bones.get(boneName);
    if (bone === undefined) fail(`Slot '${name}' has unknown bone '${boneName}'.`);
    const slot = createSlot(name, bone.id);
    slot.color = optColor(o, 'color', path) ?? slot.color;
    slot.darkColor = optColor(o, 'dark', path) ?? null;
    const blend = optString(o, 'blend', path) ?? slot.blend;
    if (!isBlendMode(blend)) fail(`Invalid blend mode '${blend}' at ${path}.blend`);
    slot.blend = blend;
    const attachment = field(o, 'attachment');
    if (attachment !== undefined && attachment !== null) {
      if (typeof attachment !== 'string') fail(`Expected a string at ${path}.attachment`);
      slot.attachmentName = attachment;
    }
    return slot;
  });
}

/**
 * Skins: an array (3.8) or an object keyed by skin name (3.6, 3.7). The skin called "default" comes first, because
 * the default skin is `skins[0]`, and the others keep their file order. A file without one gets an empty "default".
 */
function readSkins(raw: unknown, names: SkeletonNames, boneIds: readonly Id[], warnings: string[]): Skin[] {
  const skins: Skin[] = [];
  if (Array.isArray(raw)) {
    raw.forEach((item, i) => {
      const path = `skins[${i}]`;
      const o = asObject(item, path);
      const skin = createSkin(reqString(o, 'name', path));
      const attachments = field(o, 'attachments');
      if (attachments !== undefined) {
        readSkinAttachments(skin, asObject(attachments, `${path}.attachments`), `${path}.attachments`, names, boneIds, warnings);
      }
      const rest = Object.entries(o).filter(([key]) => key !== 'name' && key !== 'attachments');   // bones, ik, transform, path
      if (rest.length > 0) {
        skin.preserved = Object.fromEntries(rest);
        warnings.push(`Skin '${skin.name}' bones/constraints are preserved; skin-dependent constraints preview where supported.`);
      }
      skins.push(skin);
    });
  } else if (isObject(raw)) {
    for (const [name, def] of Object.entries(raw)) {
      const skin = createSkin(name);
      readSkinAttachments(skin, asObject(def, `skins.${name}`), `skins.${name}`, names, boneIds, warnings);
      skins.push(skin);
    }
  } else if (raw !== undefined) {
    fail('Expected an array or an object at skins');
  }
  // findAttachment treats skins[0] as the default skin, so it must be the one called "default": move it first
  // (the object form lists integer-like names before it), or add an empty one when the file has none.
  const at = skins.findIndex(k => k.name === 'default');
  if (at < 0) skins.unshift(createSkin('default'));
  else if (at > 0) skins.unshift(...skins.splice(at, 1));
  return skins;
}

/** `bySlot` maps slot name -> attachment key -> attachment; `path` names it. */
function readSkinAttachments(
  skin: Skin, bySlot: JsonObject, path: string, names: SkeletonNames, boneIds: readonly Id[], warnings: string[],
): void {
  for (const [slotName, attachments] of Object.entries(bySlot)) {
    const index = names.slotIndex.get(slotName);
    if (index === undefined) fail(`Skin '${skin.name}' references unknown slot '${slotName}'.`);
    const slot = names.slots[index];
    const slotPath = `${path}.${slotName}`;
    for (const [key, def] of Object.entries(asObject(attachments, slotPath))) {
      const attachment = readAttachment(key, asObject(def, `${slotPath}.${key}`), `${slotPath}.${key}`, slot.name, boneIds, warnings);
      skin.entries.push({ slotId: slot.id, key, attachment });
    }
  }
}

/** Regions (no `type`, or "region") and meshes are read; any other type is kept verbatim as `preserved`. */
function readAttachment(
  key: string, o: JsonObject, path: string, slotName: string, boneIds: readonly Id[], warnings: string[],
): Attachment {
  const type = optString(o, 'type', path) ?? 'region';
  switch (type) {
    case 'region': return readRegion(key, o, path);
    case 'mesh': return readMesh(key, o, path, boneIds);
    default:
      warnings.push(type === 'linkedmesh'
        ? `Attachment '${key}' (linkedmesh) in slot '${slotName}' is preserved and rendered when its source mesh is available.`
        : type === 'path'
          ? `Attachment '${key}' (path) in slot '${slotName}' is preserved; compatible path points can be edited in setup.`
        : type === 'clipping' || type === 'boundingbox'
          ? `Attachment '${key}' (${type}) in slot '${slotName}' is preserved; unweighted polygon points can be edited in setup.`
        : `Attachment '${key}' (${type}) in slot '${slotName}' is kept on export but cannot be edited in this version.`);
      return { type: 'preserved', spineType: type, raw: o };
  }
}

/** `name` defaults to the attachment's key in the skin. */
function readRegion(key: string, o: JsonObject, path: string): RegionAttachment {
  const region = createRegion(optString(o, 'name', path) ?? key);
  const imagePath = optString(o, 'path', path);
  if (imagePath !== undefined) region.path = imagePath;
  region.x = optNumber(o, 'x', region.x, path);
  region.y = optNumber(o, 'y', region.y, path);
  region.rotation = optNumber(o, 'rotation', region.rotation, path);
  region.scaleX = optNumber(o, 'scaleX', region.scaleX, path);
  region.scaleY = optNumber(o, 'scaleY', region.scaleY, path);
  region.width = optNumber(o, 'width', region.width, path);
  region.height = optNumber(o, 'height', region.height, path);
  region.color = optColor(o, 'color', path) ?? region.color;
  return region;
}

function readMesh(key: string, o: JsonObject, path: string, boneIds: readonly Id[]): MeshAttachment {
  const uvs = numberArray(field(o, 'uvs'), `${path}.uvs`);
  const triangles = numberArray(field(o, 'triangles'), `${path}.triangles`);
  const vertices = decodeMeshVertices(numberArray(field(o, 'vertices'), `${path}.vertices`), uvs.length, boneIds);
  const mesh: MeshAttachment = {
    type: 'mesh', name: optString(o, 'name', path) ?? key, color: optColor(o, 'color', path) ?? { ...WHITE },
    uvs, triangles, vertices, hull: reqNumber(o, 'hull', path),
  };
  const imagePath = optString(o, 'path', path);
  if (imagePath !== undefined) mesh.path = imagePath;
  const edges = field(o, 'edges');
  if (edges !== undefined) mesh.edges = numberArray(edges, `${path}.edges`);
  if (field(o, 'width') !== undefined) mesh.width = optNumber(o, 'width', 0, path);
  if (field(o, 'height') !== undefined) mesh.height = optNumber(o, 'height', 0, path);
  return mesh;
}

/** `ik`, `transform`, `path` and `events` are kept as they are; an empty one has nothing to keep and is dropped. */
function readExtras(root: JsonObject, warnings: string[]): PreservedData {
  const extras: PreservedData = {};
  const constraints = [['ik', 'IK constraints'], ['transform', 'Transform constraints'], ['path', 'Path constraints']] as const;
  for (const [key, label] of constraints) {
    const raw = field(root, key);
    if (raw === undefined) continue;
    const list = asArray(raw, key);
    if (list.length > 0) {
      extras[key] = list;
      warnings.push(key === 'ik'
        ? 'IK constraints are preserved; supported one/two bone IK can be previewed and edited.'
        : `${label} are preserved; supported constraints can be previewed and edited.`);
    }
  }
  const events = field(root, 'events');
  if (events !== undefined) {
    const byName = asObject(events, 'events');
    if (Object.keys(byName).length > 0) {
      extras.events = byName;
      warnings.push('Events are preserved and can be edited in the Events panel.');
    }
  }
  return extras;
}
