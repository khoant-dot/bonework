import { curvePercent } from './curve';
import { wrapDeg } from './math';
import type { Animation, SkeletonDoc, Skin } from './model';
import { skinAllowsConstraint } from './constraint-values';
import { inverseTransformPoint, transformPoint, updateWorldBranch, type BoneWorld, type Pose } from './pose';
import { parseCurveJson } from '../io/spine-json/curves';

const DEG = 180 / Math.PI;
const EPS = 1e-7;
type Raw = Record<string, unknown>;

export interface IkInfo {
  name: string;
  order: number;
  boneIds: string[];
  targetId: string;
  mix: number;
  bendPositive: boolean;
  compress: boolean;
  stretch: boolean;
  uniform: boolean;
  softness: number;
  skinRequired: boolean;
  supported: boolean;
}

const object = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown, fallback: number): number => typeof value === 'number' && Number.isFinite(value) ? value : fallback;

function descendant(doc: SkeletonDoc, candidate: string, ancestor: string): boolean {
  let current = doc.bones.find(b => b.id === candidate);
  while (current) {
    if (current.id === ancestor) return true;
    current = doc.bones.find(b => b.id === current!.parentId);
  }
  return false;
}

/** Constraints with unsupported advanced settings remain in the file but are not guessed at during preview. */
export function ikConstraints(doc: SkeletonDoc): IkInfo[] {
  const byName = new Map(doc.bones.map(b => [b.name, b]));
  return (doc.extras.ik ?? []).flatMap(raw => {
    if (!object(raw) || typeof raw.name !== 'string' || !Array.isArray(raw.bones) || typeof raw.target !== 'string') return [];
    const bones = raw.bones.map(name => typeof name === 'string' ? byName.get(name) : undefined);
    const target = byName.get(raw.target);
    if (!target || bones.some(b => !b) || bones.length < 1 || bones.length > 2) return [];
    const boneIds = bones.map(b => b!.id);
    const validChain = bones.length === 1 || bones[1]!.parentId === bones[0]!.id;
    const noCycle = !boneIds.some(id => descendant(doc, target.id, id));
    return [{ name: raw.name, order: finite(raw.order, 0), boneIds, targetId: target.id, mix: finite(raw.mix, 1),
      bendPositive: raw.bendPositive !== false, compress: raw.compress === true, stretch: raw.stretch === true,
      uniform: raw.uniform === true, softness: Math.max(0, finite(raw.softness, 0)), skinRequired: raw.skin === true,
      supported: validChain && noCycle }];
  }).sort((a, b) => {
    const rawA = (doc.extras.ik ?? []).find(x => object(x) && x.name === a.name);
    const rawB = (doc.extras.ik ?? []).find(x => object(x) && x.name === b.name);
    return finite(object(rawA) ? rawA.order : undefined, 0) - finite(object(rawB) ? rawB.order : undefined, 0);
  });
}

export interface IkPoseValues { mix: number; bendPositive: boolean; softness: number; compress: boolean; stretch: boolean }

export function ikStateAt(ik: IkInfo, anim: Animation | null, time: number): IkPoseValues {
  const raw = object(anim?.preserved.ik) ? anim!.preserved.ik[ik.name] : undefined;
  const keys = Array.isArray(raw) ? raw.filter(object).sort((a, b) => finite(a.time, 0) - finite(b.time, 0)) : [];
  let left = -1;
  for (let i = 0; i < keys.length; i++) if (finite(keys[i].time, 0) <= time) left = i;
  if (left < 0) return { mix: ik.mix, bendPositive: ik.bendPositive, softness: ik.softness,
    compress: ik.compress, stretch: ik.stretch };
  const key = keys[left];
  let mix = finite(key.mix, 1);
  let softness = Math.max(0, finite(key.softness, 0));
  if (left + 1 < keys.length) {
    const t0 = finite(key.time, 0), t1 = finite(keys[left + 1].time, t0);
    if (t1 > t0) {
      let percent = (time - t0) / (t1 - t0);
      try { percent = curvePercent(parseCurveJson(key, `ik.${ik.name}`), percent); } catch { /* Keep a readable linear preview. */ }
      mix += (finite(keys[left + 1].mix, 1) - mix) * percent;
      softness += (Math.max(0, finite(keys[left + 1].softness, 0)) - softness) * percent;
    }
  }
  return { mix, bendPositive: key.bendPositive !== false, softness,
    compress: key.compress === true, stretch: key.stretch === true };
}

export function ikMixAt(doc: SkeletonDoc, anim: Animation | null, time: number, name: string): number | null {
  const ik = ikConstraints(doc).find(c => c.name === name);
  return ik ? ikStateAt(ik, anim, time).mix : null;
}

export function ikBendAt(doc: SkeletonDoc, anim: Animation | null, time: number, name: string): boolean | null {
  const ik = ikConstraints(doc).find(c => c.name === name);
  return ik ? ikStateAt(ik, anim, time).bendPositive : null;
}

function angle(w: BoneWorld): number { return Math.atan2(w.c, w.a) * DEG; }
function uniform(w: BoneWorld): boolean {
  const sx = Math.hypot(w.a, w.c), sy = Math.hypot(w.b, w.d);
  return sx > EPS && sy > EPS && Math.abs(sx - sy) < 1e-5 * Math.max(sx, sy)
    && Math.abs(w.a * w.b + w.c * w.d) < 1e-5 * sx * sy && w.a * w.d - w.b * w.c > 0;
}

function softenedDistance(distance: number, reach: number, softness: number): number {
  if (softness <= 0 || distance <= reach - softness) return distance;
  const excess = distance - reach + softness;
  const u = Math.max(0, Math.min(1, excess / (2 * softness)));
  return distance - excess + softness * (2 * u - u * u);
}

function applyOne(doc: SkeletonDoc, pose: Pose, boneIndex: number, targetIndex: number, mix: number,
  ik: IkInfo, state: IkPoseValues): void {
  const bone = doc.bones[boneIndex], local = pose.locals[boneIndex], target = pose.world[targetIndex];
  const parentIndex = bone.parentId ? doc.bones.findIndex(b => b.id === bone.parentId) : -1;
  let tx = target.worldX, ty = target.worldY;
  if (parentIndex >= 0) {
    try { [tx, ty] = inverseTransformPoint(pose.world[parentIndex], tx, ty); } catch { return; }
  }
  if (Math.hypot(tx - local.x, ty - local.y) < EPS || Math.abs(local.scaleX) < EPS) return;
  const desired = Math.atan2(ty - local.y, tx - local.x) * DEG - local.shearX - (local.scaleX < 0 ? 180 : 0);
  local.rotation += wrapDeg(desired - local.rotation) * mix;
  const distance = Math.hypot(tx - local.x, ty - local.y);
  const reach = Math.abs(bone.length * local.scaleX);
  if (reach > EPS && ((state.compress && distance < reach) || (state.stretch && distance > reach))) {
    const factor = 1 + (distance / reach - 1) * mix;
    local.scaleX *= factor;
    if (ik.uniform) local.scaleY *= factor;
  }
  updateWorldBranch(doc, pose, boneIndex, true);
}

/** Solve the endpoint directly when signed/nonuniform scales or a child Y offset prevent the simple triangle solution. */
function applyTwoGeneral(doc: SkeletonDoc, pose: Pose, first: number, second: number, targetIndex: number,
  mix: number, positive: boolean, state: IkPoseValues): void {
  const a = pose.locals[first], b = pose.locals[second];
  const originalA = a.rotation, originalB = b.rotation;
  if (Math.abs(Math.abs(a.scaleX) - Math.abs(a.scaleY)) > 1e-5 || state.stretch) b.y = 0;
  updateWorldBranch(doc, pose, first, true);
  const target = pose.world[targetIndex], origin = pose.world[first];
  let tx = target.worldX, ty = target.worldY;
  const child = pose.world[second];
  const [endX, endY] = transformPoint(child, doc.bones[second].length, 0);
  const reach = Math.hypot(child.worldX - origin.worldX, child.worldY - origin.worldY)
    + Math.hypot(endX - child.worldX, endY - child.worldY);
  const distance = Math.hypot(tx - origin.worldX, ty - origin.worldY);
  const scaledSoftness = state.softness * Math.abs(a.scaleX) * (Math.abs(b.scaleX) + 1) / 2;
  if (scaledSoftness > 0 && distance > reach - scaledSoftness && distance > EPS) {
    const softened = softenedDistance(distance, reach, scaledSoftness);
    tx = origin.worldX + (tx - origin.worldX) * softened / distance;
    ty = origin.worldY + (ty - origin.worldY) * softened / distance;
  } else if (state.stretch && state.softness === 0 && reach > EPS && distance > reach
    && Math.abs(Math.abs(a.scaleX) - Math.abs(a.scaleY)) < 1e-5) {
    a.scaleX *= 1 + (distance / reach - 1) * mix;
    updateWorldBranch(doc, pose, first, true);
    const [exactX, exactY] = transformPoint(pose.world[second], doc.bones[second].length, 0);
    if (Math.hypot(tx - exactX, ty - exactY) < 1e-4) return;
  }
  // A slight bend keeps the straight-chain Jacobian from losing its second degree of freedom.
  const parentWorld = pose.world[first];
  const reflected = parentWorld.a * parentWorld.d - parentWorld.b * parentWorld.c < 0;
  b.rotation = originalB + (positive ? 25 : -25) * (reflected ? -1 : 1);
  updateWorldBranch(doc, pose, first, true);
  const tip = (): [number, number] => transformPoint(pose.world[second], doc.bones[second].length, 0);
  for (let iteration = 0; iteration < 50; iteration++) {
    const [x, y] = tip(), ex = tx - x, ey = ty - y;
    if (Math.hypot(ex, ey) < 1e-4) break;
    const step = 0.05;
    a.rotation += step; updateWorldBranch(doc, pose, first, true);
    const [ax, ay] = tip(); a.rotation -= step;
    b.rotation += step; updateWorldBranch(doc, pose, first, true);
    const [bx, by] = tip(); b.rotation -= step; updateWorldBranch(doc, pose, first, true);
    const jax = (ax - x) / step, jay = (ay - y) / step;
    const jbx = (bx - x) / step, jby = (by - y) / step;
    const aa = jax * jax + jay * jay + 1e-4, bb = jbx * jbx + jby * jby + 1e-4;
    const ab = jax * jbx + jay * jby, det = aa * bb - ab * ab;
    if (det < 1e-12) break;
    const ea = jax * ex + jay * ey, eb = jbx * ex + jby * ey;
    const da = Math.max(-25, Math.min(25, (bb * ea - ab * eb) / det));
    const db = Math.max(-25, Math.min(25, (aa * eb - ab * ea) / det));
    const beforeA = a.rotation, beforeB = b.rotation;
    let accepted = false;
    const gradientLength = Math.hypot(ea, eb);
    const directions: [number, number][] = [[da, db],
      gradientLength > EPS ? [ea / gradientLength * 15, eb / gradientLength * 15] : [0, 0],
      [15, 0], [-15, 0], [0, 15], [0, -15]];
    for (const [stepA, stepB] of directions) {
      for (let fraction = 1; fraction >= 1 / 64; fraction /= 2) {
        a.rotation = beforeA + stepA * fraction; b.rotation = beforeB + stepB * fraction;
        updateWorldBranch(doc, pose, first, true);
        const [nx, ny] = tip();
        if (Math.hypot(tx - nx, ty - ny) < Math.hypot(ex, ey) - 1e-8) { accepted = true; break; }
      }
      if (accepted) break;
    }
    if (!accepted) { a.rotation = beforeA; b.rotation = beforeB; break; }
  }
  const solvedA = a.rotation, solvedB = b.rotation;
  a.rotation = originalA + wrapDeg(solvedA - originalA) * mix;
  b.rotation = originalB + wrapDeg(solvedB - originalB) * mix;
  updateWorldBranch(doc, pose, first, true);
}

function applyTwo(doc: SkeletonDoc, pose: Pose, first: number, second: number, targetIndex: number,
  mix: number, positive: boolean, state: IkPoseValues): void {
  const parent = pose.world[first], child = pose.world[second], target = pose.world[targetIndex];
  const childLocal = pose.locals[second];
  if (!uniform(parent) || !uniform(child) || Math.abs(childLocal.y) > EPS || childLocal.x <= EPS
    || doc.bones[second].length <= EPS || state.stretch) {
    applyTwoGeneral(doc, pose, first, second, targetIndex, mix, positive, state);
    return;
  }
  const px = parent.worldX, py = parent.worldY;
  const l1 = Math.hypot(child.worldX - px, child.worldY - py);
  const [tipX, tipY] = transformPoint(child, doc.bones[second].length, 0);
  const l2 = Math.hypot(tipX - child.worldX, tipY - child.worldY);
  let dx = target.worldX - px, dy = target.worldY - py;
  let d = Math.hypot(dx, dy);
  if (l1 < EPS || l2 < EPS || d < EPS) return;
  const maxReach = l1 + l2;
  const scaledSoftness = state.softness * Math.abs(pose.locals[first].scaleX)
    * (Math.abs(pose.locals[second].scaleX) + 1) / 2;
  if (scaledSoftness > 0 && d > maxReach - scaledSoftness) {
    const eased = softenedDistance(d, maxReach, scaledSoftness);
    dx *= eased / d; dy *= eased / d; d = eased;
  }
  const reach = Math.min(l1 + l2, Math.max(Math.abs(l1 - l2), d));
  const shoulder = Math.acos(Math.max(-1, Math.min(1, (reach * reach + l1 * l1 - l2 * l2) / (2 * reach * l1))));
  const elbow = Math.acos(Math.max(-1, Math.min(1, (reach * reach - l1 * l1 - l2 * l2) / (2 * l1 * l2))));
  const sign = positive ? 1 : -1;
  const desiredParent = Math.atan2(dy, dx) * DEG - sign * shoulder * DEG;
  const parentDelta = wrapDeg(desiredParent - angle(parent));
  const original = pose.locals[first].rotation;
  pose.locals[first].rotation += parentDelta;
  updateWorldBranch(doc, pose, first, true);
  const desiredChild = desiredParent + sign * elbow * DEG;
  const childDelta = wrapDeg(desiredChild - angle(pose.world[second]));
  pose.locals[first].rotation = original + parentDelta * mix;
  pose.locals[second].rotation += childDelta * mix;
  updateWorldBranch(doc, pose, first, true);
}

/** Apply supported one/two bone IK after FK, in exported constraint order. */
export function applyIkConstraint(doc: SkeletonDoc, pose: Pose, anim: Animation | null, time: number,
  ik: IkInfo, skin: Skin | null = null): void {
    if (!ik.supported) return;
    if (!skinAllowsConstraint(skin, 'ik', ik.name, ik.skinRequired)) return;
    const state = ikStateAt(ik, anim, time);
    const { mix, bendPositive } = state;
    if (!Number.isFinite(mix) || mix === 0) return;
    const [a, b] = ik.boneIds.map(id => doc.bones.findIndex(bone => bone.id === id));
    const target = doc.bones.findIndex(bone => bone.id === ik.targetId);
    if (a < 0 || target < 0 || !pose.activeBones[target]) return;
    if (b === undefined) applyOne(doc, pose, a, target, mix, ik, state);
    else applyTwo(doc, pose, a, b, target, mix, bendPositive, state);
}

export function applyIk(doc: SkeletonDoc, pose: Pose, anim: Animation | null, time: number): void {
  ikConstraints(doc).forEach(ik => applyIkConstraint(doc, pose, anim, time, ik, doc.skins[0] ?? null));
}
