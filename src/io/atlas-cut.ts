/**
 * Cuts atlas regions back into the original (untrimmed) part images, so the importer can rebuild an
 * `images/` folder from a studio's old atlas.
 */
import type { AtlasPage, AtlasRegion } from './atlas';
import { blitImage, createImage, cropImage, isDefinitelyStraight, rotateCW, unpremultiply, type RgbaImage } from './image';

/**
 * Rebuilds one region as an `origWidth` x `origHeight` image, transparent outside the trimmed area.
 * A rotated region occupies `height` x `width` pixels on the page, stored rotated 90 degrees
 * counter-clockwise, so it is cropped that way and rotated back clockwise. `offsetY` counts from the
 * bottom of the original, so the region's top edge sits at `origHeight - offsetY - height`.
 * Pixels stay in the form they have on the page (premultiplied or straight).
 */
export function cutAtlasRegion(page: RgbaImage, region: AtlasRegion): RgbaImage {
  const part = region.rotate
    ? rotateCW(cropImage(page, region.x, region.y, region.height, region.width))
    : cropImage(page, region.x, region.y, region.width, region.height);
  const out = createImage(region.origWidth, region.origHeight);
  blitImage(out, part, region.offsetX, region.origHeight - region.offsetY - region.height);
  return out;
}

export interface CutResult { images: Map<string, RgbaImage>; warnings: string[] }

/**
 * Cuts every region of every page into a straight-alpha image keyed by region name; when a name repeats
 * the first region wins. With `premultiplied`, page pixels are un-premultiplied, unless the page holds a
 * pixel that cannot be premultiplied, in which case it is taken as straight alpha with a warning.
 * Pages without an image are skipped with a warning.
 */
export function cutAtlas(pages: Array<{ page: AtlasPage; image: RgbaImage | null }>, premultiplied: boolean): CutResult {
  const images = new Map<string, RgbaImage>();
  const warnings: string[] = [];
  for (const { page, image } of pages) {
    if (image === null) {
      warnings.push(`Atlas page '${page.name}' is missing; its ${page.regions.length} images were not imported.`);
      continue;
    }
    let unpremultiplyCuts = premultiplied;
    if (premultiplied && isDefinitelyStraight(image)) {
      warnings.push(`Atlas page '${page.name}' is not premultiplied; imported as straight alpha.`);
      unpremultiplyCuts = false;
    }
    for (const region of page.regions) {
      if (images.has(region.name)) continue;
      const cut = cutAtlasRegion(image, region);
      images.set(region.name, unpremultiplyCuts ? unpremultiply(cut) : cut);
    }
  }
  return { images, warnings };
}
