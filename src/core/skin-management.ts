import { newId, type Id } from './ids';
import { record, type Raw } from './constraint-values';
import type { SkeletonDoc, Skin } from './model';

function skinOf(doc: SkeletonDoc, id: Id): Skin {
  const skin = doc.skins.find(item => item.id === id);
  if (!skin) throw new Error('Skin no longer exists.');
  return skin;
}

export function isDefaultSkin(doc: SkeletonDoc, skin: Skin): boolean {
  return skin.id === doc.skins[0]?.id || skin.name === 'default';
}

function copyData<T>(value: T): T {
  if (Array.isArray(value)) return value.map(copyData) as T;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, copyData(child)])) as T;
}

function checkedName(doc: SkeletonDoc, name: string, except?: Id): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Skin name cannot be empty.');
  if (doc.skins.some(skin => skin.id !== except && skin.name === trimmed))
    throw new Error(`A skin named "${trimmed}" already exists.`);
  return trimmed;
}

function checkTimelineDestination(doc: SkeletonDoc, name: string): void {
  for (const anim of doc.animations) for (const channel of ['deform', 'ffd']) {
    const root = anim.preserved[channel];
    if (record(root) && Object.hasOwn(root, name))
      throw new Error(`Animation "${anim.name}" already contains ${channel} data for "${name}". Choose another skin name.`);
  }
}

function mapSkinTimelines(doc: SkeletonDoc, source: string, destination: string | null, keepSource: boolean) {
  return doc.animations.map(anim => {
    let preserved = anim.preserved;
    for (const channel of ['deform', 'ffd']) {
      const root = preserved[channel];
      if (!record(root) || !Object.hasOwn(root, source)) continue;
      const entries = Object.entries(root).filter(([key]) => keepSource || key !== source);
      if (destination !== null) entries.push([destination, copyData(root[source])]);
      const next = Object.fromEntries(entries);
      preserved = { ...preserved };
      if (Object.keys(next).length) preserved[channel] = next;
      else delete preserved[channel];
    }
    return preserved === anim.preserved ? anim : { ...anim, preserved };
  });
}

export function suggestSkinCopyName(skins: readonly Skin[], source: string): string {
  const names = new Set(skins.map(skin => skin.name));
  const base = `${source.trim() || 'skin'} copy`;
  let name = base, suffix = 2;
  while (names.has(name)) name = `${base} ${suffix++}`;
  return name;
}

/** Rename both schema-level references: linked-mesh parents and deform/legacy FFD skin maps. */
export function renameSkin(doc: SkeletonDoc, id: Id, name: string): SkeletonDoc {
  const source = skinOf(doc, id), nextName = checkedName(doc, name, id);
  if (source.name === nextName) return doc;
  if (isDefaultSkin(doc, source)) throw new Error('The default skin holds shared attachments and cannot be renamed.');
  checkTimelineDestination(doc, nextName);
  const skins = doc.skins.map(skin => {
    const entries = skin.entries.map(entry => {
      const att = entry.attachment;
      return att.type === 'preserved' && att.spineType === 'linkedmesh' && att.raw.skin === source.name
        ? { ...entry, attachment: { ...att, raw: { ...att.raw, skin: nextName } } } : entry;
    });
    return skin.id === id || entries.some((e, i) => e !== skin.entries[i])
      ? { ...skin, name: skin.id === id ? nextName : skin.name, entries } : skin;
  });
  return { ...doc, skins, animations: mapSkinTimelines(doc, source.name, nextName, false) };
}

/** Clone stored geometry/membership. Internal links follow the copy; external links keep their source. */
export function duplicateSkin(doc: SkeletonDoc, id: Id, name?: string, copyKeys = true): { doc: SkeletonDoc; skin: Skin } {
  const source = skinOf(doc, id);
  const nextName = checkedName(doc, name ?? suggestSkinCopyName(doc.skins, source.name));
  checkTimelineDestination(doc, nextName);
  let nextId = newId('k');
  while (doc.skins.some(skin => skin.id === nextId)) nextId = newId('k');
  const skin = { ...copyData(source), id: nextId, name: nextName };
  for (const entry of skin.entries) {
    const att = entry.attachment;
    if (att.type !== 'preserved' || att.spineType !== 'linkedmesh') continue;
    const parentSkin = typeof att.raw.skin === 'string' ? att.raw.skin : doc.skins[0]?.name;
    if (parentSkin === source.name) att.raw.skin = nextName;
  }
  return { doc: { ...doc, skins: [...doc.skins, skin],
    animations: copyKeys ? mapSkinTimelines(doc, source.name, nextName, true) : doc.animations }, skin };
}

export interface SkinDependency { skinName: string; slotName: string; key: string }
export function skinDeletionDependencies(doc: SkeletonDoc, id: Id): SkinDependency[] {
  const source = skinOf(doc, id), slots = new Map(doc.slots.map(slot => [slot.id, slot.name]));
  return doc.skins.filter(skin => skin.id !== id).flatMap(skin => skin.entries.flatMap(entry => {
    const att = entry.attachment;
    if (att.type !== 'preserved' || att.spineType !== 'linkedmesh') return [];
    const parentSkin = typeof att.raw.skin === 'string' ? att.raw.skin : doc.skins[0]?.name;
    return parentSkin === source.name ? [{ skinName: skin.name, slotName: slots.get(entry.slotId) ?? '?', key: entry.key }] : [];
  }));
}

/** Remove only the skin and its own deformation timelines. Shared bones, slots and images remain. */
export function removeSkin(doc: SkeletonDoc, id: Id): SkeletonDoc {
  const source = skinOf(doc, id);
  if (isDefaultSkin(doc, source)) throw new Error('The default skin holds shared attachments and cannot be deleted.');
  const dependencies = skinDeletionDependencies(doc, id);
  if (dependencies.length) {
    const first = dependencies[0];
    throw new Error(`Skin "${first.skinName}" uses this skin through linked mesh "${first.slotName} / ${first.key}". Change that link before deleting.`);
  }
  return { ...doc, skins: doc.skins.filter(skin => skin.id !== id), animations: mapSkinTimelines(doc, source.name, null, false) };
}
