import { LINEAR, STEPPED, type Curve } from './model';

/**
 * Maya-style tangent types, mapped onto Spine 3.8's one-curve-per-segment model.
 * A segment's Bézier handle 1 is the outgoing tangent of the key that starts it; handle 2 is the incoming tangent of
 * the key that ends it. Setting a key's tangent therefore edits handle 2 of the segment before the key and handle 1
 * of the segment after it, so neighbouring keys keep their own tangents.
 */
export type TangentMode = 'auto' | 'flat' | 'linear' | 'step';

export interface TangentKey { time: number; value: number; curve: Curve }

interface Handles { cx1: number; cy1: number; cx2: number; cy2: number }
const CHORD: Handles = { cx1: 1 / 3, cy1: 1 / 3, cx2: 2 / 3, cy2: 2 / 3 };
const EPSILON = 1e-9;

const handlesOf = (curve: Curve): Handles => curve.type === 'bezier'
  ? { cx1: curve.cx1, cy1: curve.cy1, cx2: curve.cx2, cy2: curve.cy2 } : { ...CHORD };

/** A Bézier whose handles lie on the chord is a straight line, so it is stored as linear. */
function toCurve(h: Handles): Curve {
  const straight = Math.abs(h.cx1 - h.cy1) < EPSILON && Math.abs(h.cx2 - h.cy2) < EPSILON;
  return straight ? LINEAR : { type: 'bezier', ...h };
}

/**
 * Slope (value per second) at key `k` for `auto`: the neighbours' chord, as Maya's spline tangent, but flat at the first
 * and last key and wherever the key is a local peak or valley, so the curve does not overshoot (Maya's auto/clamped).
 */
function autoSlope(keys: readonly TangentKey[], k: number): number {
  const before = keys[k - 1], key = keys[k], after = keys[k + 1];
  if (!before || !after) return 0;
  if ((key.value - before.value) * (after.value - key.value) <= 0) return 0;
  return (after.value - before.value) / (after.time - before.time);
}

/** Normalised handle height for a tangent of `slope` placed one third into a segment of size `dt`, `dv`. */
function handleRise(slope: number, dt: number, dv: number): number {
  return Math.abs(dv) < EPSILON ? 0 : slope * dt / 3 / dv || 0; // `|| 0` turns -0 into 0

}

/**
 * New curves for the segments touched by setting `mode` on the keys at `indices` (sorted by time, one track).
 * Returns segment start index -> curve, only for segments that change. Step makes each selected key's outgoing segment
 * stepped; the other modes leave an incoming segment that is already stepped alone, as Maya does.
 */
export function tangentCurves(keys: readonly TangentKey[], indices: readonly number[], mode: TangentMode): Map<number, Curve> {
  const segments = new Map<number, Curve>();
  const current = (i: number) => segments.get(i) ?? keys[i].curve;
  for (const k of [...new Set(indices)].sort((a, b) => a - b)) {
    if (k < 0 || k >= keys.length) continue;
    if (mode === 'step') { if (k < keys.length - 1) segments.set(k, STEPPED); continue; }
    const slopeFor = (dt: number, dv: number) => mode === 'flat' ? 0 : mode === 'linear' ? dv / dt : autoSlope(keys, k);
    if (k < keys.length - 1) {
      const a = keys[k], b = keys[k + 1], dt = b.time - a.time, dv = b.value - a.value;
      const h = handlesOf(current(k));
      if (dt > 0) segments.set(k, toCurve({ ...h, cx1: 1 / 3, cy1: handleRise(slopeFor(dt, dv), dt, dv) }));
    }
    if (k > 0 && current(k - 1).type !== 'stepped') {
      const a = keys[k - 1], b = keys[k], dt = b.time - a.time, dv = b.value - a.value;
      const h = handlesOf(current(k - 1));
      if (dt > 0) segments.set(k - 1, toCurve({ ...h, cx2: 2 / 3, cy2: 1 - handleRise(slopeFor(dt, dv), dt, dv) }));
    }
  }
  for (const [i, curve] of segments) if (JSON.stringify(curve) === JSON.stringify(keys[i].curve)) segments.delete(i);
  return segments;
}
