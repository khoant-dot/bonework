import { LINEAR, STEPPED, type Curve } from '../../core/model';
import { SpineFormatError } from './errors';

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Reads the curve of a Spine key object. `path` only appears in the error message.
 * No `curve` or "linear" -> LINEAR, "stepped" -> STEPPED (the shared frozen constants),
 * `[cx1, cy1, cx2, cy2]` (3.6/3.7) or `curve` + `c2`/`c3`/`c4` (3.8) -> bezier.
 */
export function parseCurveJson(key: Record<string, unknown>, path: string): Curve {
  const invalid = () => new SpineFormatError(`Invalid curve at ${path}`);
  const optional = (v: unknown, fallback: number): number => {
    if (v === undefined || v === null) return fallback;
    if (!isFiniteNumber(v)) throw invalid();
    return v;
  };
  const c = key.curve;
  if (c === undefined || c === 'linear') return LINEAR;
  if (c === 'stepped') return STEPPED;
  if (Array.isArray(c)) {
    if (c.length !== 4 || !c.every(isFiniteNumber)) throw invalid();
    return { type: 'bezier', cx1: c[0], cy1: c[1], cx2: c[2], cy2: c[3] };
  }
  if (isFiniteNumber(c)) {
    return { type: 'bezier', cx1: c, cy1: optional(key.c2, 0), cx2: optional(key.c3, 1), cy2: optional(key.c4, 1) };
  }
  throw invalid();
}

/** The curve fields of a Spine 3.8 key: `{}`, `{ curve: 'stepped' }`, or `curve` plus whichever of `c2`/`c3`/`c4` differ from their defaults. */
export function curveToJson(curve: Curve): Record<string, number | string> {
  switch (curve.type) {
    case 'linear': return {};
    case 'stepped': return { curve: 'stepped' };
    case 'bezier': {
      const out: Record<string, number | string> = { curve: curve.cx1 };
      if (curve.cy1 !== 0) out.c2 = curve.cy1;
      if (curve.cx2 !== 1) out.c3 = curve.cx2;
      if (curve.cy2 !== 1) out.c4 = curve.cy2;
      return out;
    }
  }
}
