import { withoutNewLoop } from './constraint-checks';
import { newId, type Id } from './ids';
import { record, type Raw } from './constraint-values';
import { reparentRegionTransform, reparentUnweightedMesh } from './edit-attachments';
import type { Animation, DrawOrderKey, SkeletonDoc, Slot } from './model';
import { createSetupPose, updateWorldTransforms } from './pose';
import { renameAttachmentRefs } from './spine-project-data';

/** Deep-copy plain data. Own keys such as "__proto__" stay own properties. */
export function copyData<T>(value: T): T {
  if (Array.isArray(value)) return value.map(copyData) as T;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, copyData(child)])) as T;
}

export function freshId(prefix: string, taken: ReadonlySet<Id>): Id {
  let id = newId(prefix);
  while (taken.has(id)) id = newId(prefix);
  return id;
}

/** "name copy", "name copy 2", ... — the first one not in `taken`. */
export function uniqueCopyName(taken: ReadonlySet<string>, source: string, fallback: string): string {
  const base = `${source.trim() || fallback} copy`;
  let name = base, suffix = 2;
  while (taken.has(name)) name = `${base} ${suffix++}`;
  return name;
}

function slotOf(doc: SkeletonDoc, id: Id): Slot {
  const slot = doc.slots.find(item => item.id === id);
  if (!slot) throw new Error('Slot no longer exists.');
  return slot;
}

const DEFORM_CHANNELS = ['deform', 'ffd'] as const;

/**
 * Deform (and legacy FFD) timelines are Spine data keyed by skin name, then slot name, then attachment key.
 * `edit` receives one skin's slot map and returns it unchanged, or a replacement. Emptied maps are pruned.
 */
export function mapDeformData(animations: readonly Animation[], edit: (skinName: string, slots: Raw) => Raw): Animation[] {
  return animations.map(anim => {
    let preserved = anim.preserved;
    for (const channel of DEFORM_CHANNELS) {
      const root = preserved[channel];
      if (!record(root)) continue;
      let changed = false;
      const entries: [string, unknown][] = [];
      for (const [skinName, slots] of Object.entries(root)) {
        if (!record(slots)) { entries.push([skinName, slots]); continue; }
        const next = edit(skinName, slots);
        if (next === slots) { entries.push([skinName, slots]); continue; }
        changed = true;
        if (Object.keys(next).length) entries.push([skinName, next]);
      }
      if (!changed) continue;
      preserved = { ...preserved };
      if (entries.length) preserved[channel] = Object.fromEntries(entries);
      else delete preserved[channel];
    }
    return preserved === anim.preserved ? anim : { ...anim, preserved };
  });
}

export function renameKey(object: Raw, from: string, to: string): Raw {
  return Object.fromEntries(Object.entries(object).map(([key, value]) => [key === from ? to : key, value]));
}

/** Keep every key a full permutation of the setup order, and null when it equals the setup order. */
export function normalizedDrawOrder(keys: readonly DrawOrderKey[] | undefined, setup: readonly Id[],
  transform: (order: Id[]) => Id[]): DrawOrderKey[] | undefined {
  if (!keys) return keys;
  return keys.map(key => {
    if (key.order === null) return key;
    const order = transform(key.order);
    return { ...key, order: order.length === setup.length && order.every((id, i) => id === setup[i]) ? null : order };
  });
}

function checkedSlotName(doc: SkeletonDoc, name: string, except?: Id): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Slot name cannot be empty.');
  if (doc.slots.some(slot => slot.id !== except && slot.name === trimmed)) throw new Error(`A slot named "${trimmed}" already exists.`);
  return trimmed;
}

function hasDeformFor(animations: readonly Animation[], slotName: string): string | null {
  for (const anim of animations) for (const channel of DEFORM_CHANNELS) {
    const root = anim.preserved[channel];
    if (!record(root)) continue;
    for (const slots of Object.values(root)) if (record(slots) && Object.hasOwn(slots, slotName)) return anim.name;
  }
  return null;
}

/**
 * Rename a slot. Slots are referenced by ID everywhere except the Spine data Bonework keeps verbatim:
 * path constraint targets, clipping end slots, and deform timelines.
 */
export function renameSlot(doc: SkeletonDoc, id: Id, name: string): SkeletonDoc {
  const slot = slotOf(doc, id), next = checkedSlotName(doc, name, id);
  if (slot.name === next) return doc;
  const clash = hasDeformFor(doc.animations, next);
  if (clash) throw new Error(`Animation "${clash}" already contains deform data for "${next}". Choose another slot name.`);
  const skins = doc.skins.map(skin => {
    const entries = skin.entries.map(entry => {
      const att = entry.attachment;
      return att.type === 'preserved' && att.spineType === 'clipping' && att.raw.end === slot.name
        ? { ...entry, attachment: { ...att, raw: { ...att.raw, end: next } } } : entry;
    });
    return entries.some((entry, i) => entry !== skin.entries[i]) ? { ...skin, entries } : skin;
  });
  const extras = doc.extras.path ? { ...doc.extras, path: doc.extras.path.map(value =>
    record(value) && value.target === slot.name ? { ...value, target: next } : value) } : doc.extras;
  return { ...doc,
    slots: doc.slots.map(item => item.id === id ? { ...item, name: next } : item), skins, extras,
    animations: mapDeformData(doc.animations, (_, slots) => Object.hasOwn(slots, slot.name) ? renameKey(slots, slot.name, next) : slots) };
}

/** Copy one slot in place, including its skin entries and animation data. Its bone and image files stay shared. */
export function duplicateSlot(doc: SkeletonDoc, id: Id): { doc: SkeletonDoc; slot: Slot } {
  const source = slotOf(doc, id);
  const slotId = freshId('s', new Set(doc.slots.map(slot => slot.id)));
  const name = uniqueCopyName(new Set(doc.slots.map(slot => slot.name)), source.name, 'slot');
  const slot: Slot = { ...copyData(source), id: slotId, name };
  const slots = doc.slots.flatMap(item => item.id === id ? [item, slot] : [item]);
  const setup = slots.map(item => item.id);
  const skins = doc.skins.map(skin => ({ ...skin, entries: [
    ...skin.entries,
    ...skin.entries.filter(entry => entry.slotId === id).map(entry => {
      const attachment = copyData(entry.attachment);
      if (attachment.type === 'preserved' && attachment.spineType === 'clipping' && attachment.raw.end === source.name)
        attachment.raw.end = name;
      return { ...copyData(entry), slotId, attachment };
    }),
  ] }));
  const animations = mapDeformData(doc.animations.map(anim => {
    const timeline = anim.slots[id];
    const next = timeline ? { ...anim, slots: { ...anim.slots, [slotId]: copyData(timeline) } } : anim;
    const drawOrder = normalizedDrawOrder(next.drawOrder, setup,
      order => order.flatMap(item => item === id ? [item, slotId] : [item]));
    return drawOrder ? { ...next, drawOrder } : next;
  }), (_, map) => Object.hasOwn(map, source.name)
    ? Object.fromEntries([...Object.entries(map), [name, copyData(map[source.name])]]) : map);
  return { doc: { ...doc, slots, skins, animations }, slot };
}

/** Links to the slots that would break (and cannot be repaired automatically) if they were deleted. */
export function slotRemovalDependencies(doc: SkeletonDoc, ids: readonly Id[]): string[] {
  const gone = new Set(ids), names = new Set(doc.slots.filter(slot => gone.has(slot.id)).map(slot => slot.name));
  const result: string[] = [];
  for (const value of doc.extras.path ?? []) {
    if (record(value) && typeof value.target === 'string' && names.has(value.target))
      result.push(`Path constraint "${String(value.name)}" follows slot "${value.target}".`);
  }
  const slotName = new Map(doc.slots.map(slot => [slot.id, slot.name]));
  for (const skin of doc.skins) for (const entry of skin.entries) {
    const att = entry.attachment;
    if (gone.has(entry.slotId) || att.type !== 'preserved' || att.spineType !== 'clipping') continue;
    if (typeof att.raw.end === 'string' && names.has(att.raw.end))
      result.push(`Clipping "${entry.key}" in slot "${slotName.get(entry.slotId) ?? '?'}" ends at slot "${att.raw.end}".`);
  }
  return result;
}

/** Remove slots and everything stored on them. Callers check `slotRemovalDependencies` first. */
export function dropSlots(doc: SkeletonDoc, ids: readonly Id[]): SkeletonDoc {
  const gone = new Set(ids), names = new Set(doc.slots.filter(slot => gone.has(slot.id)).map(slot => slot.name));
  if (!gone.size) return doc;
  const slots = doc.slots.filter(slot => !gone.has(slot.id)), setup = slots.map(slot => slot.id);
  const skins = doc.skins.map(skin => skin.entries.some(entry => gone.has(entry.slotId))
    ? { ...skin, entries: skin.entries.filter(entry => !gone.has(entry.slotId)) } : skin);
  const animations = doc.animations.map(anim => {
    const timelines = Object.fromEntries(Object.entries(anim.slots).filter(([slotId]) => !gone.has(slotId)));
    const next: Animation = { ...anim, slots: timelines };
    const drawOrder = normalizedDrawOrder(anim.drawOrder, setup, order => order.filter(id => !gone.has(id)));
    if (drawOrder) next.drawOrder = drawOrder;
    return next;
  });
  return { ...doc, slots, skins, animations: mapDeformData(animations, (_, map) => {
    if (![...names].some(name => Object.hasOwn(map, name))) return map;
    return Object.fromEntries(Object.entries(map).filter(([name]) => !names.has(name)));
  }) };
}

export function removeSlot(doc: SkeletonDoc, id: Id): SkeletonDoc {
  slotOf(doc, id);
  const dependencies = slotRemovalDependencies(doc, [id]);
  if (dependencies.length) throw new Error(`${dependencies[0]} Change that link before deleting.`);
  return dropSlots(doc, [id]);
}

function keyExists(doc: SkeletonDoc, slotId: Id, key: string, exceptSkin?: Id): boolean {
  return doc.skins.some(skin => skin.id !== exceptSkin && skin.entries.some(entry => entry.slotId === slotId && entry.key === key));
}

/**
 * Rename an attachment key in a slot. The key is a placeholder shared by every skin, so all skins follow.
 * Linked-mesh parents, the slot's setup attachment, animation attachment keys and deform timelines follow too.
 */
export function renameAttachment(doc: SkeletonDoc, slotId: Id, key: string, name: string): SkeletonDoc {
  const slot = slotOf(doc, slotId), next = name.trim();
  if (!next) throw new Error('Attachment name cannot be empty.');
  if (!keyExists(doc, slotId, key)) throw new Error('Attachment no longer exists.');
  if (next === key) return doc;
  if (keyExists(doc, slotId, next)) throw new Error(`Attachment "${next}" already exists in slot "${slot.name}".`);
  for (const anim of doc.animations) for (const channel of DEFORM_CHANNELS) {
    const root = anim.preserved[channel];
    if (!record(root)) continue;
    for (const slots of Object.values(root)) {
      const map = record(slots) ? slots[slot.name] : undefined;
      if (record(map) && Object.hasOwn(map, next))
        throw new Error(`Animation "${anim.name}" already contains deform data for "${next}". Choose another attachment name.`);
    }
  }
  const skins = doc.skins.map(skin => {
    const entries = skin.entries.map(entry => {
      if (entry.slotId !== slotId) return entry;
      let attachment = entry.attachment;
      if (attachment.type === 'preserved' && attachment.spineType === 'linkedmesh') {
        let raw = attachment.raw;
        // A linked mesh with no image of its own draws the image named after its key: keep drawing it.
        if (entry.key === key && raw.path === undefined && raw.name === undefined) raw = { ...raw, name: key };
        if (raw.parent === key) raw = { ...raw, parent: next };
        if (raw !== attachment.raw) attachment = { ...attachment, raw };
      }
      return entry.key === key ? { ...entry, key: next, attachment } : attachment !== entry.attachment ? { ...entry, attachment } : entry;
    });
    return entries.some((entry, i) => entry !== skin.entries[i]) ? { ...skin, entries } : skin;
  });
  const animations = doc.animations.map(anim => {
    const timeline = anim.slots[slotId];
    if (!timeline?.attachment?.some(item => item.name === key)) return anim;
    const attachment = timeline.attachment.map(item => item.name === key ? { ...item, name: next } : item);
    return { ...anim, slots: { ...anim.slots, [slotId]: { ...timeline, attachment } } };
  });
  return { ...doc, skins, extras: renameAttachmentRefs(doc.extras, slotId, key, next),
    slots: doc.slots.map(item => item.id === slotId && item.attachmentName === key ? { ...item, attachmentName: next } : item),
    animations: mapDeformData(animations, (_, map) => {
      const inner = map[slot.name];
      return record(inner) && Object.hasOwn(inner, key) ? { ...map, [slot.name]: renameKey(inner, key, next) } : map;
    }) };
}

/** What still needs the attachment, so deleting it would leave a dangling reference. */
export function attachmentRemovalDependencies(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string): string[] {
  const skin = doc.skins.find(item => item.id === skinId);
  if (!skin) throw new Error('Skin no longer exists.');
  const result: string[] = [], defaultName = doc.skins[0]?.name;
  for (const other of doc.skins) for (const entry of other.entries) {
    if (entry.slotId !== slotId || (other.id === skinId && entry.key === key)) continue;
    const att = entry.attachment;
    if (att.type !== 'preserved' || att.spineType !== 'linkedmesh' || att.raw.parent !== key) continue;
    const parentSkin = typeof att.raw.skin === 'string' ? att.raw.skin : defaultName;
    if (parentSkin === skin.name) result.push(`Linked mesh "${entry.key}" in skin "${other.name}" uses it as its parent.`);
  }
  if (!keyExists(doc, slotId, key, skinId)) {
    for (const anim of doc.animations) {
      if ((anim.slots[slotId]?.attachment ?? []).some(item => item.name === key))
        result.push(`Animation "${anim.name}" keys attachment "${key}".`);
    }
  }
  return result;
}

/** Remove one skin's attachment, along with its own deform keys. Shared image files stay in the project. */
export function removeAttachment(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string): SkeletonDoc {
  const slot = slotOf(doc, slotId), skinIndex = doc.skins.findIndex(item => item.id === skinId);
  if (skinIndex < 0) throw new Error('Skin no longer exists.');
  const skin = doc.skins[skinIndex];
  if (!skin.entries.some(entry => entry.slotId === slotId && entry.key === key)) throw new Error('Attachment no longer exists.');
  const dependencies = attachmentRemovalDependencies(doc, skinId, slotId, key);
  if (dependencies.length) throw new Error(`${dependencies[0]} Change that link before deleting.`);
  const skins = doc.skins.slice();
  skins[skinIndex] = { ...skin, entries: skin.entries.filter(entry => !(entry.slotId === slotId && entry.key === key)) };
  const vanished = !keyExists({ ...doc, skins }, slotId, key);
  return { ...doc, skins,
    slots: doc.slots.map(item => item.id === slotId && vanished && item.attachmentName === key ? { ...item, attachmentName: null } : item),
    animations: mapDeformData(doc.animations, (skinName, map) => {
      const inner = map[slot.name];
      if (skinName !== skin.name || !record(inner) || !Object.hasOwn(inner, key)) return map;
      const rest = Object.fromEntries(Object.entries(inner).filter(([name]) => name !== key));
      const copy = Object.entries(map).filter(([name]) => name !== slot.name);
      return Object.fromEntries(Object.keys(rest).length ? [...copy, [slot.name, rest]] : copy);
    }) };
}

/**
 * Move a slot to another bone in Setup mode (Spine-style slot reparenting).
 * When `preserveWorld` is true, region and unweighted mesh attachments keep their exact visual placement.
 */
export function reparentSlot(doc: SkeletonDoc, slotId: Id, boneId: Id, preserveWorld = true): SkeletonDoc {
  const slot = slotOf(doc, slotId);
  if (slot.boneId === boneId) return doc;
  const oldIndex = doc.bones.findIndex(b => b.id === slot.boneId);
  const newIndex = doc.bones.findIndex(b => b.id === boneId);
  if (newIndex < 0) throw new Error('Target bone no longer exists.');
  const slots = doc.slots.map(item => item.id === slotId ? { ...item, boneId } : item);
  withoutNewLoop(doc, { ...doc, slots });
  if (!preserveWorld || oldIndex < 0) return { ...doc, slots };
  const pose = createSetupPose(doc, doc.skins[0] ?? null);
  updateWorldTransforms(doc, pose);
  const oldBone = pose.world[oldIndex], newBone = pose.world[newIndex];
  const skins = doc.skins.map(skin => {
    let changed = false;
    const entries = skin.entries.map(entry => {
      if (entry.slotId !== slotId) return entry;
      const att = entry.attachment;
      if (att.type === 'region') {
        changed = true;
        return { ...entry, attachment: reparentRegionTransform(oldBone, newBone, att) };
      }
      if (att.type === 'mesh' && !att.vertices.weighted) {
        changed = true;
        return { ...entry, attachment: reparentUnweightedMesh(oldBone, newBone, att) };
      }
      return entry;
    });
    return changed ? { ...skin, entries } : skin;
  });
  return { ...doc, slots, skins };
}

/**
 * Move an attachment placeholder (across all skins that define it) from one slot to another in Setup mode.
 * Preserves world placement when the target slot lives on a different bone.
 */
export function moveAttachmentToSlot(doc: SkeletonDoc, fromSlotId: Id, key: string, toSlotId: Id, preserveWorld = true): SkeletonDoc {
  if (fromSlotId === toSlotId) return doc;
  const fromSlot = slotOf(doc, fromSlotId), toSlot = slotOf(doc, toSlotId);
  if (!keyExists(doc, fromSlotId, key)) throw new Error('Attachment no longer exists.');
  if (keyExists(doc, toSlotId, key)) throw new Error(`Attachment "${key}" already exists in slot "${toSlot.name}".`);
  for (const anim of doc.animations) {
    if ((anim.slots[fromSlotId]?.attachment ?? []).some(item => item.name === key)) {
      throw new Error(`Animation "${anim.name}" keys attachment "${key}" on slot "${fromSlot.name}".`);
    }
    for (const channel of DEFORM_CHANNELS) {
      const root = anim.preserved[channel];
      if (!record(root)) continue;
      for (const slotMap of Object.values(root)) {
        const inner = record(slotMap) ? slotMap[fromSlot.name] : undefined;
        if (record(inner) && Object.hasOwn(inner, key)) {
          throw new Error(`Animation "${anim.name}" has deform keys for "${key}" on slot "${fromSlot.name}".`);
        }
      }
    }
  }
  for (const skin of doc.skins) for (const entry of skin.entries) {
    if (entry.slotId !== fromSlotId) continue;
    const att = entry.attachment;
    if (att.type !== 'preserved' || att.spineType !== 'linkedmesh') continue;
    if (entry.key === key && att.raw.parent !== key)
      throw new Error(`The linked mesh "${key}" has to stay in the slot of its parent mesh "${String(att.raw.parent)}".`);
    if (entry.key !== key && att.raw.parent === key) {
      throw new Error(`Linked mesh "${entry.key}" in slot "${fromSlot.name}" uses "${key}" as its parent.`);
    }
  }
  const differentBone = fromSlot.boneId !== toSlot.boneId;
  const pose = preserveWorld && differentBone ? (() => { const p = createSetupPose(doc, doc.skins[0] ?? null); updateWorldTransforms(doc, p); return p; })() : null;
  const oldBone = pose ? pose.world[doc.bones.findIndex(b => b.id === fromSlot.boneId)] : undefined;
  const newBone = pose ? pose.world[doc.bones.findIndex(b => b.id === toSlot.boneId)] : undefined;
  const skins = doc.skins.map(skin => {
    let changed = false;
    const entries = skin.entries.map(entry => {
      if (entry.slotId !== fromSlotId || entry.key !== key) return entry;
      changed = true;
      let attachment = entry.attachment;
      if (oldBone && newBone) {
        if (attachment.type === 'region') attachment = reparentRegionTransform(oldBone, newBone, attachment);
        else if (attachment.type === 'mesh' && !attachment.vertices.weighted) attachment = reparentUnweightedMesh(oldBone, newBone, attachment);
      }
      return { ...entry, slotId: toSlotId, attachment };
    });
    return changed ? { ...skin, entries } : skin;
  });
  const wasVisible = fromSlot.attachmentName === key;
  const slots = doc.slots.map(item => {
    if (item.id === fromSlotId && wasVisible) return { ...item, attachmentName: null };
    if (item.id === toSlotId && wasVisible && item.attachmentName === null) return { ...item, attachmentName: key };
    return item;
  });
  return withoutNewLoop(doc, { ...doc, slots, skins });
}
