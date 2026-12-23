import { getIndex } from './lookup';
import type { SkeletonDoc } from './model';
import { computeWorld, localForWorld, type BoneWorld, type LocalTransform, type Pose } from './pose';

const DEG = 180 / Math.PI;
const IDENTITY: BoneWorld = Object.freeze({ a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 });

/**
 * Bring an angle that is at most one turn off back to -180…180, in the way (and as rarely) as the runtimes do. Their half
 * turn is a hair too large, so that a turn of exactly 180° keeps its direction instead of flipping with the rounding.
 */
export function wrapOnce(angle: number, half = 180): number {
  const limit = half * (1 + 1.5e-8);
  return angle > limit ? angle - 2 * half : angle < -limit ? angle + 2 * half : angle;
}

/**
 * One run of all constraints over a pose, by the update rules of the Spine 3.8 runtimes, so that the preview shows what
 * the game will show:
 * - A constraint moves its own bones only. Bones below them are computed again from their own values, which undoes an
 *   earlier constraint on such a bone.
 * - Bones of one constraint do not follow each other while it runs.
 * - After a constraint that writes world matrices the local values of a bone are unknown until something asks for them.
 */
export class ConstraintPass {
  private readonly parents: ArrayLike<number>;
  private readonly children: number[][];
  /** Each bone's values before any constraint. */
  private readonly own: readonly LocalTransform[];
  private readonly fresh: boolean[];
  private readonly known: boolean[];

  /** The world transforms of `pose` have to be up to date. */
  constructor(readonly doc: SkeletonDoc, readonly pose: Pose) {
    this.parents = getIndex(doc).parentIndex;
    this.children = doc.bones.map(() => []);
    doc.bones.forEach((_, i) => { if (this.parents[i] >= 0) this.children[this.parents[i]].push(i); });
    this.own = pose.locals.map(local => ({ ...local }));
    pose.ownLocals = this.own;
    this.fresh = doc.bones.map(() => true);
    this.known = doc.bones.map(() => true);
  }

  indexOf(boneId: string): number { return getIndex(this.doc).boneIndex.get(boneId) ?? -1; }

  parentWorld(i: number): BoneWorld { return this.parents[i] < 0 ? IDENTITY : this.pose.world[this.parents[i]]; }

  /** Compute the bone from its own values when a constraint above it has run since. */
  update(i: number): void {
    if (this.fresh[i]) return;
    this.updateParent(i);
    this.reset(i);
    this.fresh[i] = true;
  }

  updateParent(i: number): void { if (this.parents[i] >= 0) this.update(this.parents[i]); }

  /** Put the bone back to its own values, under its parent as it is now. */
  reset(i: number): void { this.place(i, this.own[i]); }

  place(i: number, local: LocalTransform): void {
    Object.assign(this.pose.locals[i], local);
    computeWorld(this.pose.locals[i], this.pose.world[i], this.parents[i] < 0 ? undefined : this.parentWorld(i), this.doc.bones[i].transformMode);
    this.known[i] = true;
  }

  /** The world matrix of the bone was changed directly. */
  moved(i: number): void { this.known[i] = false; }

  /**
   * The local values of the bone as the constraints left it. The runtimes read them back from the world matrix in this
   * way: X shear goes into the rotation, a reflection into Y scale, and the inherit mode is not looked at.
   */
  local(i: number): LocalTransform {
    const local = this.pose.locals[i];
    if (this.known[i]) return local;
    const w = this.pose.world[i], p = this.parentWorld(i), det = p.a * p.d - p.b * p.c;
    if (Math.abs(det) < 1e-12) return local;
    const dx = w.worldX - p.worldX, dy = w.worldY - p.worldY;
    const a = (p.d * w.a - p.b * w.c) / det, b = (p.d * w.b - p.b * w.d) / det;
    const c = (p.a * w.c - p.c * w.a) / det, d = (p.a * w.d - p.c * w.b) / det;
    const scaleX = Math.hypot(a, c), area = a * d - b * c, root = this.parents[i] < 0;
    local.x = (dx * p.d - dy * p.b) / det;
    local.y = (dy * p.a - dx * p.c) / det;
    local.shearX = 0;
    if (root || scaleX > 1e-4) {
      local.rotation = Math.atan2(c, a) * DEG;
      local.scaleX = scaleX;
      local.scaleY = root ? Math.hypot(b, d) : area / scaleX;
      local.shearY = Math.atan2(a * b + c * d, area) * DEG;
    } else {
      local.rotation = 90 - Math.atan2(d, b) * DEG;
      local.scaleX = 0;
      local.scaleY = Math.hypot(b, d);
      local.shearY = 0;
    }
    this.known[i] = true;
    return local;
  }

  /** The constraint on `bones` has run: everything below them is out of date, except the bones it has `placed` itself. */
  release(bones: readonly number[], placed: readonly number[] = bones): void {
    const stale = (i: number): void => { for (const child of this.children[i]) { if (this.fresh[child]) stale(child); this.fresh[child] = false; } };
    bones.forEach(stale);
    for (const i of placed) this.fresh[i] = true;
  }

  /** Bring every bone up to date and give those with a changed matrix local values that describe it. */
  finish(): void {
    for (let i = 0; i < this.fresh.length; i++) this.update(i);
    this.known.forEach((known, i) => {
      if (known) return;
      const root = this.parents[i] < 0;
      try {
        Object.assign(this.pose.locals[i], localForWorld(this.pose.world[i], this.parentWorld(i), root ? 'normal' : this.doc.bones[i].transformMode, this.own[i]));
      } catch { /* A parent without size: there are no such values. */ }
    });
  }
}
