import { expect, test } from 'vitest';
import { traceAlpha, DEFAULT_TRACE_OPTIONS, type TraceImage } from '../../src/core/mesh-trace';
import { convertRegionToMesh, bindMeshToBone, triangulate } from '../../src/core/edit-mesh';
import { replaceMeshUvHull } from '../../src/core/mesh-authoring';
import { createAnimation, type MeshAttachment } from '../../src/core/model';
import { heroDoc } from '../helpers/hero';

function pixels(width: number, height: number, alpha: (x: number, y: number) => number): TraceImage {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[(y * width + x) * 4 + 3] = alpha(x, y);
  return { width, height, data };
}
function area(uvs: number[]) {
  let sum = 0;
  for (let i = 0; i < uvs.length; i += 2) { const j = (i + 2) % uvs.length; sum += uvs[i] * uvs[j + 1] - uvs[j] * uvs[i + 1]; }
  return Math.abs(sum) / 2;
}
// Verify coverage independently using the actual renderer triangulation, including pixel corners.
function covers(image: TraceImage, uvs: number[], threshold = 8) {
  const triangles = triangulate(uvs);
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    if (image.data[(y * image.width + x) * 4 + 3] < threshold) continue;
    for (const [dx, dy] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const px = (x + dx) / image.width, py = (y + dy) / image.height;
      let found = false;
      for (let t = 0; t < triangles.length; t += 3) {
        const ids = triangles.slice(t, t + 3);
        const signs = ids.map((a, i) => { const b = ids[(i + 1) % 3]; return (uvs[b * 2] - uvs[a * 2]) * (py - uvs[a * 2 + 1]) - (uvs[b * 2 + 1] - uvs[a * 2 + 1]) * (px - uvs[a * 2]); });
        if (signs.every(n => n >= -1e-10) || signs.every(n => n <= 1e-10)) { found = true; break; }
      }
      if (!found) throw new Error(`Trace clips pixel ${x},${y} corner ${dx},${dy}`);
    }
  }
  expect(uvs.every(v => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true);
}

test('traces a tight rectangle and respects padding, without changing image pixels', () => {
  const image = pixels(20, 20, (x, y) => x >= 5 && x < 15 && y >= 5 && y < 15 ? 255 : 0), before = image.data.slice();
  const tight = traceAlpha(image, { ...DEFAULT_TRACE_OPTIONS, padding: 0 });
  expect(tight.uvs).toHaveLength(8); expect(area(tight.uvs)).toBeCloseTo(0.25);
  expect(area(traceAlpha(image).uvs)).toBeCloseTo(0.49);
  covers(image, tight.uvs); expect(image.data).toEqual(before);
});

test('retains a concave silhouette instead of filling its notch', () => {
  const image = pixels(32, 32, (x, y) => x >= 4 && x < 28 && y >= 4 && y < 28 && (x < 12 || y >= 20) ? 255 : 0);
  const result = traceAlpha(image, { ...DEFAULT_TRACE_OPTIONS, padding: 0, tolerance: 0 });
  expect(result.enclosing).toBe(false); expect(result.uvs.length / 2).toBe(6);
  expect(area(result.uvs)).toBeCloseTo(320 / 1024); covers(image, result.uvs);
});

test.each(['circle', 'holes', 'islands', 'diagonal contacts', 'image edge'] as const)('covers all above-cutoff pixels of %s', shape => {
  const image = pixels(48, 48, (x, y) => {
    if (shape === 'circle') return (x - 24) ** 2 + (y - 24) ** 2 < 400 ? 255 : 0;
    if (shape === 'holes') return x > 3 && x < 44 && y > 3 && y < 44 && !(x > 16 && x < 32 && y > 16 && y < 32) ? 255 : 0;
    if (shape === 'islands') return x >= 3 && x < 10 && y >= 3 && y < 10 || x >= 35 && x < 44 && y >= 35 && y < 44 ? 255 : 0;
    if (shape === 'diagonal contacts') return x === y ? 255 : 0;
    return x < 10 || y > 40 ? 255 : 0;
  });
  const result = traceAlpha(image, { ...DEFAULT_TRACE_OPTIONS, padding: 0 });
  if (shape === 'islands') { expect(result.islands).toBe(2); expect(result.enclosing).toBe(true); }
  expect(result.uvs.length / 2).toBeLessThanOrEqual(128); covers(image, result.uvs);
});

test('large-image sampling retains single-pixel features and the vertex budget', () => {
  const image = pixels(2049, 7, (x, y) => (x === 2 || x === 2048) && y === 3 ? 255 : 0);
  const result = traceAlpha(image, { ...DEFAULT_TRACE_OPTIONS, padding: 0, maxVertices: 4 });
  expect(result.uvs).toHaveLength(8); covers(image, result.uvs);
});

test('alpha cutoff excludes faint pixels and invalid or invisible input gives actionable errors', () => {
  const image = pixels(10, 10, (x, y) => x === 5 && y === 5 ? 200 : 3);
  expect(area(traceAlpha(image, { ...DEFAULT_TRACE_OPTIONS, padding: 0 }).uvs)).toBeCloseTo(.01);
  expect(() => traceAlpha(image, { ...DEFAULT_TRACE_OPTIONS, threshold: 201 })).toThrow(/No visible pixels/);
  expect(() => traceAlpha(image, { ...DEFAULT_TRACE_OPTIONS, threshold: NaN })).toThrow(/Invalid trace/);
  expect(() => traceAlpha({ ...image, data: new Uint8Array(0) })).toThrow(/RGBA/);
  expect(() => traceAlpha(pixels(10, 10, () => 0))).toThrow(/No visible pixels/);
});

test('UV outline preserves transformed attachment geometry and guards weights/deform', () => {
  const doc = heroDoc(), skin = doc.skins[0].id, slot = doc.slots[0].id;
  const attachment = doc.skins[0].entries[0].attachment;
  if (attachment.type !== 'region') throw new Error('Expected region');
  attachment.x = 13; attachment.y = -7; attachment.rotation = 37; attachment.scaleX = 2; attachment.scaleY = .5;
  const meshDoc = convertRegionToMesh(doc, skin, slot, 'a'), before = structuredClone(meshDoc);
  const old = meshDoc.skins[0].entries[0].attachment as MeshAttachment;
  const uvs = [.2, .2, .8, .2, .8, .8, .2, .8];
  const result = replaceMeshUvHull(meshDoc, skin, slot, 'a', uvs), mesh = result.skins[0].entries[0].attachment as MeshAttachment;
  if (old.vertices.weighted || mesh.vertices.weighted) throw new Error('Expected unweighted');
  const xy = old.vertices.xy;
  mesh.vertices.xy.forEach((v, i) => {
    const index = Math.floor(i / 2), axis = i % 2, u = uvs[index * 2], w = uvs[index * 2 + 1];
    expect(v).toBeCloseTo(xy[6 + axis] + u * (xy[4 + axis] - xy[6 + axis]) + w * (xy[axis] - xy[6 + axis]), 8);
  });
  expect(mesh.uvs).toEqual(uvs); expect(mesh.triangles).toHaveLength(6); expect(meshDoc).toEqual(before);
  expect(() => replaceMeshUvHull(bindMeshToBone(meshDoc, skin, slot, 'a', doc.bones[0].id), skin, slot, 'a', uvs)).toThrow(/Unbind/);
  const animation = createAnimation('deformed'); animation.preserved.deform = { default: { a: { a: [{ vertices: [] }] } } };
  meshDoc.animations.push(animation);
  expect(() => replaceMeshUvHull(meshDoc, skin, slot, 'a', uvs)).toThrow(/deform/i);
});
