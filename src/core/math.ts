const DEG_TO_RAD = Math.PI / 180;

export function cosDeg(deg: number): number {
  return Math.cos(deg * DEG_TO_RAD);
}

export function sinDeg(deg: number): number {
  return Math.sin(deg * DEG_TO_RAD);
}

/** Folds an angle into [-180, 180); an angle of exactly 180 (mod 360) maps to -180. */
export function wrapDeg(deg: number): number {
  return deg - 360 * Math.round(deg / 360);
}
