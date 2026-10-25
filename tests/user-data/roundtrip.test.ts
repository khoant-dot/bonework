import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { expectEquivalent, toComparable } from '../helpers/comparable';
import { findSpineJsonFiles } from '../helpers/find-skeletons';
import { comparePoses } from '../helpers/pose-compare';

const roots = (process.env.BONEWORK_USER_FIXTURES ?? '').split(';').filter(Boolean);
describe.skipIf(roots.length === 0)('round trip on real files', () => {
  const files = roots.length ? findSpineJsonFiles(roots) : [];
  test('finds the studio files', () => expect(files.length).toBeGreaterThanOrEqual(34));
  test.each(files)('%s', (file) => {
    const d1 = readSpineJson(readFileSync(file, 'utf8')).doc;
    const d2 = readSpineJson(writeSpineJson(d1)).doc;
    expectEquivalent(toComparable(d2), toComparable(d1));
    const diff = comparePoses(d1, d2);
    expect(diff.maxPos, diff.worst).toBeLessThanOrEqual(0.01);
    expect(diff.maxMatrix, diff.worst).toBeLessThanOrEqual(1e-4);
    expect(diff.drawOrderMismatches).toBe(0);
  });
});
