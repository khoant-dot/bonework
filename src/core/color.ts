/** A color with every channel in 0..1. */
export interface RGBA { r: number; g: number; b: number; a: number }

const HEX_COLOR = /^(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** Parses 6 or 8 hex digits (any case, no '#'); 6 digits mean fully opaque. */
export function parseColor(hex: string): RGBA {
  if (!HEX_COLOR.test(hex)) throw new Error(`Invalid color '${hex}'`);
  const channel = (at: number) => parseInt(hex.slice(at, at + 2), 16) / 255;
  return { r: channel(0), g: channel(2), b: channel(4), a: hex.length === 8 ? channel(6) : 1 };
}

export const WHITE: RGBA = parseColor('ffffffff');
export const DEFAULT_BONE_COLOR: RGBA = parseColor('989898ff');

function channelToHex(v: number): string {
  const n = Math.round(v * 255);
  const clamped = n > 255 ? 255 : n > 0 ? n : 0; // negatives and NaN end up as 0
  return (clamped < 16 ? '0' : '') + clamped.toString(16);
}

/** Lowercase hex, two digits per channel: round(v * 255) clamped to 0..255. */
export function formatColor(c: RGBA, withAlpha = true): string {
  return channelToHex(c.r) + channelToHex(c.g) + channelToHex(c.b) + (withAlpha ? channelToHex(c.a) : '');
}

/** True when both colors are written as the same hex string. */
export function sameColor(a: RGBA, b: RGBA): boolean {
  return formatColor(a) === formatColor(b);
}

/** Channel-wise a + (b - a) * t. Always returns a new object; t is not clamped. */
export function lerpColor(a: RGBA, b: RGBA, t: number): RGBA {
  return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t, a: a.a + (b.a - a.a) * t };
}
