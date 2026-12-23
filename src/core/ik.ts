import { curvePercent } from './curve';
import { wrapOnce, type ConstraintPass } from './constraint-pass';
import type { Id } from './ids';
import type { Animation, Bone, SkeletonDoc } from './model';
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
/** A bone of a two-bone IK that does not inherit everything. Spine cannot solve such a chain, and sets the bone back to normal. */
export function twoBoneIkMisfit(doc: SkeletonDoc, boneIds: readonly Id[]): Bone | undefined {
  return boneIds.length < 2 ? undefined : doc.bones.find(bone => boneIds.includes(bone.id) && bone.transformMode !== 'normal');
}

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

/** Turn one bone at the target, and when asked to scale it to reach the target. */
function aimBone(pass: ConstraintPass, index: number, targetX: number, targetY: number,
  { mix, compress, stretch }: Pick<IkPoseValues, 'mix' | 'compress' | 'stretch'>, uniform: boolean): void {
  const bone = pass.doc.bones[index], local = pass.local(index), world = pass.pose.world[index], parent = pass.parentWorld(index);
  let turn = -local.shearX - local.rotation, dx = targetX - world.worldX, dy = targetY - world.worldY;
  if (bone.transformMode !== 'onlyTranslation') {
    const { a, c } = parent;
    let { b, d } = parent;
    if (bone.transformMode === 'noRotationOrReflection') {
      // Such a bone has its own directions: aim in the parent's frame without its rotation and reflection.
      const ratio = Math.abs(a * d - b * c) / (a * a + c * c);
      b = -c * ratio; d = a * ratio;
      turn += Math.atan2(c, a) * DEG;
    }
    const det = a * d - b * c, x = targetX - parent.worldX, y = targetY - parent.worldY;
    if (!(Math.abs(det) > 1e-12)) return;
    dx = (x * d - y * b) / det - local.x;
    dy = (y * a - x * c) / det - local.y;
  }
  turn = wrapOnce(turn + Math.atan2(dy, dx) * DEG + (local.scaleX < 0 ? 180 : 0));
  let { scaleX, scaleY } = local;
  if (compress || stretch) {
    if (bone.transformMode === 'noScale' || bone.transformMode === 'noScaleOrReflection') { dx = targetX - world.worldX; dy = targetY - world.worldY; }
    const reach = bone.length * scaleX, distance = Math.hypot(dx, dy);
    if ((compress && distance < reach) || (stretch && distance > reach && reach > 1e-4)) {
      const factor = (distance / reach - 1) * mix + 1;
      scaleX *= factor;
      if (uniform) scaleY *= factor;
    }
  }
  pass.place(index, { ...local, rotation: local.rotation + turn * mix, scaleX, scaleY });
}

/**
 * Closed-form Spine 3.8 two-bone IK solver supporting uniform/nonuniform scales, reflected axes,
 * child Y offsets, stretch, softness, and sheared parent/child transforms.
 */
function aimChain(pass: ConstraintPass, first: number, second: number, targetX: number, targetY: number, state: IkPoseValues): void {
  const { mix } = state;
  if (mix === 0) { pass.reset(second); return; }
  const pLocal = { ...pass.local(first) }, cLocal = { ...pass.local(second) };
  const pWorld = pass.pose.world[first];
  const bendDir = state.bendPositive ? 1 : -1;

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

  const pp = pass.parentWorld(first);
  const det = pp.a * pp.d - pp.b * pp.c;
  if (Math.abs(det) < 1e-10) return;
  const invDet = 1 / det;

  const rx = cwx - pp.worldX, ry = cwy - pp.worldY;
  const dx = (rx * pp.d - ry * pp.b) * invDet - px;
  const dy = (ry * pp.a - rx * pp.c) * invDet - py;
  const l1 = Math.hypot(dx, dy);
  let l2 = pass.doc.bones[second].length * csx;
  if (l1 < 1e-4) {
    aimBone(pass, first, targetX, targetY, { ...state, compress: false }, false);
    pass.place(second, { ...cLocal, y: cy, rotation: 0 });
    return;
  }

  const wx = targetX - pp.worldX, wy = targetY - pp.worldY;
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
    let cos = (dd - l1 * l1 - l2 * l2) / (2 * l1 * l2);   // ±Infinity for a second bone without length
    if (Number.isNaN(cos)) cos = 1;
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

  if (!Number.isFinite(a1) || !Number.isFinite(a2)) { a1 = Math.atan2(ty, tx); a2 = 0; }

  const os = Math.atan2(cy, cx) * s2;
  const turnFirst = wrapOnce((a1 - os) * DEG + os1 - pLocal.rotation);
  pass.place(first, { ...pLocal, rotation: pLocal.rotation + turnFirst * mix, scaleX: sx, shearX: 0, shearY: 0 });
  const turnSecond = wrapOnce(((a2 + os) * DEG - cLocal.shearX) * s2 + os2 - cLocal.rotation);
  pass.place(second, { ...cLocal, y: cy, rotation: cLocal.rotation + turnSecond * mix });
}

/** Apply one or two bone IK. The target bone has to exist. */
export function solveIk(pass: ConstraintPass, ik: IkInfo, state: IkPoseValues): void {
  const [first, second] = ik.boneIds.map(id => pass.indexOf(id)), target = pass.indexOf(ik.targetId);
  if (first < 0 || target < 0 || !Number.isFinite(state.mix)) return;
  pass.update(target);
  pass.update(first);
  const { worldX, worldY } = pass.pose.world[target];
  if (second === undefined) aimBone(pass, first, worldX, worldY, state, ik.uniform);
  else aimChain(pass, first, second, worldX, worldY, state);
  pass.release([first], [second ?? first]);
}
