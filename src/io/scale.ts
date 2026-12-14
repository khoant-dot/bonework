import { LINEAR, STEPPED, type Attachment, type SkeletonDoc } from '../core/model';
import { record } from '../core/constraint-values';
import { decodeMeshVertices, encodeMeshVertices } from './spine-json/mesh';

/**
 * A deep copy of plain data. LINEAR and STEPPED are frozen and shared by every key that uses them, so they stay
 * the same object. Objects are rebuilt with `Object.fromEntries`, because a key such as "__proto__" (an attachment
 * name inside kept data) must become an own property, not a prototype.
 */
function clone<T>(value: T): T {
  if (value === LINEAR || value === STEPPED) return value;
  if (Array.isArray(value)) return value.map(clone) as T;
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clone(v)])) as T;
}

function scaleFields(raw: Record<string, unknown>, fields: string[], s: number): void {
  for (const field of fields) if (typeof raw[field] === 'number') raw[field] *= s;
}

function scaleAttachment(att: Attachment, s: number, doc: SkeletonDoc): void {
  if (att.type === 'region') {
    att.x *= s; att.y *= s; att.width *= s; att.height *= s;
  } else if (att.type === 'mesh') {
    const v = att.vertices;
    if (!v.weighted) {
      v.xy = v.xy.map(n => n * s);
    } else {
      for (const inf of v.influences) {
        inf.xs = inf.xs.map(n => n * s);
        inf.ys = inf.ys.map(n => n * s);
      }
    }
    if (att.width !== undefined) att.width *= s;
    if (att.height !== undefined) att.height *= s;
  } else if (att.type === 'preserved') {
    const raw = att.raw;
    if (att.spineType === 'point') scaleFields(raw, ['x', 'y'], s);
    if (att.spineType === 'linkedmesh') scaleFields(raw, ['width', 'height'], s);
    if (['path', 'boundingbox', 'clipping'].includes(att.spineType)) {
      if (Array.isArray(raw.vertices) && typeof raw.vertexCount === 'number') {
        const vertices = decodeMeshVertices(raw.vertices as number[], raw.vertexCount * 2, doc.bones.map(b => b.id));
        if (vertices.weighted) for (const inf of vertices.influences) {
          inf.xs = inf.xs.map(n => n * s); inf.ys = inf.ys.map(n => n * s);
        }
        else vertices.xy = vertices.xy.map(n => n * s);
        raw.vertices = encodeMeshVertices(vertices, new Map(doc.bones.map((b, i) => [b.id, i])));
      }
      if (att.spineType === 'path' && Array.isArray(raw.lengths)) raw.lengths = raw.lengths.map(n => typeof n === 'number' ? n * s : n);
    }
  }
}

function eachRecord(value: unknown, visit: (raw: Record<string, unknown>, name: string) => void): void {
  if (record(value)) for (const [name, raw] of Object.entries(value)) if (record(raw)) visit(raw, name);
}
function eachKey(value: unknown, visit: (key: Record<string, unknown>) => void): void {
  if (Array.isArray(value)) for (const key of value) if (record(key)) visit(key);
}
function pathLengths(raw: Record<string, unknown>): string[] {
  return [...(raw.positionMode === 'fixed' ? ['position'] : []),
    ...((raw.spacingMode ?? 'length') === 'percent' ? [] : ['spacing'])];
}

/**
 * A new document with every length multiplied by `s`: bone `x`, `y` and `length`; region `x`, `y`, `width` and `height`;
 * mesh vertex positions (weighted or not), `width` and `height`; translate keys. Angles, scale and shear keys and
 * UVs are not lengths and stay as they are. Spine 3.8 constraint offsets, polygon/path geometry and deform
 * keys scale too. Percent path values, indices, weights, curves and unknown metadata stay unchanged.
 * `doc` is not changed, and ids stay the same.
 */
export function scaleDoc(doc: SkeletonDoc, s: number): SkeletonDoc {
  const out = clone(doc);
  for (const b of out.bones) { b.x *= s; b.y *= s; b.length *= s; }
  for (const skin of out.skins) for (const e of skin.entries) scaleAttachment(e.attachment, s, out);
  for (const raw of out.extras.ik ?? []) if (record(raw)) scaleFields(raw, ['softness'], s);
  for (const raw of out.extras.transform ?? []) if (record(raw)) scaleFields(raw, ['x', 'y'], s);
  for (const raw of out.extras.path ?? []) if (record(raw)) scaleFields(raw, pathLengths(raw), s);
  for (const anim of out.animations) {
    for (const t of Object.values(anim.bones)) {
      for (const k of t.translate ?? []) { k.x *= s; k.y *= s; }
    }
    for (const section of ['deform', 'ffd']) eachRecord(anim.preserved[section], skin => eachRecord(skin, slot => {
      for (const keys of Object.values(slot)) eachKey(keys, key => {
        if (Array.isArray(key.vertices)) key.vertices = key.vertices.map(n => typeof n === 'number' ? n * s : n);
      });
    }));
    if (record(anim.preserved.ik)) for (const keys of Object.values(anim.preserved.ik)) eachKey(keys, key => scaleFields(key, ['softness'], s));
    for (const section of ['path', 'paths']) eachRecord(anim.preserved[section], (channels, name) => {
      const constraint = (out.extras.path ?? []).find(c => record(c) && c.name === name);
      if (!record(constraint)) return;
      for (const channel of pathLengths(constraint)) eachKey(channels[channel], key => scaleFields(key, [channel], s));
    });
  }
  return out;
}
