import { getIndex } from './lookup';
import type { SkeletonDoc, Skin } from './model';
import type { Pose } from './pose';

/** Skin membership uses exported bone names; ancestors of a listed bone are active too. */
export function activeBoneFlags(doc: SkeletonDoc, skin: Skin | null): boolean[] {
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

export function isSlotActive(doc: SkeletonDoc, pose: Pose, slotIndex: number): boolean {
  const slot = doc.slots[slotIndex];
  const boneIndex = slot && getIndex(doc).boneIndex.get(slot.boneId);
  return boneIndex !== undefined && pose.activeBones[boneIndex] === true;
}
