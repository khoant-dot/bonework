import { record } from './constraint-values';
import type { Id } from './ids';
import { resolveRenderableAttachment } from './linked-mesh';
import type { SkeletonDoc } from './model';
import { activeBoneFlags } from './skin-activation';
import { twoColorKeys } from './two-color';

const DEFORM_CHANNELS = ['deform', 'ffd'];
/** What a runtime can deform: everything that is made of vertices. */
const VERTEX_TYPES = ['linkedmesh', 'path', 'boundingbox', 'clipping'];

/** Linked meshes whose parent mesh is not in their slot, in the skin they name. A runtime cannot load such a skeleton. */
export function linkedMeshesWithoutParent(doc: SkeletonDoc): { skin: string; slot: string; key: string; parent: string }[] {
  const slotName = new Map(doc.slots.map(slot => [slot.id, slot.name]));
  const result: { skin: string; slot: string; key: string; parent: string }[] = [];
  for (const skin of doc.skins) for (const entry of skin.entries) {
    const att = entry.attachment;
    if (att.type !== 'preserved' || att.spineType !== 'linkedmesh') continue;
    const parentSkin = typeof att.raw.skin === 'string' ? doc.skins.find(item => item.name === att.raw.skin) : doc.skins[0];
    const parent = parentSkin?.entries.find(item => item.slotId === entry.slotId && item.key === att.raw.parent)?.attachment;
    const mesh = parent !== att && (parent?.type === 'mesh' || (parent?.type === 'preserved' && parent.spineType === 'linkedmesh'));
    if (!mesh) result.push({ skin: skin.name, slot: slotName.get(entry.slotId) ?? '', key: entry.key, parent: String(att.raw.parent) });
  }
  return result;
}

/** Deform keys for something that is not made of vertices in that skin. A runtime stops loading at them. */
export function deformKeysWithoutMesh(doc: SkeletonDoc): { animation: string; skin: string; slot: string; key: string }[] {
  const result: { animation: string; skin: string; slot: string; key: string }[] = [];
  for (const anim of doc.animations) for (const channel of DEFORM_CHANNELS) {
    const bySkin = anim.preserved[channel];
    if (!record(bySkin)) continue;
    for (const [skinName, bySlot] of Object.entries(bySkin)) {
      if (!record(bySlot)) continue;
      const skin = doc.skins.find(item => item.name === skinName);
      for (const [slotName, byKey] of Object.entries(bySlot)) {
        if (!record(byKey)) continue;
        const slot = doc.slots.find(item => item.name === slotName);
        if (!slot) continue;   // A slot that is gone is reported with the other names that lead nowhere.
        for (const [key, keys] of Object.entries(byKey)) {
          if (!Array.isArray(keys) || !keys.length) continue;
          const att = skin && slot ? skin.entries.find(entry => entry.slotId === slot.id && entry.key === key)?.attachment : undefined;
          const fits = att?.type === 'mesh' || (att?.type === 'preserved' && VERTEX_TYPES.includes(att.spineType));
          if (!fits) result.push({ animation: anim.name, skin: skinName, slot: slotName, key });
        }
      }
    }
  }
  return result;
}

/** Slots with two-color keys and no dark color: the Java and JavaScript runtimes stop at such a key. */
export function twoColorKeysWithoutDark(doc: SkeletonDoc): { animation: string; slot: string }[] {
  return doc.animations.flatMap(anim => doc.slots.filter(slot => slot.darkColor === null && twoColorKeys(anim, slot.id).length > 0)
    .map(slot => ({ animation: anim.name, slot: slot.name })));
}

/** Slots with color keys and two-color keys in one animation. A runtime applies the two-color keys last, so they alone show. */
export function colorKeysUnderTwoColor(doc: SkeletonDoc): { animation: string; slot: string }[] {
  return doc.animations.flatMap(anim => doc.slots.filter(slot => (anim.slots[slot.id]?.color?.length ?? 0) > 0 && twoColorKeys(anim, slot.id).length > 0)
    .map(slot => ({ animation: anim.name, slot: slot.name })));
}

/** Weighted meshes that a skin draws while one of their bones is off in it. A runtime never moves such a bone. */
export function meshesMissingBones(doc: SkeletonDoc): { skin: string; slot: string; key: string; bone: string }[] {
  const index = new Map(doc.bones.map((bone, i) => [bone.id, i]));
  const found = new Map<string, { skin: string; slot: string; key: string; bone: string }>();
  for (const skin of doc.skins) {
    const active = activeBoneFlags(doc, skin), on = (id: Id) => active[index.get(id) ?? -1] === true;
    const seen = new Set<string>();
    for (const source of skin === doc.skins[0] ? [skin] : [skin, doc.skins[0]]) for (const entry of source.entries) {
      const id = `${entry.slotId}\0${entry.key}`;
      if (seen.has(id)) continue;   // The attachment of the skin itself hides the one of the default skin.
      seen.add(id);
      const slot = doc.slots.find(item => item.id === entry.slotId);
      if (!slot || !on(slot.boneId)) continue;
      const mesh = resolveRenderableAttachment(doc, skin, slot.id, entry.key)?.attachment;
      if (mesh?.type !== 'mesh' || !mesh.vertices.weighted) continue;
      const missing = mesh.vertices.influences.flatMap(vertex => vertex.boneIds).find(boneId => !on(boneId));
      if (missing && !found.has(`${id}\0${missing}`))
        found.set(`${id}\0${missing}`, { skin: skin.name, slot: slot.name, key: entry.key, bone: doc.bones[index.get(missing)!]?.name ?? '' });
    }
  }
  return [...found.values()];
}
