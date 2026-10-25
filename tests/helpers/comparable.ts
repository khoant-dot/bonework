import { formatColor } from '../../src/core/color';
import type { Id } from '../../src/core/ids';
import type {
  Animation, Attachment, BoneTimelines, Curve, SkeletonDoc, SlotTimelines, Vec2Key,
} from '../../src/core/model';

// A document in the shape that survives a write and a read: names instead of ids, colors as hex, and the lists
// whose order carries no meaning (skin entries, animations, the bones and slots inside an animation) sorted.
// Bones, slots, skins and keys keep their order, because that order is part of the document.
// Empty timelines and an empty draw order are left out, because the writer does not write them.

const byName = (a: { name: string }, b: { name: string }): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

function namesById(items: ReadonlyArray<{ id: Id; name: string }>): (id: Id) => string {
  const names = new Map(items.map(item => [item.id, item.name]));
  return id => {
    const name = names.get(id);
    if (name === undefined) throw new Error(`Unknown id ${id}`);
    return name;
  };
}

const nonEmpty = <T>(list: readonly T[] | undefined): readonly T[] | undefined =>
  list !== undefined && list.length > 0 ? list : undefined;

const keyOf = (k: { time: number; curve: Curve }) => ({ time: k.time, curve: k.curve });

function attachmentOf(att: Attachment, boneName: (id: Id) => string): unknown {
  switch (att.type) {
    case 'preserved': return { type: 'preserved', spineType: att.spineType, raw: att.raw };
    case 'region': {
      const { x, y, rotation, scaleX, scaleY, width, height } = att;
      return { type: 'region', name: att.name, image: att.path ?? att.name, x, y, rotation, scaleX, scaleY, width, height, color: formatColor(att.color) };
    }
    case 'mesh': {
      const { uvs, triangles, hull, edges, width, height } = att;
      const vertices = att.vertices.weighted
        ? {
          weighted: true,
          influences: att.vertices.influences.map(v => ({ bones: v.boneIds.map(boneName), xs: v.xs, ys: v.ys, weights: v.weights })),
        }
        : { weighted: false, xy: att.vertices.xy };
      return {
        type: 'mesh', name: att.name, image: att.path ?? att.name, color: formatColor(att.color),
        uvs, triangles, vertices, hull, edges, width, height,
      };
    }
  }
}

function boneTimelinesOf(t: BoneTimelines) {
  const vec2 = (k: Vec2Key) => ({ ...keyOf(k), x: k.x, y: k.y });
  return {
    rotate: nonEmpty(t.rotate)?.map(k => ({ ...keyOf(k), angle: k.angle })),
    translate: nonEmpty(t.translate)?.map(vec2),
    scale: nonEmpty(t.scale)?.map(vec2),
    shear: nonEmpty(t.shear)?.map(vec2),
  };
}

function slotTimelinesOf(t: SlotTimelines) {
  return {
    attachment: nonEmpty(t.attachment)?.map(k => ({ time: k.time, name: k.name })),
    color: nonEmpty(t.color)?.map(k => ({ ...keyOf(k), color: formatColor(k.color) })),
    preserved: t.preserved,
  };
}

/** `{ name, ...timelines }` for each bone or slot that has at least one timeline, sorted by name. */
function namedTimelines<T>(byId: Readonly<Record<Id, T>>, nameOf: (id: Id) => string, timelinesOf: (t: T) => object) {
  return Object.entries(byId)
    .map(([id, t]) => ({ name: nameOf(id), ...timelinesOf(t) }))
    .filter(entry => Object.entries(entry).some(([key, value]) => key !== 'name' && value !== undefined))
    .sort(byName);
}

export function toComparable(doc: SkeletonDoc): unknown {
  const boneName = namesById(doc.bones);
  const slotName = namesById(doc.slots);
  const isSetupOrder = (order: readonly Id[]) => order.length === doc.slots.length && order.every((id, i) => id === doc.slots[i].id);
  const animationOf = (a: Animation) => ({
    name: a.name,
    bones: namedTimelines(a.bones, boneName, boneTimelinesOf),
    slots: namedTimelines(a.slots, slotName, slotTimelinesOf),
    drawOrder: nonEmpty(a.drawOrder)?.map(k => ({
      time: k.time, order: k.order === null || isSetupOrder(k.order) ? null : k.order.map(slotName),
    })),
    preserved: a.preserved,
  });
  return {
    fps: doc.fps,
    bones: doc.bones.map(b => ({
      name: b.name, parent: b.parentId === null ? null : boneName(b.parentId), length: b.length, x: b.x, y: b.y, rotation: b.rotation,
      scaleX: b.scaleX, scaleY: b.scaleY, shearX: b.shearX, shearY: b.shearY, transformMode: b.transformMode,
      skinRequired: b.skinRequired, color: formatColor(b.color),
    })),
    slots: doc.slots.map(s => ({
      name: s.name, bone: boneName(s.boneId), color: formatColor(s.color),
      dark: s.darkColor === null ? null : formatColor(s.darkColor, false), attachment: s.attachmentName, blend: s.blend,
    })),
    skins: doc.skins.map(k => ({
      name: k.name,
      entries: k.entries
        .map(e => ({ name: `${slotName(e.slotId)}/${e.key}`, attachment: attachmentOf(e.attachment, boneName) }))
        .sort(byName),
      preserved: k.preserved,
    })),
    animations: doc.animations.map(animationOf).sort(byName),
    extras: doc.extras,
  };
}

type Plain = Record<string, unknown>;

const isPlain = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The keys of `o` that hold a value: a key holding undefined counts as missing. */
const definedKeys = (o: Plain): string[] => Object.keys(o).filter(key => o[key] !== undefined);

function show(v: unknown): string {
  const text = JSON.stringify(v) ?? 'undefined';
  return text.length > 80 ? `${text.slice(0, 77)}...` : text;
}

/** An array element is labelled with its `name` when it has one: `entries[2:b/two]`. */
function elementPath(path: string, index: number, element: unknown): string {
  const name = isPlain(element) && typeof element.name === 'string' ? `:${element.name}` : '';
  return `${path}[${index}${name}]`;
}

/** Describes the first place where `actual` differs from `expected`, or null when they are equivalent. */
function firstDifference(actual: unknown, expected: unknown, tol: number, path: string): string | null {
  const at = path === '' ? '(root)' : path;
  if (typeof actual === 'number' && typeof expected === 'number') {
    return Object.is(actual, expected) || Math.abs(actual - expected) <= tol ? null : `${at}: expected ${expected}, got ${actual}`;
  }
  if (Array.isArray(actual) && Array.isArray(expected)) {
    if (actual.length !== expected.length) return `${at}: expected ${expected.length} items, got ${actual.length}`;
    for (let i = 0; i < expected.length; i++) {
      const diff = firstDifference(actual[i], expected[i], tol, elementPath(path, i, expected[i]));
      if (diff !== null) return diff;
    }
    return null;
  }
  if (isPlain(actual) && isPlain(expected)) {
    const actualKeys = new Set(definedKeys(actual));
    const expectedKeys = definedKeys(expected);
    const child = (key: string) => (path === '' ? key : `${path}.${key}`);
    for (const key of expectedKeys) {
      if (!actualKeys.has(key)) return `${child(key)}: missing, expected ${show(expected[key])}`;
    }
    if (actualKeys.size !== expectedKeys.length) {
      const known = new Set(expectedKeys);
      const extra = [...actualKeys].find(key => !known.has(key))!;
      return `${child(extra)}: unexpected, got ${show(actual[extra])}`;
    }
    for (const key of expectedKeys) {
      const diff = firstDifference(actual[key], expected[key], tol, child(key));
      if (diff !== null) return diff;
    }
    return null;
  }
  return actual === expected ? null : `${at}: expected ${show(expected)}, got ${show(actual)}`;
}

/**
 * Throws when `actual` and `expected` differ: numbers by more than `tol`, or any other value, or a key or
 * list item that only one side has. The message names the path of the first difference.
 */
export function expectEquivalent(actual: unknown, expected: unknown, tol = 1e-4): void {
  const diff = firstDifference(actual, expected, tol, '');
  if (diff !== null) throw new Error(`Not equivalent at ${diff}`);
}
