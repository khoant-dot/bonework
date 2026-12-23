import { skinAllowsConstraint } from './constraint-values';
import { ConstraintPass } from './constraint-pass';
import { ikConstraints, solveIk, type IkInfo, type IkPoseValues } from './ik';
import type { SkeletonDoc, Skin } from './model';
import { pathConstraints, solvePath, type PathConstraintInfo, type PathPoseValues } from './path-constraint';
import type { Pose } from './pose';
import { isSlotActive } from './skin-activation';
import { solveTransform, transformConstraints, type TransformConstraintInfo, type TransformMix } from './transform-constraint';

/** The settings of each constraint at the moment that is posed. */
export interface ConstraintValues {
  ik(info: IkInfo): IkPoseValues;
  transform(info: TransformConstraintInfo): Record<TransformMix, number>;
  path(info: PathConstraintInfo): PathPoseValues;
}

/** Runs all active constraints in their order over a pose whose world transforms are up to date. */
export function applyConstraints(doc: SkeletonDoc, pose: Pose, skin: Skin | null, values: ConstraintValues): void {
  const boneActive = (id: string) => pose.activeBones[doc.bones.findIndex(bone => bone.id === id)] === true;
  const steps = [
    ...ikConstraints(doc).filter(info => info.supported && skinAllowsConstraint(skin, 'ik', info.name, info.skinRequired) && boneActive(info.targetId))
      .map(info => ({ order: info.order, run: (pass: ConstraintPass) => solveIk(pass, info, values.ik(info)) })),
    ...transformConstraints(doc).filter(info => skinAllowsConstraint(skin, 'transform', info.name, info.skinRequired) && boneActive(info.targetId))
      .map(info => ({ order: info.order, run: (pass: ConstraintPass) => solveTransform(pass, info, values.transform(info)) })),
    ...(skin ? pathConstraints(doc).filter(info => skinAllowsConstraint(skin, 'path', info.name, info.skinRequired)
      && isSlotActive(doc, pose, doc.slots.findIndex(slot => slot.id === info.targetSlotId)))
      .map(info => ({ order: info.order, run: (pass: ConstraintPass) => solvePath(pass, info, skin, values.path(info)) })) : []),
  ];
  if (!steps.length) return;
  const pass = new ConstraintPass(doc, pose);
  for (const step of steps.sort((a, b) => a.order - b.order)) step.run(pass);
  pass.finish();
}
