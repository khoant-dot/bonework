import { expect, test } from 'vitest';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

test('removes deleted preserved timelines without removing deform reset keys or unknown metadata', () => {
  const { doc } = readSpineJson(skeleton('3.8.99', { go: {
    slots: { s: { twoColor: [] } },
    ik: { empty: [] }, transform: { empty: [] }, path: { empty: { position: [], spacing: [], mix: [] } },
    deform: { default: { s: { deleted: [], m: [{ time: 0, vertices: [] }, { time: 1 }] } }, emptySkin: {} },
    events: [], vendor: { keep: [] },
  } }));
  const before = structuredClone(doc);
  const out = JSON.parse(writeSpineJson(doc)).animations.go;
  expect(out).toEqual({ deform: { default: { s: { m: [{ time: 0, vertices: [] }, { time: 1 }] } } }, vendor: { keep: [] } });
  expect(doc).toEqual(before);
});

const skeleton = (spine: string, animations: unknown) => JSON.stringify({
  skeleton: { spine },
  bones: [{ name: 'root' }, { name: 'tip', parent: 'root' }],
  slots: [{ name: 's', bone: 'root', attachment: 'm' }],
  skins: spine.startsWith('3.8')
    ? [{ name: 'default', attachments: { s: { m: { type: 'mesh', uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], vertices: [0, 0, 1, 0, 1, 1], hull: 3 } } } }]
    : { default: { s: { m: { type: 'mesh', uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], vertices: [0, 0, 1, 0, 1, 1], hull: 3 } } } },
  animations,
});

/** Every `curve` value found anywhere in `value`. */
function curveValues(value: unknown, found: unknown[] = []): unknown[] {
  if (Array.isArray(value)) value.forEach(v => curveValues(v, found));
  else if (typeof value === 'object' && value !== null) {
    for (const [key, v] of Object.entries(value)) {
      if (key === 'curve') found.push(v);
      curveValues(v, found);
    }
  }
  return found;
}

const go36 = {
  go: {
    slots: { s: { twoColor: [
      { time: 0, light: 'ffffffff', dark: '000000', curve: [0.25, 0, 0.75, 1] },
      { time: 1, light: 'ff0000ff', dark: '000000', curve: 'linear' },
      { time: 2, light: 'ff0000ff', dark: '000000', curve: 'stepped' },
    ] } },
    ik: { ik1: [{ time: 0, mix: 1, curve: [0.1, 0.2, 0.3, 0.4] }, { time: 1, mix: 0 }] },
    deform: { default: { s: { m: [
      { time: 0, curve: [0.25, 0, 0.75, 1] },
      { time: 1, offset: 2, vertices: [1, 2.0000004], curve: [0.123456789, 0.5, 0.5, 0.9999999] },
    ] } } },
    paths: { pc: [{ time: 0, position: 0.1234567891 }] },
  },
};

test('3.6 curves inside preserved timelines are written in the 3.8 form', () => {
  const out = JSON.parse(writeSpineJson(readSpineJson(skeleton('3.6.50', go36)).doc));
  const go = out.animations.go;
  expect(curveValues(out).some(Array.isArray)).toBe(false);
  expect(go.slots.s.twoColor).toEqual([
    { time: 0, light: 'ffffffff', dark: '000000', curve: 0.25, c3: 0.75 },
    { time: 1, light: 'ff0000ff', dark: '000000' },
    { time: 2, light: 'ff0000ff', dark: '000000', curve: 'stepped' },
  ]);
  expect(go.ik.ik1).toEqual([{ time: 0, mix: 1, curve: 0.1, c2: 0.2, c3: 0.3, c4: 0.4 }, { time: 1, mix: 0 }]);
  expect(go.deform.default.s.m).toEqual([
    { time: 0, curve: 0.25, c3: 0.75 },
    { time: 1, offset: 2, vertices: [1, 2.0000004], curve: 0.123457, c2: 0.5, c3: 0.5 },   // curve numbers are rounded, others stay as read
  ]);
});
test('the preserved section "paths" of 3.6 is written as "path"', () => {
  const go = JSON.parse(writeSpineJson(readSpineJson(skeleton('3.6.50', go36)).doc)).animations.go;
  expect(Object.keys(go)).toEqual(['slots', 'ik', 'deform', 'path']);   // preserved sections keep their order
  expect(go.path).toEqual({ pc: [{ time: 0, position: 0.1234567891 }] });
  const both = { go: { paths: { a: [{ time: 0 }] }, path: { b: [{ time: 1 }] } } };
  const out = JSON.parse(writeSpineJson(readSpineJson(skeleton('3.6.50', both)).doc)).animations.go;
  expect(out).toEqual(both.go);   // an animation that already has "path" keeps both sections as they are
});
test('the document is not changed by writing', () => {
  const { doc } = readSpineJson(skeleton('3.6.50', go36));
  const before = structuredClone(doc.animations[0]);
  writeSpineJson(doc);
  expect(doc.animations[0]).toEqual(before);
  expect(doc.animations[0].preserved.deform).toEqual(go36.go.deform);
  expect(Object.keys(doc.animations[0].preserved)).toContain('paths');
  expect(doc.animations[0].slots[doc.slots[0].id].preserved).toEqual({ twoColor: go36.go.slots.s.twoColor });
});
test('3.8 preserved data is written as it was read', () => {
  const go = {
    go: {
      slots: { s: { twoColor: [{ time: 0.1234567891, light: 'ffffffff', dark: '000000', curve: 0.25, c2: 0, c3: 0.75, c4: 1.0000001 }] } },
      deform: { default: { s: { m: [{ time: 0, vertices: [0.12345678901], curve: 'stepped' }] } } },
    },
  };
  const out = JSON.parse(writeSpineJson(readSpineJson(skeleton('3.8.75', go)).doc)).animations.go;
  expect(out).toEqual(go.go);
});
test('names of attachments are never taken for curves; "__proto__" stays an own property', () => {
  const text = skeleton('3.8.75', {}).replace('"animations":{}', '"animations":{"go":{"deform":{"default":{"s":{'
    + '"curve":[{"time":0,"curve":[0.25,0,0.75,1]}],"__proto__":[{"time":1,"curve":"linear"}]}}}}}');
  const s = JSON.parse(writeSpineJson(readSpineJson(text).doc)).animations.go.deform.default.s;
  expect(s.curve).toEqual([{ time: 0, curve: 0.25, c3: 0.75 }]);
  expect(Object.hasOwn(s, '__proto__')).toBe(true);
  expect(s['__proto__']).toEqual([{ time: 1 }]);
});
