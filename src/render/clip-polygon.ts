type Point = { x: number; y: number };
type Vertex = Point & { u: number; v: number };
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const EPS = 1e-9;

/** Decompose a simple polygon into triangles, in either winding order. */
export function triangulateClipPolygon(xy: ArrayLike<number>): Point[][] | null {
  const p: Point[] = [];
  for (let i = 0; i + 1 < xy.length; i += 2) {
    const next = { x: xy[i], y: xy[i + 1] }, last = p.at(-1);
    if (!last || Math.hypot(next.x - last.x, next.y - last.y) > EPS) p.push(next);
  }
  if (p.length > 1 && Math.hypot(p[0].x - p.at(-1)!.x, p[0].y - p.at(-1)!.y) <= EPS) p.pop();
  if (p.length < 3) return null;
  let area = 0;
  for (let i = 0; i < p.length; i++) area += p[i].x * p[(i + 1) % p.length].y - p[(i + 1) % p.length].x * p[i].y;
  if (Math.abs(area) <= EPS) return null;
  const sign = Math.sign(area), remaining = p.map((_, i) => i), result: Point[][] = [];
  while (remaining.length > 3) {
    let found = false;
    for (let i = 0; i < remaining.length; i++) {
      const a = p[remaining[(i + remaining.length - 1) % remaining.length]], b = p[remaining[i]], c = p[remaining[(i + 1) % remaining.length]];
      const turn = cross(a, b, c) * sign;
      if (Math.abs(turn) <= EPS) { remaining.splice(i, 1); found = true; break; }
      if (turn < 0) continue;
      if (remaining.some((index, j) => j !== i && j !== (i + remaining.length - 1) % remaining.length
        && j !== (i + 1) % remaining.length && cross(a, b, p[index]) * sign >= -EPS
        && cross(b, c, p[index]) * sign >= -EPS && cross(c, a, p[index]) * sign >= -EPS)) continue;
      result.push([a, b, c]); remaining.splice(i, 1); found = true; break;
    }
    if (!found || remaining.length < 3) return null;
  }
  result.push(remaining.map(i => p[i]));
  return result;
}

/** Intersect a textured triangle with a convex clip triangle, interpolating UVs. */
export function clipTriangle(subject: Vertex[], clip: Point[]): Vertex[] {
  let out = subject;
  const sign = Math.sign(cross(clip[0], clip[1], clip[2]));
  for (let i = 0; i < 3 && out.length; i++) {
    const a = clip[i], b = clip[(i + 1) % 3], input = out; out = [];
    let prev = input[input.length - 1], dp = cross(a, b, prev) * sign;
    for (const curr of input) {
      const dc = cross(a, b, curr) * sign;
      if ((dp >= -EPS) !== (dc >= -EPS)) {
        const t = dp / (dp - dc);
        out.push({ x: prev.x + (curr.x - prev.x) * t, y: prev.y + (curr.y - prev.y) * t,
          u: prev.u + (curr.u - prev.u) * t, v: prev.v + (curr.v - prev.v) * t });
      }
      if (dc >= -EPS) out.push(curr);
      prev = curr; dp = dc;
    }
  }
  return out;
}
