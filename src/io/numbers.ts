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

/**
 * The shortest decimal number that is read back as the same 32-bit float, never -0.
 * A file of 32-bit floats can then be read, kept as JSON numbers and written again bit for bit. Rounding to
 * 6 decimals cannot do that: floats below 8 lie closer together than one millionth.
 * NaN and the infinities pass through unchanged.
 */
export function shortestFloat32(v: number): number {
  const float = Math.fround(v);
  if (float === 0) return 0;
  if (!Number.isFinite(float)) return float;
  for (let digits = 1; digits < 9; digits++) {
    const short = Number(float.toPrecision(digits));
    if (Math.fround(short) === float) return short;
  }
  return Number(float.toPrecision(9));
}
