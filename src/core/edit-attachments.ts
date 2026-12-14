import type { Id } from './ids';
import type { RGBA } from './color';
import { createRegion, createSkin, createSlot, type BlendMode, type RegionAttachment, type SkeletonDoc } from './model';

export function addSkin(doc: SkeletonDoc): { doc: SkeletonDoc; skinName: string } {
  const names = new Set(doc.skins.map(skin => skin.name));
  let name = 'skin', suffix = 2;
  while (names.has(name)) name = `skin${suffix++}`;
  return { doc: { ...doc, skins: [...doc.skins, createSkin(name)] }, skinName: name };
}

/** Replace one skin's image under an existing attachment key without changing the setup slot visibility. */
export function overrideSkinRegion(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  imageName: string, width: number, height: number): SkeletonDoc {
  const skinIndex = doc.skins.findIndex(skin => skin.id === skinId);
  if (skinIndex < 0) throw new Error('Skin no longer exists.');
  if (!doc.slots.some(slot => slot.id === slotId)) throw new Error('Slot no longer exists.');
  if (!key || !imageName || !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('Choose a valid image and attachment key.');
  }
  const skins = doc.skins.slice();
  const entries = skins[skinIndex].entries.slice();
  const at = entries.findIndex(entry => entry.slotId === slotId && entry.key === key);
  const item = { slotId, key, attachment: createRegion(imageName, { width, height }) };
  if (at >= 0) entries[at] = item;
  else entries.push(item);
  skins[skinIndex] = { ...skins[skinIndex], entries };
  return { ...doc, skins };
}

/** Add one imported PNG as a visible region on a new slot attached to a bone. */
export function addImageSlot(doc: SkeletonDoc, boneId: Id, name: string, width: number, height: number): SkeletonDoc {
  if (!doc.bones.some(b => b.id === boneId)) throw new Error('Select an existing bone first.');
  if (!name || doc.slots.some(s => s.name === name)) throw new Error(`Slot name '${name}' is already used.`);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) throw new Error('Image dimensions must be positive.');
  const slot = createSlot(name, boneId, { attachmentName: name });
  const skins = doc.skins.map((skin, i) => i === 0 ? {
    ...skin, entries: [...skin.entries, { slotId: slot.id, key: name, attachment: createRegion(name, { width, height }) }],
  } : skin);
  return { ...doc, slots: [...doc.slots, slot], skins };
}

/** Add another named image to an existing slot in the chosen skin. */
export function addRegionToSlot(doc: SkeletonDoc, skinId: Id, slotId: Id, name: string, width: number, height: number): SkeletonDoc {
  if (!doc.slots.some(slot => slot.id === slotId)) throw new Error('Slot no longer exists.');
  const index = doc.skins.findIndex(skin => skin.id === skinId);
  if (index < 0) throw new Error('Skin no longer exists.');
  if (!name || doc.skins[index].entries.some(entry => entry.slotId === slotId && entry.key === name)) {
    throw new Error(`Attachment '${name}' is already used in this slot.`);
  }
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) throw new Error('Image dimensions must be positive.');
  const skins = doc.skins.slice();
  skins[index] = { ...skins[index], entries: [...skins[index].entries,
    { slotId, key: name, attachment: createRegion(name, { width, height }) }] };
  return { ...doc, skins };
}

/** Edit a region in setup mode; its transform is local to the slot's bone. */
export function changeRegion(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  patch: Partial<Pick<RegionAttachment, 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY' | 'width' | 'height'>>): SkeletonDoc {
  const skinIndex = doc.skins.findIndex(skin => skin.id === skinId);
  if (skinIndex < 0) throw new Error('Skin no longer exists.');
  const skin = doc.skins[skinIndex];
  const entryIndex = skin.entries.findIndex(entry => entry.slotId === slotId && entry.key === key);
  if (entryIndex < 0 || skin.entries[entryIndex].attachment.type !== 'region') throw new Error('Region attachment no longer exists.');
  for (const [field, value] of Object.entries(patch)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${field} must be a finite number.`);
    if ((field === 'width' || field === 'height') && value <= 0) throw new Error(`${field} must be positive.`);
  }
  const entries = skin.entries.slice();
  entries[entryIndex] = { ...entries[entryIndex], attachment: { ...entries[entryIndex].attachment, ...patch } };
  const skins = doc.skins.slice();
  skins[skinIndex] = { ...skin, entries };
  return { ...doc, skins };
}

export function changeSlotSetup(doc: SkeletonDoc, slotId: Id, patch: { attachmentName?: string | null; blend?: BlendMode; color?: RGBA; darkColor?: RGBA | null }): SkeletonDoc {
  const index = doc.slots.findIndex(slot => slot.id === slotId);
  if (index < 0) throw new Error('Slot no longer exists.');
  if (patch.attachmentName !== undefined && patch.attachmentName !== null
    && !doc.skins.some(skin => skin.entries.some(entry => entry.slotId === slotId && entry.key === patch.attachmentName))) {
    throw new Error(`Attachment '${patch.attachmentName}' does not exist in this slot.`);
  }
  if (patch.color && Object.values(patch.color).some(v => !Number.isFinite(v) || v < 0 || v > 1)) {
    throw new Error('Slot color channels must be between 0 and 1.');
  }
  if (patch.darkColor && [patch.darkColor.r, patch.darkColor.g, patch.darkColor.b].some(v => !Number.isFinite(v) || v < 0 || v > 1)) {
    throw new Error('Slot dark color channels must be between 0 and 1.');
  }
  const slots = doc.slots.slice();
  const darkPatch = patch.darkColor === undefined ? {} : { darkColor: patch.darkColor ? { r: patch.darkColor.r, g: patch.darkColor.g, b: patch.darkColor.b, a: 1 } : null };
  slots[index] = { ...slots[index], ...patch, ...(patch.color ? { color: { ...patch.color } } : {}), ...darkPatch };
  return { ...doc, slots };
}

/** Setup order is back to front, matching the renderer and Spine JSON slot order. */
export function moveSlotInSetupOrder(doc: SkeletonDoc, slotId: Id, direction: -1 | 1): SkeletonDoc {
  const index = doc.slots.findIndex(slot => slot.id === slotId);
  if (index < 0) throw new Error('Slot no longer exists.');
  const target = index + direction;
  if (target < 0 || target >= doc.slots.length) return doc;
  const slots = doc.slots.slice();
  [slots[index], slots[target]] = [slots[target], slots[index]];
  return { ...doc, slots };
}
