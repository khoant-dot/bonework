import { describe, expect, test } from 'vitest';
import { createNodeFs } from '../../src/cli/node-fs';
import { parseAtlas } from '../../src/io/atlas';
import { DEFAULT_EXPORT_SETTINGS, ExportValidationError, exportSkeleton } from '../../src/io/export';
import { loadSpineSkeleton } from '../../src/io/load-spine';
import { pngSize } from '../../src/io/png';
import { findSpineJsonFiles } from '../helpers/find-skeletons';

// Exports into memory only: the files are inspected and never written anywhere.
const roots = (process.env.BONEWORK_USER_FIXTURES ?? '').split(';').map(root => root.trim()).filter(Boolean);
describe.skipIf(roots.length === 0)('export of real files', () => {
  const files = roots.length ? findSpineJsonFiles(roots) : [];
  test('finds skeleton JSON in every configured fixture root', () => {
    for (const root of roots) expect(findSpineJsonFiles([root]).length, `No skeleton JSON found in ${root}`).toBeGreaterThan(0);
  });
  test.each(files)('%s', async (file) => {
    const loaded = await loadSpineSkeleton(createNodeFs(), file, { atlasPremultiplied: true });
    const loadImage = async (name: string) => loaded.images.get(name) ?? null;
    const settings = { ...DEFAULT_EXPORT_SETTINGS, name: loaded.name };
    if (loaded.missing.length === 0) {
      const result = await exportSkeleton(loaded.doc, loadImage, settings);
      const atlas = result.files[1];
      expect(atlas.path).toBe(`${loaded.name}.atlas.txt`);
      const regions = parseAtlas(atlas.data as string).flatMap(page => page.regions);
      expect(regions.map(r => r.name).sort()).toEqual([...loaded.images.keys()].sort());
      for (const region of regions) {
        const size = pngSize(loaded.images.get(region.name)!);
        expect({ name: region.name, width: region.origWidth, height: region.origHeight })
          .toEqual({ name: region.name, width: size.width, height: size.height });
      }
    } else {
      const error = await exportSkeleton(loaded.doc, loadImage, settings).then(() => null, (e: unknown) => e);
      expect(error).toBeInstanceOf(ExportValidationError);
      const errors = (error as ExportValidationError).errors;
      expect(errors.filter(e => !e.startsWith('Missing image '))).toEqual([]);
      const named = new Set(errors.map(e => /^Missing image '(.*)' \(attachment /.exec(e)?.[1]));
      expect([...named].sort()).toEqual(loaded.missing);
    }
  });
});
