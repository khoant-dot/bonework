/** Conservative alpha tracing: preserve every pixel above the chosen cutoff. */
export interface TraceImage { width: number; height: number; data: Uint8Array }
export interface TraceOptions { threshold: number; tolerance: number; padding: number; maxVertices: number }
export const DEFAULT_TRACE_OPTIONS: TraceOptions = { threshold: 8, tolerance: 2, padding: 2, maxVertices: 128 };
export interface TraceResult { uvs: number[]; islands: number; enclosing: boolean }
type Point = [number, number];
const cross = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function hull(points: Point[]): Point[] {
  const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const unique = sorted.filter((p, i) => !i || p[0] !== sorted[i - 1][0] || p[1] !== sorted[i - 1][1]);
  const half = (values: Point[]) => { const result: Point[] = []; for (const p of values) {
    while (result.length >= 2 && cross(result[result.length - 2], result[result.length - 1], p) <= 0) result.pop(); result.push(p);
  } return result.slice(0, -1); };
  return [...half(unique), ...half(unique.slice().reverse())];
}
function distanceSq(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
  return (p[0] - a[0] - t * dx) ** 2 + (p[1] - a[1] - t * dy) ** 2;
}
function simplifyOpen(points: Point[], tolerance: number): Point[] {
  const kept = new Set([0, points.length - 1]), stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!; let at = -1, max = tolerance * tolerance;
    for (let i = a + 1; i < b; i++) { const d = distanceSq(points[i], points[a], points[b]); if (d > max) { max = d; at = i; } }
    if (at >= 0) { kept.add(at); stack.push([a, at], [at, b]); }
  }
  return [...kept].sort((a, b) => a - b).map(i => points[i]);
}
function simplify(points: Point[], tolerance: number): Point[] {
  let split = 1, farthest = 0;
  for (let i = 1; i < points.length; i++) { const d = distanceSq(points[i], points[0], points[0]); if (d > farthest) { farthest = d; split = i; } }
  return [...simplifyOpen(points.slice(0, split + 1), tolerance).slice(0, -1),
    ...simplifyOpen([...points.slice(split), points[0]], tolerance).slice(0, -1)];
}
function contains(poly: Point[], p: Point): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i];
    if (distanceSq(p, a, b) < 1e-12) return true;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
function simple(poly: Point[]): boolean {
  for (let a = 0; a < poly.length; a++) for (let b = a + 2; b < poly.length; b++) {
    if (a === 0 && b === poly.length - 1) continue;
    const p = poly[a], q = poly[(a + 1) % poly.length], r = poly[b], s = poly[(b + 1) % poly.length];
    if (cross(p, q, r) * cross(p, q, s) <= 0 && cross(r, s, p) * cross(r, s, q) <= 0
      && Math.max(p[0], q[0]) >= Math.min(r[0], s[0]) && Math.max(r[0], s[0]) >= Math.min(p[0], q[0])
      && Math.max(p[1], q[1]) >= Math.min(r[1], s[1]) && Math.max(r[1], s[1]) >= Math.min(p[1], q[1])) return false;
  }
  return true;
}
/** Square dilation in two linear passes, bounded to the original image. */
function dilate(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  if (!radius) return mask;
  const horizontal = new Uint8Array(mask.length), out = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    let sum = 0; for (let x = 0; x < Math.min(w, radius); x++) sum += mask[y * w + x];
    for (let x = 0; x < w; x++) { if (x + radius < w) sum += mask[y * w + x + radius]; if (x - radius - 1 >= 0) sum -= mask[y * w + x - radius - 1]; horizontal[y * w + x] = sum ? 1 : 0; }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0; for (let y = 0; y < Math.min(h, radius); y++) sum += horizontal[y * w + x];
    for (let y = 0; y < h; y++) { if (y + radius < h) sum += horizontal[(y + radius) * w + x]; if (y - radius - 1 >= 0) sum -= horizontal[(y - radius - 1) * w + x]; out[y * w + x] = sum ? 1 : 0; }
  }
  return out;
}

export function traceAlpha(image: TraceImage, options: TraceOptions = DEFAULT_TRACE_OPTIONS): TraceResult {
  const { width, height, data } = image, { threshold, tolerance, padding, maxVertices } = options;
  if (![width, height].every(n => Number.isInteger(n) && n > 0) || data.length !== width * height * 4 || width * height > 64000000) throw new Error('Trace needs an RGBA image up to 64 million pixels.');
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 255 || !Number.isFinite(tolerance) || tolerance < 0 || tolerance > 32
    || !Number.isInteger(padding) || padding < 0 || padding > 32 || !Number.isInteger(maxVertices) || maxVertices < 4 || maxVertices > 512) throw new Error('Invalid trace settings.');
  // Every occupied source pixel contributes, even when downsampling a large image.
  const step = Math.max(1, Math.ceil(Math.max(width, height) / 512)), w = Math.ceil(width / step), h = Math.ceil(height / step);
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] >= threshold) mask[Math.floor(y / step) * w + Math.floor(x / step)] = 1;
  const point = (x: number, y: number): Point => [Math.min(width, x * step), Math.min(height, y * step)];
  const at = (m: Uint8Array, x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h ? m[y * w + x] : 0;
  const boundary: Point[] = [], envelope: Point[] = [];
  for (let y = 0; y < h; y++) {
    let first = -1, last = -1;
    for (let x = 0; x < w; x++) if (mask[y * w + x]) {
      if (first < 0) first = x; last = x;
      if (!at(mask, x - 1, y) || !at(mask, x + 1, y) || !at(mask, x, y - 1) || !at(mask, x, y + 1)) {
        if (boundary.length < 40000) boundary.push(point(x, y), point(x + 1, y), point(x + 1, y + 1), point(x, y + 1));
      }
    }
    if (first >= 0) envelope.push(point(first, y), point(last + 1, y), point(last + 1, y + 1), point(first, y + 1));
  }
  if (!envelope.length) throw new Error('No visible pixels above the alpha cutoff. Lower Alpha cutoff.');
  const padded = dilate(mask, w, h, Math.ceil(padding / step));
  type Edge = { from: number; to: number; direction: number; used?: boolean };
  const edges: Edge[] = [], starts = new Map<number, number[]>(), loops: Point[][] = [];
  const add = (x: number, y: number, nx: number, ny: number, direction: number) => {
    const from = y * (w + 1) + x, to = ny * (w + 1) + nx;
    const list = starts.get(from) ?? []; list.push(edges.length); starts.set(from, list); edges.push({ from, to, direction });
  };
  for (let y = 0; y < h && edges.length < 40000; y++) for (let x = 0; x < w; x++) if (padded[y * w + x]) {
    if (!at(padded, x, y - 1)) add(x, y, x + 1, y, 0);
    if (!at(padded, x + 1, y)) add(x + 1, y, x + 1, y + 1, 1);
    if (!at(padded, x, y + 1)) add(x + 1, y + 1, x, y + 1, 2);
    if (!at(padded, x - 1, y)) add(x, y + 1, x, y, 3);
  }
  const complex = edges.length >= 40000 || boundary.length >= 40000;
  if (!complex) for (const edge of edges) {
    if (edge.used) continue;
    const loop: Point[] = []; let current = edge;
    while (!current.used) {
      current.used = true; loop.push(point(current.from % (w + 1), Math.floor(current.from / (w + 1))));
      if (current.to === edge.from) break;
      const choices = (starts.get(current.to) ?? []).map(i => edges[i]).filter(e => !e.used);
      const priority = (e: Edge) => [1, 0, 3, 2].indexOf((e.direction - current.direction + 4) % 4);
      choices.sort((a, b) => priority(a) - priority(b));
      if (!choices.length) break; current = choices[0];
    }
    const area = loop.reduce((sum, p, i) => { const q = loop[(i + 1) % loop.length]; return sum + p[0] * q[1] - q[0] * p[1]; }, 0);
    if (area > 0) loops.push(loop); // Transparent holes stay transparent via the image.
  }
  let poly: Point[] = [], enclosing = complex || loops.length !== 1;
  if (!enclosing) {
    // A small margin allows simplification without clipping the actual silhouette.
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = simplify(loops[0], tolerance / 2 ** attempt);
      if (candidate.length >= 3 && candidate.length <= maxVertices && simple(candidate) && boundary.every(p => contains(candidate, p))) { poly = candidate; break; }
    }
    if (!poly.length) enclosing = true;
  }
  if (enclosing) poly = hull(envelope);
  if (poly.length > maxVertices) {
    const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
    poly = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  }
  return { uvs: poly.flatMap(([x, y]) => [x / width, y / height]), islands: complex ? 0 : loops.length, enclosing };
}
