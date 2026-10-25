import { parseColor, type RGBA } from '../../core/color';
import { SpineFormatError } from './errors';

// Typed access to parsed Spine JSON. Every error names where it happened, in the shape of the file
// itself: `bones[0].x`, `skins[0].attachments.arm.arm.vertices[3]`, `animations.idle.bones.body.rotate[0]`.
// `path` always names the object or value being read; a field `key` of it is reported as `${path}.${key}`.

export type JsonObject = Record<string, unknown>;

export function fail(message: string): never {
  throw new SpineFormatError(message);
}

export function isObject(v: unknown): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** The own property `key` of `o`, or undefined. Keys that are fixed names here still never reach the prototype chain. */
export function field(o: JsonObject, key: string): unknown {
  return Object.hasOwn(o, key) ? o[key] : undefined;
}

export function asObject(v: unknown, path: string): JsonObject {
  if (!isObject(v)) fail(`Expected an object at ${path}`);
  return v;
}

export function asArray(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) fail(`Expected an array at ${path}`);
  return v;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** A finite number, `fallback` when the field is absent. */
export function optNumber(o: JsonObject, key: string, fallback: number, path: string): number {
  const v = field(o, key);
  if (v === undefined) return fallback;
  if (!isFiniteNumber(v)) fail(`Expected a number at ${path}.${key}`);
  return v;
}

export function reqNumber(o: JsonObject, key: string, path: string): number {
  if (field(o, key) === undefined) fail(`Expected a number at ${path}.${key}`);
  return optNumber(o, key, 0, path);
}

export function optString(o: JsonObject, key: string, path: string): string | undefined {
  const v = field(o, key);
  if (v === undefined) return undefined;
  if (typeof v !== 'string') fail(`Expected a string at ${path}.${key}`);
  return v;
}

export function reqString(o: JsonObject, key: string, path: string): string {
  const v = field(o, key);
  if (typeof v !== 'string') fail(`Expected a string at ${path}.${key}`);
  return v;
}

/** `false` when the field is absent. */
export function optBoolean(o: JsonObject, key: string, path: string): boolean {
  const v = field(o, key);
  if (v === undefined) return false;
  if (typeof v !== 'boolean') fail(`Expected a boolean at ${path}.${key}`);
  return v;
}

/** An array of finite numbers (mesh uvs, triangles, vertices, edges); `path` names the array itself. */
export function numberArray(v: unknown, path: string): number[] {
  const arr = asArray(v, path);
  arr.forEach((n, i) => {
    if (!isFiniteNumber(n)) fail(`Expected a number at ${path}[${i}]`);
  });
  return arr as number[];
}

/** A 6 or 8 digit hex color; `path` names the value itself. Always a new object. */
export function colorOf(v: unknown, path: string): RGBA {
  if (typeof v !== 'string') fail(`Expected a string at ${path}`);
  try {
    return parseColor(v);
  } catch {
    throw new SpineFormatError(`Invalid color '${v}' at ${path}`);
  }
}

/** The color in field `key`, undefined when the field is absent. */
export function optColor(o: JsonObject, key: string, path: string): RGBA | undefined {
  const v = field(o, key);
  return v === undefined ? undefined : colorOf(v, `${path}.${key}`);
}
