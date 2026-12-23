import { skinAllowsConstraint } from './constraint-values';
import type { Id } from './ids';
import { ikConstraints } from './ik';
import type { SkeletonDoc } from './model';
import { pathConstraints, pathHolders } from './path-constraint';
import { activeBoneFlags } from './skin-activation';

export interface ConstraintLoop { kind: 'ik' | 'path'; name: string }

/**
 * IK and path constraints that run in some skin while a bone that they need is off: a bone of an IK chain, one that comes
 * before others on a path, or one that holds points of the path. The runtimes then read an old place of that bone, so a
 * game may show anything.
 */
export function constraintsMissingBones(doc: SkeletonDoc): { kind: 'ik' | 'path'; name: string; bone: string }[] {
  const index = new Map(doc.bones.map((bone, i) => [bone.id, i]));
  const found = new Map<string, { kind: 'ik' | 'path'; name: string; bone: string }>();
  for (const skin of doc.skins) {
    const active = activeBoneFlags(doc, skin), on = (id: Id) => active[index.get(id) ?? -1] === true;
    // Without its target, or with none of its bones, a constraint does nothing.
    const check = (kind: 'ik' | 'path', { name, skinRequired, boneIds }: { name: string; skinRequired: boolean; boneIds: Id[] }, [target, ...others]: Id[]) => {
      if (!skinAllowsConstraint(skin, kind, name, skinRequired) || !on(target) || !boneIds.some(on)) return;
      const missing = boneIds.find((id, i) => !on(id) && (kind === 'ik' || boneIds.slice(i + 1).some(on))) ?? others.find(id => !on(id));
      if (missing) found.set(`${kind} ${name}`, { kind, name, bone: doc.bones[index.get(missing)!].name });
    };
    for (const ik of ikConstraints(doc)) check('ik', ik, [ik.targetId]);
    for (const path of pathConstraints(doc)) check('path', path, pathHolders(doc, path.targetSlotId, [skin, doc.skins[0]]));
  }
  return [...found.values()];
}

/**
 * IK and path constraints whose target hangs on a bone that they move. Such a constraint depends on its own result, so a
 * game and this preview may show different things; Spine does not allow it. A transform constraint reads its target once,
 * before it moves anything, and is no loop.
 */
export function loopedConstraints(doc: SkeletonDoc): ConstraintLoop[] {
  const parents = new Map(doc.bones.map(bone => [bone.id, bone.parentId]));
  const hangsOn = (id: Id, bones: readonly Id[]) => {
    for (let at: Id | null = id; at; at = parents.get(at) ?? null) if (bones.includes(at)) return true;
    return false;
  };
  return [
    ...ikConstraints(doc).filter(ik => hangsOn(ik.targetId, ik.boneIds)).map(({ name }) => ({ kind: 'ik' as const, name })),
    ...pathConstraints(doc).filter(path => pathHolders(doc, path.targetSlotId).some(id => hangsOn(id, path.boneIds)))
      .map(({ name }) => ({ kind: 'path' as const, name })),
  ];
}

/** The edited document, unless the edit makes a constraint a loop. Loops that a file brought along do not stop other edits. */
export function withoutNewLoop(before: SkeletonDoc, after: SkeletonDoc): SkeletonDoc {
  const known = loopedConstraints(before);
  const made = loopedConstraints(after).find(({ kind, name }) => !known.some(loop => loop.kind === kind && loop.name === name));
  if (made) throw new Error(made.kind === 'ik' ? `This would put the target of the IK constraint "${made.name}" under a bone that it moves. Change the constraint first.`
    : `This would put the path of "${made.name}" under a bone that follows it. Change the constraint first.`);
  return after;
}
