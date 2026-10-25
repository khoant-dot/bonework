import { expect, test } from 'vitest';
import { decodeDrawOrder, encodeDrawOrder } from '../../src/io/spine-json/draw-order';
import { decodeMeshVertices, encodeMeshVertices } from '../../src/io/spine-json/mesh';
import { curveToJson, parseCurveJson } from '../../src/io/spine-json/curves';
import { LINEAR, STEPPED } from '../../src/core/model';

test('draw order decode/encode', () => {
  expect(decodeDrawOrder(3, [{ slotIndex: 0, offset: 2 }])).toEqual([1, 2, 0]);
  expect(encodeDrawOrder([1, 2, 0])).toEqual([{ slotIndex: 0, offset: 2 }]);
  expect(encodeDrawOrder([0, 1, 2])).toEqual([]);
  expect(() => encodeDrawOrder([0, 0])).toThrow('Draw order is not a permutation');
});
test('draw order round-trips random permutations', () => {
  let seed = 42; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let k = 0; k < 300; k++) {
    const n = 1 + Math.floor(rnd() * 24); const p = [...Array(n).keys()];
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
    expect(decodeDrawOrder(n, encodeDrawOrder(p))).toEqual(p);
  }
});
test('mesh vertices', () => {
  expect(decodeMeshVertices([0, 0, 10, 0], 4, ['r'])).toEqual({ weighted: false, xy: [0, 0, 10, 0] });
  const raw = [1, 1, 5, 6, 1, 2, 1, 7, 8, 0.25, 2, 9, 10, 0.75, 1, 2, 11, 12, 1];
  const v = decodeMeshVertices(raw, 6, ['r', 'b', 'a']);
  expect(v).toEqual({ weighted: true, influences: [
    { boneIds: ['b'], xs: [5], ys: [6], weights: [1] },
    { boneIds: ['b', 'a'], xs: [7, 9], ys: [8, 10], weights: [0.25, 0.75] },
    { boneIds: ['a'], xs: [11], ys: [12], weights: [1] }] });
  expect(encodeMeshVertices(v, new Map([['r', 0], ['b', 1], ['a', 2]]))).toEqual(raw);
  expect(() => decodeMeshVertices([1, 7, 0, 0, 1], 2, ['r', 'b', 'a'])).toThrow('Mesh vertex references bone index 7, but the skeleton has 3 bones');
});
test('curves', () => {
  expect(parseCurveJson({}, 'k')).toEqual(LINEAR);
  expect(parseCurveJson({ curve: 'stepped' }, 'k')).toEqual(STEPPED);
  expect(parseCurveJson({ curve: 0.25, c3: 0.75 }, 'k')).toEqual({ type: 'bezier', cx1: 0.25, cy1: 0, cx2: 0.75, cy2: 1 });
  expect(parseCurveJson({ curve: [0.1, 0.2, 0.3, 0.4] }, 'k')).toEqual({ type: 'bezier', cx1: 0.1, cy1: 0.2, cx2: 0.3, cy2: 0.4 });
  expect(() => parseCurveJson({ curve: true }, 'animations.a[0]')).toThrow('Invalid curve at animations.a[0]');
  expect(curveToJson(LINEAR)).toEqual({});
  expect(curveToJson(STEPPED)).toEqual({ curve: 'stepped' });
  expect(curveToJson({ type: 'bezier', cx1: 0.25, cy1: 0, cx2: 0.75, cy2: 1 })).toEqual({ curve: 0.25, c3: 0.75 });
  expect(curveToJson({ type: 'bezier', cx1: 0, cy1: 0.1, cx2: 1, cy2: 0.9 })).toEqual({ curve: 0, c2: 0.1, c4: 0.9 });
});

test('draw order: minimal offsets, input order and input array are left alone', () => {
  expect(encodeDrawOrder([0, 3, 1, 2])).toEqual([{ slotIndex: 3, offset: -2 }]);
  const offsets = [{ slotIndex: 1, offset: -1 }, { slotIndex: 0, offset: 1 }];
  expect(decodeDrawOrder(3, offsets)).toEqual([1, 0, 2]);
  expect(offsets).toEqual([{ slotIndex: 1, offset: -1 }, { slotIndex: 0, offset: 1 }]);
  expect(decodeDrawOrder(0, [])).toEqual([]);
  expect(encodeDrawOrder([])).toEqual([]);
});
test('draw order decode rejects offsets that do not describe a permutation', () => {
  expect(() => decodeDrawOrder(2, [{ slotIndex: 5, offset: 0 }])).toThrow('Draw order references slot index 5, but the skeleton has 2 slots');
  expect(() => decodeDrawOrder(3, [{ slotIndex: 1, offset: 0 }, { slotIndex: 1, offset: 1 }])).toThrow('Draw order has more than one offset for slot index 1');
  expect(() => decodeDrawOrder(3, [{ slotIndex: 0, offset: 3 }])).toThrow('Draw order moves slot index 0 to invalid position 3');
  expect(() => decodeDrawOrder(3, [{ slotIndex: 0, offset: 1 }, { slotIndex: 1, offset: 0 }])).toThrow('Draw order moves slot index 1 to invalid position 1');
});
test('encodeDrawOrder rejects values outside 0..n-1', () => {
  expect(() => encodeDrawOrder([0, 2])).toThrow('Draw order is not a permutation');
  expect(() => encodeDrawOrder([-1, 0])).toThrow('Draw order is not a permutation');
  expect(() => encodeDrawOrder([0.5, 1])).toThrow('Draw order is not a permutation');
});
test('mesh vertices: malformed data is reported, unweighted xy is a copy', () => {
  const raw = [0, 0, 10, 0];
  const v = decodeMeshVertices(raw, 4, ['r']);
  expect(v).toEqual({ weighted: false, xy: raw });
  expect((v as { xy: number[] }).xy).not.toBe(raw);
  expect(() => decodeMeshVertices([2, 0, 1, 2, 1], 2, ['r'])).toThrow('Mesh vertex data is malformed');
  expect(() => decodeMeshVertices([-1, 0, 1, 2, 1], 2, ['r'])).toThrow('Mesh vertex data is malformed');
  expect(() => decodeMeshVertices([1, -1, 1, 2, 1], 2, ['r'])).toThrow('Mesh vertex references bone index -1, but the skeleton has 1 bones');
  expect(() => decodeMeshVertices([1, 0, 1, 2, 1], 4, ['r'])).toThrow('Mesh has 1 weighted vertices, but 2 UV pairs');
  const weighted = { weighted: true as const, influences: [{ boneIds: ['zz'], xs: [1], ys: [2], weights: [1] }] };
  expect(() => encodeMeshVertices(weighted, new Map([['r', 0]]))).toThrow('Mesh vertex references unknown bone zz');
  expect(encodeMeshVertices({ weighted: false, xy: [1, 2] }, new Map())).toEqual([1, 2]);
});
test('curves: shared constants, invalid shapes and round-trip', () => {
  expect(parseCurveJson({}, 'k')).toBe(LINEAR);
  expect(parseCurveJson({ curve: 'linear' }, 'k')).toBe(LINEAR);
  expect(parseCurveJson({ curve: 'stepped' }, 'k')).toBe(STEPPED);
  expect(() => parseCurveJson({ curve: [1, 2, 3] }, 'p')).toThrow('Invalid curve at p');
  expect(() => parseCurveJson({ curve: [1, 2, 3, 'x'] }, 'p')).toThrow('Invalid curve at p');
  expect(() => parseCurveJson({ curve: 'ease' }, 'p')).toThrow('Invalid curve at p');
  expect(() => parseCurveJson({ curve: null }, 'p')).toThrow('Invalid curve at p');
  expect(() => parseCurveJson({ curve: 0.5, c2: 'x' }, 'p')).toThrow('Invalid curve at p');
  const bezier = { type: 'bezier' as const, cx1: 0.3, cy1: 0.1, cx2: 0.6, cy2: 0.8 };
  expect(parseCurveJson(curveToJson(bezier), 'k')).toEqual(bezier);
  expect(parseCurveJson(curveToJson(LINEAR), 'k')).toEqual(LINEAR);
  expect(parseCurveJson(curveToJson(STEPPED), 'k')).toEqual(STEPPED);
  expect(Object.isFrozen(LINEAR) && Object.isFrozen(STEPPED)).toBe(true);
});
