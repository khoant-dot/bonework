/**
 * Exports a skeleton as the file set spine-unity 3.8 loads: `<name>.json`, `<name>.atlas.txt` and the atlas pages
 * `<name>.png`, `<name>2.png`, ... Pure data in, pure data out: images come from a callback and the files are
 * returned, so the CLI and the editor decide where they go.
 */
import { imageNameOf, type Attachment, type SkeletonDoc } from '../core/model';
import { withoutNotExported } from '../core/spine-project-data';
import { writeAtlas, type AtlasPage, type AtlasRegion } from './atlas';
import { blitImage, createImage, cropImage, premultiply, resizeImage, trimBounds, type Rect, type RgbaImage } from './image';
import { packRects, type PackedPage } from './pack';
import { decodePng, encodePng } from './png';
import { scaleDoc } from './scale';
import { writeSpineJson } from './spine-json/write';
import { validateForExport } from './validate';

export interface ExportSettings {
  name: string;
  scale: number;
  padding: number;
  maxSize: number;
  pot: boolean;
  pma: boolean;
  trim: boolean;
  atlasExtension: '.atlas.txt' | '.atlas';
  prettyPrint?: boolean;
  nonessential?: boolean;
  unityGuide?: boolean;
}

export const DEFAULT_EXPORT_SETTINGS: Omit<ExportSettings, 'name'> = {
  scale: 1, padding: 2, maxSize: 2048, pot: false, pma: true, trim: true, atlasExtension: '.atlas.txt',
  prettyPrint: false, nonessential: true, unityGuide: false,
};

/** Decodes every PNG. An image that cannot be read is named in `errors`, in the order given, so that one bad file does not hide the others. */
export function decodeImages(images: Iterable<[string, Uint8Array]>): { decoded: Map<string, RgbaImage>; errors: string[] } {
  const decoded = new Map<string, RgbaImage>();
  const errors: string[] = [];
  for (const [name, png] of images) {
    try {
      decoded.set(name, decodePng(png));
    } catch (e) {
      errors.push(`Image '${name}' could not be read: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { decoded, errors };
}

export interface ExportFile { path: string; data: Uint8Array | string }
/** `files` is the JSON, the atlas, then the pages in order. */
export interface ExportResult { files: ExportFile[]; warnings: string[] }

/** What stopped an export: bad settings, a skeleton that cannot be exported, or an image that does not fit a page. */
export class ExportValidationError extends Error {
  constructor(readonly errors: string[]) {
    super(errors.join('\n'));
    this.name = 'ExportValidationError';
  }
}

function isPowerOfTwo(n: number): boolean {
  let p = 1;
  while (p < n) p *= 2;
  return p === n;
}

/** The problems with `s`, all of them. A page size that is not a whole number is reported once, not also as "not a power of two". */
export function exportSettingsErrors(s: Omit<ExportSettings, 'name'>): string[] {
  const errors: string[] = [];
  if (!Number.isFinite(s.scale) || s.scale <= 0) errors.push('Scale must be a positive number.');
  if (!Number.isInteger(s.padding) || s.padding < 0) errors.push('Padding must be a whole number of 0 or more.');
  if (!Number.isInteger(s.maxSize) || s.maxSize <= 0) errors.push('Max page size must be a whole number greater than 0.');
  else if (s.pot && !isPowerOfTwo(s.maxSize)) errors.push(`Max page size ${s.maxSize} must be a power of two when power-of-two pages are on.`);
  return errors;
}

/** A mesh or a kept linkedmesh: its UVs refer to the whole image, so the image must not be trimmed. */
function isMeshLike(att: Attachment): boolean {
  return att.type === 'mesh' || (att.type === 'preserved' && att.spineType === 'linkedmesh');
}

/** One image ready for packing: `pixels` is the `trim` window of an image that is `origWidth` x `origHeight` (after scaling). */
interface Part { name: string; origWidth: number; origHeight: number; trim: Rect; pixels: RgbaImage }

function prepare(name: string, source: RgbaImage, settings: ExportSettings, meshImage: boolean): Part {
  const img = settings.scale === 1 ? source : resizeImage(source, settings.scale);
  let trim: Rect = { x: 0, y: 0, width: img.width, height: img.height };
  // A fully transparent image keeps a single pixel, because a region cannot be empty.
  if (settings.trim && !meshImage) trim = trimBounds(img) ?? { x: 0, y: 0, width: 1, height: 1 };
  return { name, origWidth: img.width, origHeight: img.height, trim, pixels: cropImage(img, trim.x, trim.y, trim.width, trim.height) };
}

function pack(parts: Part[], settings: ExportSettings): PackedPage[] {
  const items = parts.map(p => ({ id: p.name, width: p.trim.width, height: p.trim.height }));
  try {
    return packRects(items, { maxSize: settings.maxSize, padding: settings.padding, pot: settings.pot });
  } catch (e) {
    throw new ExportValidationError([e instanceof Error ? e.message : String(e)]);
  }
}

/**
 * Builds the files for `source` at `settings`, without what has Export switched off in its Spine project.
 * Every distinct image the skeleton draws is loaded once through
 * `loadImage` (null when it is not there) and packed once, however many attachments and skins share it.
 * `offset` of a region counts from the bottom-left of the untrimmed image, as in Spine's own atlases.
 *
 * Throws ExportValidationError for invalid settings (before anything is loaded), for the errors of
 * `validateForExport` (a missing image among them) and for an image that cannot fit a page.
 * The warnings of `validateForExport` are returned in `warnings`.
 */
export async function exportSkeleton(
  source: SkeletonDoc,
  loadImage: (name: string) => Promise<Uint8Array | null>,
  settings: ExportSettings,
): Promise<ExportResult> {
  const problems = exportSettingsErrors(settings);
  if (problems.length > 0) throw new ExportValidationError(problems);
  // What has Export switched off in the Spine project stays out of the JSON and the atlas, as in Spine's own export.
  const doc = withoutNotExported(source);

  const names = new Set<string>();
  const meshImages = new Set<string>();
  for (const skin of doc.skins) {
    for (const { key, attachment } of skin.entries) {
      const image = imageNameOf(key, attachment);
      if (image === null) continue;
      names.add(image);
      if (isMeshLike(attachment)) meshImages.add(image);
    }
  }

  const order = [...names];
  const bytes = await Promise.all(order.map(name => loadImage(name)));
  const loaded = new Map<string, Uint8Array>();
  order.forEach((name, i) => { const b = bytes[i]; if (b) loaded.set(name, b); });

  const { errors, warnings } = validateForExport(doc, { has: name => loaded.has(name) }, { scale: settings.scale });
  if (errors.length > 0) throw new ExportValidationError(errors);

  const { decoded, errors: unreadable } = decodeImages(loaded);
  if (unreadable.length > 0) throw new ExportValidationError(unreadable);

  const parts = [...decoded].map(([name, pixels]) => prepare(name, pixels, settings, meshImages.has(name)));
  const byName = new Map(parts.map(p => [p.name, p]));

  const atlasPages: AtlasPage[] = [];
  const pageFiles: ExportFile[] = [];
  pack(parts, settings).forEach((page, i) => {
    const file = `${settings.name}${i === 0 ? '' : i + 1}.png`;
    let canvas = createImage(page.width, page.height);
    const regions: AtlasRegion[] = [];
    for (const item of page.items) {
      const part = byName.get(item.id)!;
      blitImage(canvas, part.pixels, item.x, item.y);
      // Extrude within each half of the shared padding: bilinear sampling sees the
      // edge color, never transparent black or a neighboring sprite. UVs stay unchanged.
      const border = Math.floor(settings.padding / 2), source = part.pixels;
      for (let y = -border; y < source.height + border; y++) for (let x = -border; x < source.width + border; x++) {
        if (x >= 0 && x < source.width && y >= 0 && y < source.height) continue;
        const sx = Math.max(0, Math.min(source.width - 1, x)), sy = Math.max(0, Math.min(source.height - 1, y));
        const from = (sy * source.width + sx) * 4, to = ((item.y + y) * canvas.width + item.x + x) * 4;
        canvas.data.set(source.data.subarray(from, from + 4), to);
      }
      regions.push({
        name: part.name, rotate: false, x: item.x, y: item.y, width: part.trim.width, height: part.trim.height,
        origWidth: part.origWidth, origHeight: part.origHeight,
        offsetX: part.trim.x, offsetY: part.origHeight - (part.trim.y + part.trim.height), index: -1,
      });
    }
    if (settings.pma) canvas = premultiply(canvas);
    atlasPages.push({ name: file, width: page.width, height: page.height, format: 'RGBA8888', minFilter: 'Linear', magFilter: 'Linear', repeat: 'none', regions });
    pageFiles.push({ path: file, data: encodePng(canvas) });
  });

  const files: ExportFile[] = [
    { path: `${settings.name}.json`, data: writeSpineJson(scaleDoc(doc, settings.scale), {
      prettyPrint: settings.prettyPrint, nonessential: settings.nonessential, atlasPremultiplied: settings.pma,
    }) },
    { path: `${settings.name}${settings.atlasExtension}`, data: writeAtlas(atlasPages) },
    ...pageFiles,
  ];
  if (settings.unityGuide) files.push({ path: `${settings.name}-unity-import.txt`, data: unityImportGuide(settings, pageFiles.map(p => p.path)) });
  return { files, warnings };
}

function unityImportGuide(s: ExportSettings, pages: string[]): string {
  return [
    `Bonework - ${s.name} - Unity import`,
    '',
    'Target: spine-unity 3.8 (Spine JSON 3.8.99). Use the matching runtime branch; 4.x is not interchangeable.',
    `Import together into one Assets folder: ${s.name}.json, ${s.name}${s.atlasExtension}, ${pages.join(', ')}.`,
    ...(s.atlasExtension === '.atlas' ? ['Rename the atlas extension to .atlas.txt for the Unity importer.'] : []),
    'Allow spine-unity to create the AtlasAsset, materials and SkeletonDataAsset. Use SkeletonAnimation or SkeletonGraphic.',
    `Texture pixels: ${s.pma ? 'premultiplied alpha (PMA)' : 'straight alpha'}.`,
    'For an initial fidelity check: disable compression and mip maps, use bilinear filtering, and avoid downscaling atlas pages.',
    ...(s.pma ? [
      'PMA: use Spine/Skeleton (PMA blending), disable Straight Alpha Texture on the material.',
      'Spine 3.8 PMA textures require Gamma color space. For Linear projects, export Straight alpha instead.',
      'Disable Alpha Is Transparency on PNG textures. Use the spine-unity 3.8 recommended PMA texture/color-space settings.',
    ] : [
      'Straight alpha: use Spine/Skeleton and enable Straight Alpha Texture on the material; enable Alpha Is Transparency on PNG textures.',
      'Straight alpha supports both Linear and Gamma projects. Select the StraightAlphaTexturePreset in Spine Preferences before importing, or configure the texture and material manually.',
      'For SkeletonGraphic use the matching spine-unity 3.8 UI material and alpha settings.',
    ]),
    `Export scale: ${s.scale}. SkeletonDataAsset import scale is a separate conversion (commonly 0.01 pixels to Unity units).`,
    'If animation size differs, check both scales instead of re-exporting blindly.',
    'Bonework stores alpha metadata in skeleton.bonework for re-import. Spine runtimes ignore this field.',
    '',
    'Docs: https://esotericsoftware.com/spine-unity',
    'Runtime 3.8: https://github.com/EsotericSoftware/spine-runtimes/tree/3.8/spine-unity',
    '',
  ].join('\n');
}
