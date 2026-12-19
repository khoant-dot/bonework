import { afterEach, expect, test } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { readSpineJson } from '../../src/io/spine-json/read';
import { poseAt } from '../../src/core/animation';
import {
  importNativeSpine38Project,
  parseSpine38Buffer,
  UnsupportedNativeSpineError,
} from '../../src/main/spine-native-38';

// Synthetic 2-skeleton (alpha + beta) Spine 3.8.75 project created from heroDoc().
const SYNTHETIC_MULTI_SPINE_38_B64 =
  'tZVLU9NQFMfPCSkptOnDIo/SpgGUqcO0jFNn6LgQ6mNnBFTqwrhoJWqHtCmklR2DfI1u/Aaw8WP4IVywd+HGFZ5zQymlGfBFZu4/Jye3539vzv1N40f6kV7IF/NLXyS8CVGUQpgBCbFiNz98k3AI84scVnK1euW95R7KNCWMSZARdxznB80AGegKsAyzKMv7AEGWEX4cZQmxhFlUfhFhiWvY6XROJjg7yTLFkmSZRkxh1Wkcp0HDTBRhD049q87mT/IMXuFZ0v/cM5QK9+yGaZsLGPOKs3jFWbwNsUOYRcVPEQ1P6AJUeYkHFSkyhLKXC3g3BTEIIwuJUQ3pxych7xYmI54vQwB1mME5uNRyhaIwizp2wbEqBQcck2yo+RpWe4ZKFPEGKlzFa3Pd+XgsUTKBMmQxwuEYjtDCMEmx9BzjFOckXtAQovxgv9uG5ZVuG/jxQutViEAUYhDnh26N0neqcde3xMN7l5fgQxeg1ivkJtMRDOAwKjbSt0OQZHpLTQzw1rJBikZpqLR4dVzVIxTHaIzTmKAxCVOkyTWkDzQtNCU0LVQTmhGqC52BWfyKj+6bG66145pPnzxbLa+aj5237brVaLnmi62abbsmHV5r19nZMoW4zVrDKhRz9bbdqjVtK7dUeLVRdM1ao9luzeEtWsFtuzA/uAHI+uT24JTRqtU6RZSiAUKNayU05AeocQbo+rUA+vKvAD1PiyH4LPvT8voa8DQEnuv+hpu/i6chmt1PZwPLXTq3Md+FcxtdD05/sEqfr2aTS1zG5sE/sGmcY7PRx+Yb9d3/YDO/KKA67FK1Oz9o3aPKOE+V2LQMyh1uxtkl2kwb7M9GORvrz8U5l4Ax9P5PU5ieR9BoZPrn6Txvpj83yzlaM83GUC/9Cw==';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

async function makeTempDir(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'bonework-native38-test-'));
  roots.push(root);
  return root;
}

function writeKryoAscii(text: string): Buffer {
  const buf = Buffer.from(text, 'latin1');
  buf[buf.length - 1] |= 0x80;
  return buf;
}

test('imports a multi-skeleton Spine 3.8 .spine file natively without Spine CLI', async () => {
  const root = await makeTempDir();
  const spinePath = join(root, 'multiple.spine');
  await mkdir(join(root, 'Images'));
  await writeFile(spinePath, Buffer.from(SYNTHETIC_MULTI_SPINE_38_B64, 'base64'));

  const result = await importNativeSpine38Project(spinePath);
  expect(result.skeletons).toHaveLength(2);
  expect(result.skeletons.map(s => ({
    name: s.name,
    boneCount: s.boneCount,
    animationCount: s.animationCount,
  }))).toEqual([
    { name: 'alpha', boneCount: 2, animationCount: 1 },
    { name: 'beta', boneCount: 2, animationCount: 1 },
  ]);

  // Verify Bonework's Spine JSON reader and pose engine evaluate both skeletons cleanly
  for (const [idx, sk] of result.skeletons.entries()) {
    const parsed = readSpineJson(sk.json);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.doc.bones.map(b => b.name)).toEqual(['root', 'body']);
    expect(parsed.doc.animations).toHaveLength(1);
    expect(parsed.doc.animations[0].name).toBe(idx === 0 ? 'alpha-move' : 'beta-move');

    const p0 = poseAt(parsed.doc, parsed.doc.animations[0], 0);
    const p1 = poseAt(parsed.doc, parsed.doc.animations[0], 1);
    // Torso rotates by +45 degrees from t=0 to t=1 in both alpha-move and beta-move
    const angle0 = Math.atan2(p0.world[1].c, p0.world[1].a) * 180 / Math.PI;
    const angle1 = Math.atan2(p1.world[1].c, p1.world[1].a) * 180 / Math.PI;
    expect(Math.abs(((angle1 - angle0 + 540) % 360) - 180)).toBeCloseTo(45, 2);
  }
});

test('resolves case-insensitive Images/ directory next to the .spine file when recorded path is absent', async () => {
  const root = await makeTempDir();
  const spinePath = join(root, 'case-check.spine');
  const upperImages = join(root, 'Images');
  await mkdir(upperImages);
  await writeFile(spinePath, Buffer.from(SYNTHETIC_MULTI_SPINE_38_B64, 'base64'));

  const result = await importNativeSpine38Project(spinePath);
  const parsedJson = JSON.parse(result.skeletons[0].json);
  expect(parsedJson.skeleton.images).toBe(upperImages.replace(/\\/g, '/'));
});

test('throws UnsupportedNativeSpineError for non-DEFLATE or Spine 4.x headers so CLI fallback can run', async () => {
  const root = await makeTempDir();
  const invalidPath = join(root, 'corrupt.spine');
  await writeFile(invalidPath, 'not a deflate stream', 'utf8');
  await expect(importNativeSpine38Project(invalidPath)).rejects.toBeInstanceOf(UnsupportedNativeSpineError);

  const spine4Header = Buffer.concat([
    writeKryoAscii('\x110'),
    writeKryoAscii(' 0'),
    writeKryoAscii(' 4.2.36'),
    Buffer.from([0x01, 0x00]),
  ]);
  const spine4Compressed = deflateRawSync(spine4Header);
  expect(() => parseSpine38Buffer(spine4Compressed)).toThrow(UnsupportedNativeSpineError);
  expect(() => parseSpine38Buffer(spine4Compressed)).toThrow(/4\.2\.36/);
});

test('validates input path before reading', async () => {
  await expect(importNativeSpine38Project('relative.spine')).rejects.toThrow('absolute path');
  await expect(importNativeSpine38Project(resolve('wrong.json'))).rejects.toThrow('.spine');
});
