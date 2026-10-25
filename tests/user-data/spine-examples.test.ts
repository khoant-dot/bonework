import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parseAtlas } from '../../src/io/atlas';
import { cutAtlas } from '../../src/io/atlas-cut';
import { premultiply, type RgbaImage } from '../../src/io/image';
import { decodePng } from '../../src/io/png';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { expectEquivalent, toComparable } from '../helpers/comparable';
import { comparePoses } from '../helpers/pose-compare';

const examples = process.env.BONEWORK_SPINE_EXAMPLES ?? '';
const goblins = `${examples.replace(/[\\/]+$/, '')}/goblins`;
const png = (path: string) => decodePng(new Uint8Array(readFileSync(path)));

/** Cuts every region of `<atlas>` (one page, next to it) and returns them by region name. */
function cut(atlasFile: string, premultiplied: boolean): Map<string, RgbaImage> {
  const pages = parseAtlas(readFileSync(`${goblins}/export/${atlasFile}`, 'utf8'));
  const result = cutAtlas(pages.map(page => ({ page, image: png(`${goblins}/export/${page.name}`) })), premultiplied);
  expect(result.warnings).toEqual([]);
  return result.images;
}

/** The largest difference of any channel of any pixel; Infinity when the sizes differ. */
function maxChannelDiff(a: RgbaImage, b: RgbaImage): number {
  if (a.width !== b.width || a.height !== b.height) return Infinity;
  let max = 0;
  for (let i = 0; i < a.data.length; i++) max = Math.max(max, Math.abs(a.data[i] - b.data[i]));
  return max;
}

describe.skipIf(!examples)('Spine examples', () => {
  test('goblins.atlas cuts back to the original images exactly', () => {
    const images = cut('goblins.atlas', false);
    expect(images.size).toBeGreaterThan(0);
    for (const [name, image] of images) {
      const original = png(`${goblins}/images/${name}.png`);
      expect({ name, size: [image.width, image.height] }).toEqual({ name, size: [original.width, original.height] });
      expect({ name, same: Buffer.from(image.data).equals(Buffer.from(original.data)) }).toEqual({ name, same: true });
    }
  });

  test('goblins-pma.atlas cuts back within 1 per channel once premultiplied', () => {
    const images = cut('goblins-pma.atlas', true);
    expect(images.size).toBeGreaterThan(0);
    for (const [name, image] of images) {
      const original = png(`${goblins}/images/${name}.png`);
      expect(maxChannelDiff(premultiply(image), premultiply(original)), name).toBeLessThanOrEqual(1);
    }
  });

  test('goblins-pro.json round-trips', () => {
    const d1 = readSpineJson(readFileSync(`${goblins}/export/goblins-pro.json`, 'utf8')).doc;
    const d2 = readSpineJson(writeSpineJson(d1)).doc;
    expectEquivalent(toComparable(d2), toComparable(d1));
    const diff = comparePoses(d1, d2);
    expect(diff.maxPos, diff.worst).toBeLessThanOrEqual(0.01);
    expect(diff.maxMatrix, diff.worst).toBeLessThanOrEqual(1e-4);
    expect(diff.drawOrderMismatches).toBe(0);
  });
});
