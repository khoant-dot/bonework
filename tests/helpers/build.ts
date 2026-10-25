import type { Id } from '../../src/core/ids';
import {
  createBone, createDoc, createRegion, createSlot,
  type Bone, type RegionAttachment, type SkeletonDoc, type Slot,
} from '../../src/core/model';

export interface BuildDef {
  bones: Array<[string, string | null, Partial<Bone>?]>;
  slots?: Array<[string, string, Partial<Slot>?]>;
  regions?: Array<[slot: string, key: string, Partial<RegionAttachment>?]>;   // go into the default skin
}

function need(ids: Map<string, Id>, name: string, what: string, forName: string): Id {
  const id = ids.get(name);
  if (id === undefined) throw new Error(`buildDoc: unknown ${what} '${name}' for '${forName}'`);
  return id;
}

/**
 * Builds a doc from names. The doc's bones are replaced by `def.bones` (a parent must be listed before its
 * children); the default skin of createDoc() is kept and receives the regions.
 */
export function buildDoc(def: BuildDef): SkeletonDoc {
  const doc = createDoc();
  const boneIds = new Map<string, Id>();
  doc.bones = def.bones.map(([name, parent, props]) => {
    const bone = createBone(name, parent === null ? null : need(boneIds, parent, 'parent bone', name), props);
    boneIds.set(name, bone.id);
    return bone;
  });
  const slotIds = new Map<string, Id>();
  for (const [name, boneName, props] of def.slots ?? []) {
    const slot = createSlot(name, need(boneIds, boneName, 'bone', name), props);
    doc.slots.push(slot);
    slotIds.set(name, slot.id);
  }
  for (const [slotName, key, props] of def.regions ?? []) {
    doc.skins[0].entries.push({ slotId: need(slotIds, slotName, 'slot', key), key, attachment: createRegion(key, props) });
  }
  return doc;
}
