import { curvePercent } from './curve';
import { wrapDeg } from './math';
import type { Animation, SkeletonDoc, Skin } from './model';
import { skinAllowsConstraint } from './constraint-values';
import { inverseTransformPoint, updateWorldBranch, type BoneWorld, type Pose } from './pose';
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

const IDENTITY_WORLD: BoneWorld = Object.freeze({ a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 });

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

/**
 * Closed-form Spine 3.8 two-bone IK solver supporting uniform/nonuniform scales, reflected axes,
 * child Y offsets, stretch, softness, and sheared parent/child transforms.
 */
function applyTwo(doc: SkeletonDoc, pose: Pose, first: number, second: number, targetIndex: number,
  mix: number, positive: boolean, ik: IkInfo, state: IkPoseValues): void {
  const pLocal = pose.locals[first], cLocal = pose.locals[second];
  const pWorld = pose.world[first], target = pose.world[targetIndex];
  const bendDir = positive ? 1 : -1;

  const px = pLocal.x, py = pLocal.y;
  let psx = pLocal.scaleX, sx = psx, psy = pLocal.scaleY, csx = cLocal.scaleX;
  let os1 = 0, os2 = 0, s2 = 1;
  if (psx < 0) { psx = -psx; os1 = 180; s2 = -1; }
  if (psy < 0) { psy = -psy; s2 = -s2; }
  if (csx < 0) { csx = -csx; os2 = 180; }

  const uniformScale = Math.abs(psx - psy) <= 1e-4;
  const cx = cLocal.x;
  const cy = uniformScale ? cLocal.y : 0;
  const cwx = pWorld.a * cx + pWorld.b * cy + pWorld.worldX;
  const cwy = pWorld.c * cx + pWorld.d * cy + pWorld.worldY;

  const grandIndex = doc.bones[first].parentId ? doc.bones.findIndex(b => b.id === doc.bones[first].parentId) : -1;
  const pp = grandIndex >= 0 ? pose.world[grandIndex] : IDENTITY_WORLD;
  const det = pp.a * pp.d - pp.b * pp.c;
  if (Math.abs(det) < 1e-10) return;
  const invDet = 1 / det;

  const rx = cwx - pp.worldX, ry = cwy - pp.worldY;
  const dx = (rx * pp.d - ry * pp.b) * invDet - px;
  const dy = (ry * pp.a - rx * pp.c) * invDet - py;
  const l1 = Math.hypot(dx, dy);
  let l2 = doc.bones[second].length * csx;
  if (l1 < 1e-4) {
    applyOne(doc, pose, first, targetIndex, mix, ik, { ...state, compress: false });
    cLocal.y = cy;
    cLocal.rotation = 0;
    updateWorldBranch(doc, pose, second, true);
    return;
  }

  const wx = target.worldX - pp.worldX, wy = target.worldY - pp.worldY;
  let tx = (wx * pp.d - wy * pp.b) * invDet - px;
  let ty = (wy * pp.a - wx * pp.c) * invDet - py;
  let dd = tx * tx + ty * ty;

  if (state.softness > 0) {
    const softness = state.softness * psx * (csx + 1) / 2;
    const td = Math.sqrt(dd);
    const sd = td - l1 - l2 * psx + softness;
    if (sd > 0 && td > EPS) {
      const u = Math.min(1, sd / (softness * 2)) - 1;
      const factor = (sd - softness * (1 - u * u)) / td;
      tx -= factor * tx;
      ty -= factor * ty;
      dd = tx * tx + ty * ty;
    }
  }

  let a1 = 0, a2 = 0;
  let solved = false;
  if (uniformScale) {
    l2 *= psx;
    let cos = l1 * l2 > EPS ? (dd - l1 * l1 - l2 * l2) / (2 * l1 * l2) : 1;
    if (cos < -1) cos = -1;
    else if (cos > 1) {
      cos = 1;
      if (state.stretch && l1 + l2 > EPS) sx *= (Math.sqrt(dd) / (l1 + l2) - 1) * mix + 1;
    }
    a2 = Math.acos(cos) * bendDir;
    const a = l1 + l2 * cos;
    const b = l2 * Math.sin(a2);
    a1 = Math.atan2(ty * a - tx * b, tx * a + ty * b);
    solved = true;
  } else {
    const a = psx * l2, b = psy * l2;
    const aa = a * a, bb = b * b, ta = Math.atan2(ty, tx);
    const c = bb * l1 * l1 + aa * dd - aa * bb;
    const c1 = -2 * bb * l1, c2 = bb - aa;
    const disc = c1 * c1 - 4 * c2 * c;
    if (disc >= 0) {
      let q = Math.sqrt(disc);
      if (c1 < 0) q = -q;
      q = -(c1 + q) / 2;
      const r0 = q / c2, r1 = c / q;
      const r = Math.abs(r0) < Math.abs(r1) ? r0 : r1;
      if (r * r <= dd) {
        const y = Math.sqrt(dd - r * r) * bendDir;
        a1 = ta - Math.atan2(y, r);
        a2 = Math.atan2(y / psy, (r - l1) / psx);
        solved = true;
      }
    }
    if (!solved) {
      let minAngle = Math.PI, minX = l1 - a, minDist = minX * minX, minY = 0;
      let maxAngle = 0, maxX = l1 + a, maxDist = maxX * maxX, maxY = 0;
      const crit = -a * l1 / (aa - bb);
      if (crit >= -1 && crit <= 1) {
        const angleCrit = Math.acos(crit);
        const ex = a * Math.cos(angleCrit) + l1;
        const ey = b * Math.sin(angleCrit);
        const dist = ex * ex + ey * ey;
        if (dist < minDist) { minAngle = angleCrit; minDist = dist; minX = ex; minY = ey; }
        if (dist > maxDist) { maxAngle = angleCrit; maxDist = dist; maxX = ex; maxY = ey; }
      }
      if (dd <= (minDist + maxDist) / 2) {
        a1 = ta - Math.atan2(minY * bendDir, minX);
        a2 = minAngle * bendDir;
      } else {
        a1 = ta - Math.atan2(maxY * bendDir, maxX);
        a2 = maxAngle * bendDir;
      }
    }
  }

  const os = Math.atan2(cy, cx) * s2;
  const a1Delta = wrapDeg((a1 - os) * DEG + os1 - pLocal.rotation);
  pLocal.rotation += a1Delta * mix;
  pLocal.scaleX = sx;
  pLocal.shearX = 0;
  pLocal.shearY = 0;

  const a2Delta = wrapDeg(((a2 + os) * DEG - cLocal.shearX) * s2 + os2 - cLocal.rotation);
  cLocal.y = cy;
  cLocal.rotation += a2Delta * mix;
  updateWorldBranch(doc, pose, first, true);
}

/** Apply supported one/two bone IK after FK, in exported constraint order. */
export function applyIkConstraint(doc: SkeletonDoc, pose: Pose, anim: Animation | null, time: number,
  ik: IkInfo, skin: Skin | null = null, stateOverride?: IkPoseValues): void {
    if (!ik.supported) return;
    if (!skinAllowsConstraint(skin, 'ik', ik.name, ik.skinRequired)) return;
    const state = stateOverride ?? ikStateAt(ik, anim, time);
    const { mix, bendPositive } = state;
    if (!Number.isFinite(mix) || mix === 0) return;
    const [a, b] = ik.boneIds.map(id => doc.bones.findIndex(bone => bone.id === id));
    const target = doc.bones.findIndex(bone => bone.id === ik.targetId);
    if (a < 0 || target < 0 || !pose.activeBones[target]) return;
    if (b === undefined) applyOne(doc, pose, a, target, mix, ik, state);
    else applyTwo(doc, pose, a, b, target, mix, bendPositive, ik, state);
}

export function applyIk(doc: SkeletonDoc, pose: Pose, anim: Animation | null, time: number): void {
  ikConstraints(doc).forEach(ik => applyIkConstraint(doc, pose, anim, time, ik, doc.skins[0] ?? null));
}
