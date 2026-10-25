import type { Id } from '../core/ids';
import { getIndex } from '../core/lookup';
import { imageNameOf, type SkeletonDoc } from '../core/model';
import { collectPreservedRefs } from './preserved-refs';

/** The images an export can draw from. `names` lists them all, so that unused ones can be reported. */
export interface ImageCatalog { has(name: string): boolean; names?: readonly string[] }
export interface ValidationResult { errors: string[]; warnings: string[] }
/** `scale` is the export scale; the one warning that depends on it is only given when it is known. */
export interface ValidateOptions { scale?: number }

/** The names that occur more than once, each once, in order of their second occurrence. */
function duplicated(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const name of names) {
    if (seen.has(name)) repeated.add(name); else seen.add(name);
  }
  return [...repeated];
}

/** Adds `key` to the set kept under `id`; false when it was already there. */
function addKey(map: Map<Id, Set<string>>, id: Id, key: string): boolean {
  const keys = map.get(id) ?? new Set<string>();
  const isNew = !keys.has(key);
  keys.add(key);
  map.set(id, keys);
  return isNew;
}

/** True when constraints, or bones and constraints of a skin, are kept verbatim: scaling does not reach them. */
function hasKeptConstraintData(doc: SkeletonDoc): boolean {
  const { ik, transform, path } = doc.extras;
  return [ik, transform, path].some(list => list !== undefined && list.length > 0)
    || doc.skins.some(skin => Object.keys(skin.preserved).length > 0);
}

/**
 * Everything that stops an export (`errors`) or only deserves a look (`warnings`). Bones, slots and skins are scanned
 * as arrays, because the lookup tables keep the first of two equal names and would hide the second. An error that does
 * not name its object (empty name, animation keys for a dead bone) is given once per kind, or once per animation.
 */
export function validateForExport(doc: SkeletonDoc, images: ImageCatalog, options: ValidateOptions = {}): ValidationResult {
  const ix = getIndex(doc);
  const errors: string[] = [];
  const warnings: string[] = [];

  if (doc.bones.filter(b => b.parentId === null).length !== 1) errors.push('Skeleton must have exactly one root bone.');
  if (doc.bones.some(b => b.name === '')) errors.push('Bone with an empty name.');
  if (doc.slots.some(s => s.name === '')) errors.push('Slot with an empty name.');
  for (const n of duplicated(doc.bones.map(b => b.name).filter(n => n !== ''))) errors.push(`Duplicate bone name '${n}'.`);
  for (const n of duplicated(doc.slots.map(s => s.name).filter(n => n !== ''))) errors.push(`Duplicate slot name '${n}'.`);
  for (const n of duplicated(doc.skins.map(k => k.name))) errors.push(`Duplicate skin name '${n}'.`);
  // The writer keys animations by name, so a second one with the same name silently replaces the first.
  if (doc.animations.some(an => an.name === '')) errors.push('Animation with an empty name.');
  for (const n of duplicated(doc.animations.map(an => an.name).filter(n => n !== ''))) errors.push(`Duplicate animation name '${n}'.`);

  // The writer looks up the parent of a bone, the bone of a slot, the slot of an entry and the bones of a weighted mesh by id.
  for (const b of doc.bones) if (b.parentId !== null && !ix.boneIndex.has(b.parentId)) errors.push(`Bone '${b.name}' has a parent that no longer exists.`);
  for (const s of doc.slots) if (!ix.boneIndex.has(s.boneId)) errors.push(`Slot '${s.name}' is attached to a bone that no longer exists.`);

  const usedImages = new Set<string>();
  const slotsWithAttachments = new Set<Id>();
  const definedKeys = new Map<Id, Set<string>>();   // slot id -> attachment keys that some skin defines
  for (const skin of doc.skins) {
    const keysInSkin = new Map<Id, Set<string>>();   // the same, for this skin only: a repeat here is lost on export
    const repeated = new Map<Id, Set<string>>();
    let deadSlot = false;
    for (const { slotId, key, attachment } of skin.entries) {
      const slotAt = ix.slotIndex.get(slotId);
      if (slotAt === undefined) {   // nothing else is said about an entry that has no slot
        if (!deadSlot) errors.push(`Skin '${skin.name}' has an attachment for a slot that no longer exists.`);
        deadSlot = true;
        continue;
      }
      const slotName = doc.slots[slotAt].name;
      slotsWithAttachments.add(slotId);
      addKey(definedKeys, slotId, key);
      if (!addKey(keysInSkin, slotId, key) && addKey(repeated, slotId, key)) {
        errors.push(`Duplicate attachment name '${key}' in slot '${slotName}', skin '${skin.name}'.`);
      }
      if (attachment.type === 'mesh' && attachment.vertices.weighted
        && attachment.vertices.influences.some(inf => inf.boneIds.some(id => !ix.boneIndex.has(id)))) {
        errors.push(`Mesh '${key}' in slot '${slotName}', skin '${skin.name}' is weighted to a bone that no longer exists.`);
      }
      const image = imageNameOf(key, attachment);
      if (image === null) continue;
      usedImages.add(image);
      if (!images.has(image)) errors.push(`Missing image '${image}' (attachment '${key}' in slot '${slotName}', skin '${skin.name}').`);
    }
  }

  for (const anim of doc.animations) {
    if (Object.keys(anim.bones).some(id => !ix.boneIndex.has(id))) errors.push(`Animation '${anim.name}' has keys for a bone that no longer exists.`);
    if (Object.keys(anim.slots).some(id => !ix.slotIndex.has(id))) errors.push(`Animation '${anim.name}' has keys for a slot that no longer exists.`);
    for (const { time, order } of anim.drawOrder ?? []) {
      const valid = order === null
        || (order.length === doc.slots.length && new Set(order).size === order.length && order.every(id => ix.slotIndex.has(id)));
      if (!valid) errors.push(`Animation '${anim.name}' has an invalid draw order key at ${time}s.`);
    }
  }

  const refs = collectPreservedRefs(doc);
  for (const n of refs.bones) if (!ix.boneByName.has(n)) errors.push(`Kept constraint/skin data references missing bone '${n}'.`);
  for (const n of refs.slots) if (!ix.slotByName.has(n)) errors.push(`Kept constraint/skin data references missing slot '${n}'.`);

  for (const n of new Set(images.names ?? [])) if (!usedImages.has(n)) warnings.push(`Image '${n}' is not used by any attachment.`);
  for (const slot of doc.slots) if (!slotsWithAttachments.has(slot.id)) warnings.push(`Slot '${slot.name}' has no attachments.`);
  for (const anim of doc.animations) {
    for (const [slotId, timelines] of Object.entries(anim.slots)) {
      const slot = ix.slotIndex.get(slotId);
      if (slot === undefined) continue;   // reported above
      const shown = new Set<string>();
      for (const { name } of timelines.attachment ?? []) {
        if (name === null || shown.has(name) || definedKeys.get(slotId)?.has(name)) continue;
        shown.add(name);
        warnings.push(`Animation '${anim.name}' shows attachment '${name}' in slot '${doc.slots[slot].name}', which no skin defines.`);
      }
    }
  }
  if (options.scale !== undefined && options.scale !== 1 && hasKeptConstraintData(doc)) {
    warnings.push('Scale is not applied to kept constraint data.');
  }
  return { errors, warnings };
}
