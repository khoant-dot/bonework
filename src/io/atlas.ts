/**
 * Spine 3.x text atlas: parser and writer.
 *
 * Layout of a page: a blank line, the page file name, then unindented page fields (size, format, filter,
 * repeat). Each region is its name on an unindented line followed by indented `key: value` fields.
 * `offset` counts from the bottom-left of the original image and a `rotate: true` region is stored
 * rotated 90 degrees counter-clockwise on the page (see atlas-cut.ts).
 */

export interface AtlasRegion {
  name: string;
  rotate: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  origWidth: number;
  origHeight: number;
  offsetX: number;
  offsetY: number;
  index: number;
}

export interface AtlasPage {
  name: string;
  width: number;
  height: number;
  format: string;
  minFilter: string;
  magFilter: string;
  repeat: string;
  regions: AtlasRegion[];
}

/** A region while its fields are still being read; xy and size have no sensible default so they stay optional. */
interface PendingRegion {
  name: string;
  line: number;
  rotate: boolean;
  xy?: [number, number];
  size?: [number, number];
  orig?: [number, number];
  offset: [number, number];
  index: number;
}

function pair(value: string, key: string, line: number): [number, number] {
  const parts = value.split(',').map(s => s.trim());
  const nums = parts.map(Number);
  if (parts.length !== 2 || parts.some(s => s === '') || !nums.every(Number.isFinite)) {
    throw new Error(`Invalid atlas: line ${line}: '${key}' must be two numbers, got '${value}'`);
  }
  return [nums[0], nums[1]];
}

function integer(value: string, key: string, line: number): number {
  const num = Number(value);
  if (value === '' || !Number.isFinite(num)) throw new Error(`Invalid atlas: line ${line}: '${key}' must be a number, got '${value}'`);
  return num;
}

function toRegion(p: PendingRegion): AtlasRegion {
  if (!p.xy) throw new Error(`Invalid atlas: line ${p.line}: region '${p.name}' has no 'xy'`);
  if (!p.size) throw new Error(`Invalid atlas: line ${p.line}: region '${p.name}' has no 'size'`);
  const [origWidth, origHeight] = p.orig ?? p.size;
  return {
    name: p.name,
    rotate: p.rotate,
    x: p.xy[0],
    y: p.xy[1],
    width: p.size[0],
    height: p.size[1],
    origWidth,
    origHeight,
    offsetX: p.offset[0],
    offsetY: p.offset[1],
    index: p.index,
  };
}

/**
 * Reads a text atlas into pages. Tolerates a BOM, CRLF and `Linear, Linear` filters, and ignores unknown
 * fields (`split`, `pad`, ...). Missing region fields default to orig = size, offset = 0,0 and index = -1.
 * A region without `xy` or `size` is an error.
 */
export function parseAtlas(text: string): AtlasPage[] {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const pages: AtlasPage[] = [];
  let page: AtlasPage | null = null;
  let region: PendingRegion | null = null;
  const finishRegion = (): void => {
    if (page !== null && region !== null) page.regions.push(toRegion(region));
    region = null;
  };

  const lines = text.split(/\r\n|\r|\n/);
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    const content = line.trim();
    const indented = /^\s/.test(line);
    if (content === '') {
      // A blank line closes the page; the next non-blank line names a new one.
      finishRegion();
      page = null;
      continue;
    }
    const colon = content.indexOf(':');
    if (colon < 0) {
      if (page === null) {
        page = { name: content, width: 0, height: 0, format: 'RGBA8888', minFilter: 'Nearest', magFilter: 'Nearest', repeat: 'none', regions: [] };
        pages.push(page);
      } else if (!indented) {
        finishRegion();
        region = { name: content, line: n + 1, rotate: false, offset: [0, 0], index: -1 };
      }
      continue;
    }
    if (page === null) continue;
    const key = content.slice(0, colon).trim();
    const value = content.slice(colon + 1).trim();
    if (region !== null && indented) {
      switch (key) {
        case 'rotate': region.rotate = value.toLowerCase() === 'true' || value === '90'; break;
        case 'xy': region.xy = pair(value, key, n + 1); break;
        case 'size': region.size = pair(value, key, n + 1); break;
        case 'orig': region.orig = pair(value, key, n + 1); break;
        case 'offset': region.offset = pair(value, key, n + 1); break;
        case 'index': region.index = integer(value, key, n + 1); break;
      }
    } else {
      switch (key) {
        case 'size': [page.width, page.height] = pair(value, key, n + 1); break;
        case 'format': page.format = value; break;
        case 'filter': {
          const parts = value.split(',').map(s => s.trim());
          page.minFilter = parts[0];
          page.magFilter = parts[1] ?? parts[0];
          break;
        }
        case 'repeat': page.repeat = value; break;
      }
    }
  }
  finishRegion();
  return pages;
}

/** Writes pages in the format Spine 3.x exports (and spine-unity loads). */
export function writeAtlas(pages: AtlasPage[]): string {
  const out: string[] = [];
  for (const page of pages) {
    out.push('', page.name, `size: ${page.width},${page.height}`, `format: ${page.format}`,
      `filter: ${page.minFilter},${page.magFilter}`, `repeat: ${page.repeat}`);
    for (const r of page.regions) {
      out.push(r.name, `  rotate: ${r.rotate}`, `  xy: ${r.x}, ${r.y}`, `  size: ${r.width}, ${r.height}`,
        `  orig: ${r.origWidth}, ${r.origHeight}`, `  offset: ${r.offsetX}, ${r.offsetY}`, `  index: ${r.index}`);
    }
  }
  return out.length === 0 ? '' : out.join('\n') + '\n';
}
