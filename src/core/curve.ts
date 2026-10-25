import type { Curve } from './model';

type BezierCurve = Extract<Curve, { type: 'bezier' }>;

/** Samples of a bezier curve's path at t = k/10 for k = 0..10; index k holds (x_k, y_k). */
interface BezierSamples { readonly xs: Float64Array; readonly ys: Float64Array }

// Keyed by curve object identity. Docs are treated as immutable once they reach core, so a
// cached sample set never goes stale. Shared LINEAR / STEPPED never reach this cache.
const samplesByCurve = new WeakMap<BezierCurve, BezierSamples>();

function samplesOf(curve: BezierCurve): BezierSamples {
  const cached = samplesByCurve.get(curve);
  if (cached) return cached;
  const xs = new Float64Array(11);
  const ys = new Float64Array(11);
  xs[10] = 1;
  ys[10] = 1;
  for (let k = 1; k <= 9; k++) {
    const t = k / 10;
    const u = 1 - t;
    const b1 = 3 * u * u * t;
    const b2 = 3 * u * t * t;
    const b3 = t * t * t;
    xs[k] = b1 * curve.cx1 + b2 * curve.cx2 + b3;
    ys[k] = b1 * curve.cy1 + b2 * curve.cy2 + b3;
  }
  const samples: BezierSamples = { xs, ys };
  samplesByCurve.set(curve, samples);
  return samples;
}

/**
 * The eased progress of a keyframe segment: `t` is the linear progress in [0, 1] (out-of-range
 * values are clamped first) and the result is the eased progress for that curve.
 * linear returns t, stepped returns 0, bezier interpolates its 10-sample approximation.
 */
export function curvePercent(curve: Curve, t: number): number {
  const p = t <= 0 ? 0 : t >= 1 ? 1 : t;
  if (curve.type === 'linear') return p;
  if (curve.type === 'stepped') return 0;
  if (p <= 0) return 0;
  if (p >= 1) return 1;

  const { xs, ys } = samplesOf(curve);
  // k = smallest index >= 1 with x_k >= p. xs[10] = 1 > p, so the scan always stops by k = 10.
  let k = 1;
  while (xs[k] < p) k++;
  if (xs[k] === xs[k - 1]) return ys[k];
  return ys[k - 1] + (ys[k] - ys[k - 1]) * (p - xs[k - 1]) / (xs[k] - xs[k - 1]);
}
