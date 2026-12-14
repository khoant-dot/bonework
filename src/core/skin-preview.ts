import type { Id } from './ids';
import { ownSkinEntry } from './lookup';
import type { SkeletonDoc, Skin, SkinEntry } from './model';

// Preview entries are the real entries of their contributing skins. Keep their owners outside the
// document so the preview cannot introduce skin names or metadata into exports.
const previewOwners = new WeakMap<Skin, Map<SkinEntry, Skin>>();

/** Pins are ordered front to back. The default skin is always available as a fallback. */
export function normalizeSkinPins(doc: SkeletonDoc, value: unknown): Id[] {
  if (!Array.isArray(value) || value.length === 0) return [];
  const available = new Set(doc.skins.slice(1).map(skin => skin.id));
  const pins: Id[] = [];
  for (const id of value) {
    if (typeof id === 'string' && available.delete(id)) pins.push(id);
  }
  return pins;
}

/** Compose a rendering view while keeping the active skin as the document's editing target. */
export function composeSkinPreview(doc: SkeletonDoc, activeSkin: Skin, pinnedIds: readonly Id[]): Skin {
  const active = doc.skins.find(skin => skin.id === activeSkin.id) ?? activeSkin;
  const pins = normalizeSkinPins(doc, pinnedIds);
  if (pins.length === 0 || (pins.length === 1 && pins[0] === active.id)) return active;

  const byId = new Map(doc.skins.map(skin => [skin.id, skin]));
  const layers = pins.map(id => byId.get(id)!);
  const base = doc.skins[0];
  if (active !== base && !pins.includes(active.id)) layers.unshift(active);

  const preserved = { ...active.preserved };
  const members = active === base ? [...layers, base] : layers;
  for (const group of ['bones', 'ik', 'transform', 'path']) {
    const names = new Set<string>();
    for (const skin of members) {
      const listed = skin.preserved[group];
      if (Array.isArray(listed)) {
        for (const name of listed) if (typeof name === 'string') names.add(name);
      }
    }
    if (names.size > 0) preserved[group] = Array.from(names);
    else delete preserved[group];
  }

  const entries: SkinEntry[] = [];
  const owners = new Map<SkinEntry, Skin>();
  const used = new Map<Id, Set<string>>();
  if (base) layers.push(base);
  for (const skin of layers) {
    for (const entry of skin.entries) {
      let keys = used.get(entry.slotId);
      if (!keys) {
        keys = new Set();
        used.set(entry.slotId, keys);
      }
      if (keys.has(entry.key)) continue;
      keys.add(entry.key);
      entries.push(entry);
      owners.set(entry, skin);
    }
  }
  const preview = { ...active, entries, preserved };
  previewOwners.set(preview, owners);
  return preview;
}

/** Find the real skin owning an effective placeholder, including default fallback entries. */
export function skinAttachmentSource(doc: SkeletonDoc, skin: Skin, slotId: Id, key: string): Skin | undefined {
  const entry = ownSkinEntry(skin, slotId, key);
  if (entry) return previewOwners.get(skin)?.get(entry) ?? skin;
  const base = doc.skins[0];
  return base && base !== skin && ownSkinEntry(base, slotId, key) ? base : undefined;
}
