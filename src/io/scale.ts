import { LINEAR, STEPPED, type Attachment, type SkeletonDoc } from '../core/model';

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

function scaleAttachment(att: Attachment, s: number): void {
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
  }
}

/**
 * A new document with every length multiplied by `s`: bone `x`, `y` and `length`; region `x`, `y`, `width` and `height`;
 * mesh vertex positions (weighted or not), `width` and `height`; translate keys. Angles, scale and shear keys and
 * UVs are not lengths and stay as they are. Data Bonework keeps verbatim (constraints, kept attachments and
 * timelines) is copied but not scaled. `doc` is not changed, and ids stay the same.
 */
export function scaleDoc(doc: SkeletonDoc, s: number): SkeletonDoc {
  const out = clone(doc);
  for (const b of out.bones) { b.x *= s; b.y *= s; b.length *= s; }
  for (const skin of out.skins) for (const e of skin.entries) scaleAttachment(e.attachment, s);
  for (const anim of out.animations) {
    for (const t of Object.values(anim.bones)) {
      for (const k of t.translate ?? []) { k.x *= s; k.y *= s; }
    }
  }
  return out;
}
