import { parseColor } from './color';
import type { Id } from './ids';
import { getIndex, ownSkinEntry } from './lookup';
import { skinAttachmentSource } from './skin-preview';
import { imageNameOf, type Attachment, type MeshAttachment, type SkeletonDoc, type Skin } from './model';

export interface RenderableAttachment {
  attachment: Exclude<Attachment, { type: 'preserved' }>;
  image: string;
  deformSkin: string;
  deformKey: string;
}

/** Resolve a linkedmesh through its parent without copying geometry into the project or export. */
export function resolveRenderableAttachment(doc: SkeletonDoc, skin: Skin, slotId: Id, key: string): RenderableAttachment | null {
  const index = getIndex(doc);
  if (!index.slotIndex.has(slotId)) return null;
  const ownSkin = skinAttachmentSource(doc, skin, slotId, key);
  if (!ownSkin) return null;
  const current = ownSkinEntry(ownSkin, slotId, key)!.attachment;
  if (current.type === 'region' || current.type === 'mesh') {
    return { attachment: current, image: imageNameOf(key, current) ?? key,
      deformSkin: ownSkin.name, deformKey: key };
  }
  if (current.spineType !== 'linkedmesh') return null;
  const raw = current.raw;
  const parentKey = typeof raw.parent === 'string' ? raw.parent : null;
  const parentSkin = doc.skins[typeof raw.skin === 'string' ? index.skinByName.get(raw.skin) ?? -1 : 0];
  if (!parentKey || !parentSkin) return null;
  const visited = new Set<string>();
  let sourceKey = parentKey, sourceSkin = parentSkin;
  let source: Attachment | null = null;
  while (true) {
    const marker = `${sourceSkin.id}\0${slotId}\0${sourceKey}`;
    if (visited.has(marker)) return null;
    visited.add(marker);
    source = ownSkinEntry(sourceSkin, slotId, sourceKey)?.attachment ?? null;
    if (!source) return null;
    if (source.type === 'mesh') break;
    if (source.type !== 'preserved' || source.spineType !== 'linkedmesh') return null;
    const nextKey = source.raw.parent, nextSkin = source.raw.skin;
    if (typeof nextKey !== 'string') return null;
    sourceKey = nextKey;
    const nextSource = doc.skins[typeof nextSkin === 'string' ? index.skinByName.get(nextSkin) ?? -1 : 0];
    if (!nextSource) return null;
    sourceSkin = nextSource;
  }
  let color = source.color;
  if (typeof raw.color === 'string') {
    try { color = parseColor(raw.color); } catch { /* Keep malformed imported color on export; render with source tint. */ }
  }
  const mesh: MeshAttachment = { ...source, name: typeof raw.name === 'string' ? raw.name : key,
    path: typeof raw.path === 'string' ? raw.path : (typeof raw.name === 'string' ? raw.name : key), color,
    ...(typeof raw.width === 'number' ? { width: raw.width } : {}),
    ...(typeof raw.height === 'number' ? { height: raw.height } : {}) };
  return { attachment: mesh, image: imageNameOf(key, current) ?? key,
    // Spine 3.8 inherits the immediate parent's deform timeline, even for a chain of links.
    deformSkin: raw.deform === false ? ownSkin.name : parentSkin.name,
    deformKey: raw.deform === false ? key : parentKey };
}

export function addLinkedMesh(doc: SkeletonDoc, sourceSkinId: Id, targetSkinId: Id, slotId: Id,
  sourceKey: string, key: string, image: string, inheritDeform = true): SkeletonDoc {
  const sourceSkin = doc.skins.find(s => s.id === sourceSkinId);
  const targetIndex = doc.skins.findIndex(s => s.id === targetSkinId);
  if (!sourceSkin || targetIndex < 0 || !doc.slots.some(s => s.id === slotId)) throw new Error('Skin or slot no longer exists.');
  const source = sourceSkin.entries.find(e => e.slotId === slotId && e.key === sourceKey)?.attachment;
  if (source?.type !== 'mesh') throw new Error('Choose a source mesh in this slot.');
  if (!key.trim() || !image.trim() || doc.skins[targetIndex].entries.some(e => e.slotId === slotId && e.key === key)) {
    throw new Error('Choose a unique attachment key and image path.');
  }
  const raw: Record<string, unknown> = { type: 'linkedmesh', parent: sourceKey, path: image };
  if (sourceSkin.id !== doc.skins[0]?.id) raw.skin = sourceSkin.name;
  if (!inheritDeform) raw.deform = false;
  const skins = doc.skins.slice();
  skins[targetIndex] = { ...skins[targetIndex], entries: [...skins[targetIndex].entries,
    { slotId, key, attachment: { type: 'preserved', spineType: 'linkedmesh', raw } }] };
  return { ...doc, skins };
}
