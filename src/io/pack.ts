/**
 * Texture packer: places (already trimmed) part images on atlas pages with the MaxRects algorithm,
 * Best Short Side Fit, no rotation. The result depends only on the set of items, never on the order
 * they are passed in, so repeated exports produce identical atlases.
 */

export interface PackItem { id: string; width: number; height: number }
export interface PackOptions { maxSize: number; padding: number; pot: boolean }
/** `x`/`y` are the top-left pixel of the image on its page. */
export interface PackedItem extends PackItem { x: number; y: number }
export interface PackedPage { width: number; height: number; items: PackedItem[] }

/** A rectangle in bin space: the bin is the page minus one `padding` on its right and bottom edges. */
interface Rect { x: number; y: number; w: number; h: number }
interface Bin { free: Rect[]; items: PackedItem[] }

/**
 * Packs `items` into as few pages as the greedy strategy finds, each at most `maxSize` x `maxSize`
 * (`pot` rounds the final page size up to a power of two, which can exceed `maxSize` when `maxSize`
 * is not itself a power of two).
 *
 * Padding is applied between images and at the page edges: every page is a bin of
 * `(maxSize - padding)` squared, each image occupies `(width + padding) x (height + padding)` in it and
 * is drawn at its bin position shifted by `padding`. So an image sits `padding` pixels from the left
 * and top edges and the page ends `padding` pixels after the right-most and bottom-most image.
 *
 * Tries deterministic placement orders, then compacts each page independently. Throws when an image has no area or cannot fit even an empty page.
 */
export function packRects(items: PackItem[], opts: PackOptions): PackedPage[] {
  const { maxSize, padding, pot } = opts;
  const binSize = maxSize - padding;
  const sorted = [...items].sort((a, b) =>
    b.height - a.height || b.width - a.width || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  for (const it of sorted) {
    if (!(it.width > 0) || !(it.height > 0)) throw new Error(`Image '${it.id}' has zero size`);
    if (it.width + padding > binSize || it.height + padding > binSize)
      throw new Error(`Image '${it.id}' (${it.width}x${it.height}) does not fit in a ${maxSize}x${maxSize} page with padding ${padding}`);
  }

  if (!sorted.length) return [];
  // A large empty square steers short-side fit toward long strips. Keep the old
  // layout as a candidate, then try tighter bins at different aspect ratios.
  const orders = (list: PackItem[]) => [
    list,
    [...list].sort((a, b) => b.width * b.height - a.width * a.height),
    [...list].sort((a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height)),
    [...list].sort((a, b) => b.width - a.width),
  ];
  const layouts = orders(sorted).map(list => place(list, binSize, binSize, padding, pot));
  const area = (pages: PackedPage[]) => pages.reduce((sum, p) => sum + p.width * p.height, 0);
  layouts.sort((a, b) => a.length - b.length || area(a) - area(b));
  return layouts[0].map(page => {
    if (page.items.length < 2) return page;
    const list = page.items.map(({ id, width, height }) => ({ id, width, height }))
      .sort((a,b) => b.height - a.height || b.width - a.width || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const minWidth = Math.max(...list.map(it => it.width)) + padding;
    const minHeight = Math.max(...list.map(it => it.height)) + padding;
    const pixels = list.reduce((sum, it) => sum + (it.width + padding) * (it.height + padding), 0);
    const widths = new Set([minWidth, binSize, Math.ceil(pixels / minHeight)]);
    for (const ratio of [0.5, 0.67, 0.8, 1, 1.15, 1.33, 1.5, 2]) {
      widths.add(Math.ceil(Math.sqrt(pixels * ratio)));
    }
    // Include exact edge alignments and power-of-two transitions.
    let row = 0;
    for (const it of list.slice(0, 12)) {
      row += it.width + padding;
      widths.add(row);
    }
    for (let n = 1; n <= maxSize; n *= 2) widths.add(n - padding);
    let best = page;
    const variants = orders(list);
    const candidates = [...widths].filter(w => w >= minWidth && w <= binSize && w * binSize >= pixels)
      .sort((a,b) => Math.abs(a - Math.sqrt(pixels)) - Math.abs(b - Math.sqrt(pixels)));
    // Bound the search on large sheets, where each MaxRects pass is more expensive.
    const limit = list.length > 500 ? 2 : list.length > 150 ? 6 : candidates.length;
    for (const w of candidates.slice(0, limit)) {
      for (const order of variants) {
        const [trial] = place(order, w, binSize, padding, pot, true);
        if (!trial) continue;
        const diff = trial.width * trial.height - best.width * best.height;
        if (diff < 0 || (diff === 0 && Math.max(trial.width, trial.height) < Math.max(best.width, best.height))) best = trial;
      }
    }
    return best;
  });
}

function place(sorted: PackItem[], widthLimit: number, heightLimit: number, padding: number, pot: boolean, single = false): PackedPage[] {
  const bins: Bin[] = [];
  for (const it of sorted) {
    const w = it.width + padding;
    const h = it.height + padding;
    let bin: Bin | undefined;
    let slot: { x: number; y: number } | null = null;
    for (const open of bins) {
      slot = findSlot(open, w, h);
      if (slot) { bin = open; break; }
    }
    if (!bin || !slot) {
      if (single && bins.length) return [];
      bin = { free: [{ x: 0, y: 0, w: widthLimit, h: heightLimit }], items: [] };
      bins.push(bin);
      slot = findSlot(bin, w, h)!;
    }
    placeRect(bin, { x: slot.x, y: slot.y, w, h });
    bin.items.push({ id: it.id, width: it.width, height: it.height, x: slot.x + padding, y: slot.y + padding });
  }

  return bins.map(bin => {
    let width = 0;
    let height = 0;
    for (const it of bin.items) {
      width = Math.max(width, it.x + it.width);
      height = Math.max(height, it.y + it.height);
    }
    width += padding;
    height += padding;
    return { width: pot ? nextPowerOfTwo(width) : width, height: pot ? nextPowerOfTwo(height) : height, items: bin.items };
  });
}

/**
 * Best Short Side Fit: the free rectangle that leaves the smallest leftover on its shorter side, then the
 * smaller leftover on its longer side, then the smaller y, then the smaller x. Returns the top-left
 * corner of that rectangle, or null when nothing is big enough.
 */
function findSlot(bin: Bin, w: number, h: number): { x: number; y: number } | null {
  let best: Rect | null = null;
  let bestShort = Infinity;
  let bestLong = Infinity;
  for (const f of bin.free) {
    if (f.w < w || f.h < h) continue;
    const dw = f.w - w;
    const dh = f.h - h;
    const short = Math.min(dw, dh);
    const long = Math.max(dw, dh);
    if (best === null || short < bestShort
      || (short === bestShort && (long < bestLong
        || (long === bestLong && (f.y < best.y || (f.y === best.y && f.x < best.x)))))) {
      best = f; bestShort = short; bestLong = long;
    }
  }
  return best && { x: best.x, y: best.y };
}

/** Cuts `used` out of every free rectangle it overlaps, then drops free rectangles covered by another. */
function placeRect(bin: Bin, used: Rect): void {
  const next: Rect[] = [];
  for (const f of bin.free) {
    if (used.x >= f.x + f.w || used.x + used.w <= f.x || used.y >= f.y + f.h || used.y + used.h <= f.y) {
      next.push(f);
      continue;
    }
    // Up to four leftovers: above, below, left of and right of `used`, each spanning the whole free rect.
    if (used.y > f.y) next.push({ x: f.x, y: f.y, w: f.w, h: used.y - f.y });
    if (used.y + used.h < f.y + f.h) next.push({ x: f.x, y: used.y + used.h, w: f.w, h: f.y + f.h - (used.y + used.h) });
    if (used.x > f.x) next.push({ x: f.x, y: f.y, w: used.x - f.x, h: f.h });
    if (used.x + used.w < f.x + f.w) next.push({ x: used.x + used.w, y: f.y, w: f.x + f.w - (used.x + used.w), h: f.h });
  }
  bin.free = pruneContained(next);
}

function contains(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y
    && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

/** Removes every rectangle inside another one; of two identical rectangles the earlier one stays. */
function pruneContained(rects: Rect[]): Rect[] {
  return rects.filter((r, i) => !rects.some((o, j) => j !== i && contains(o, r) && (j < i || !contains(r, o))));
}

function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}
