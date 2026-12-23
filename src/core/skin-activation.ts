import { getIndex } from './lookup';
import type { SkeletonDoc, Skin } from './model';
import type { Pose } from './pose';

/** Bones that are on by themselves: those of every skin, and those a skin names, together with their ancestors. */
function ownBoneFlags(doc: SkeletonDoc, skin: Skin | null): boolean[] {
  const active = doc.bones.map(bone => !bone.skinRequired);
  const names = skin?.preserved.bones;
  if (!Array.isArray(names)) return active;
  const ix = getIndex(doc);
  for (const name of names) {
    let index = typeof name === 'string' ? ix.boneByName.get(name) : undefined;
    // Imported project data may contain an invalid hierarchy. Never loop indefinitely.
    const visited = new Set<number>();
    while (index !== undefined && index >= 0 && !visited.has(index)) {
      visited.add(index); active[index] = true;
      index = ix.parentIndex[index];
    }
  }
  return active;
}

/**
 * The bones that a skin shows. Skin membership uses exported bone names. The bones below an inactive bone are inactive
 * too: they have no place in the runtimes, and Spine does not show them.
 */
export function activeBoneFlags(doc: SkeletonDoc, skin: Skin | null): boolean[] {
  const active = ownBoneFlags(doc, skin), parents = getIndex(doc).parentIndex;
  // Parents come before their children.
  parents.forEach((parent, i) => { if (parent >= 0 && !active[parent]) active[i] = false; });
  return active;
}

/** Bones that some skin turns on without their parent, which hides them there. */
export function bonesWithoutParent(doc: SkeletonDoc): { bone: string; parent: string }[] {
  const parents = getIndex(doc).parentIndex, alone = new Set<number>();
  for (const skin of doc.skins) ownBoneFlags(doc, skin).forEach((on, i, all) => { if (on && parents[i] >= 0 && !all[parents[i]]) alone.add(i); });
  return [...alone].sort((a, b) => a - b).map(i => ({ bone: doc.bones[i].name, parent: doc.bones[parents[i]].name }));
}

export function isSlotActive(doc: SkeletonDoc, pose: Pose, slotIndex: number): boolean {
  const slot = doc.slots[slotIndex];
  const boneIndex = slot && getIndex(doc).boneIndex.get(slot.boneId);
  return boneIndex !== undefined && pose.activeBones[boneIndex] === true;
}
