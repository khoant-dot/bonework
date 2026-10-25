/**
 * Rounds to 6 decimal places and never returns -0.
 * toFixed rounds the exact binary value (ties go away from zero for both signs) and cannot
 * overflow the way Math.round(v * 1e6) / 1e6 does on large magnitudes.
 * NaN and the infinities pass through unchanged.
 */
export function roundNum(v: number): number {
  const rounded = Number(v.toFixed(6));
  return rounded === 0 ? 0 : rounded;
}
