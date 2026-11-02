import type { GraphTrack } from '../core/graph-tracks';
export interface GraphView { left: number; right: number; low: number; high: number }
export function fitGraph(tracks: GraphTrack[], fps: number): GraphView {
  const keys = tracks.flatMap(t => t.keys), times = keys.map(k => k.time);
  const values = tracks.flatMap(t => t.keys.flatMap((k, i) => {
    const b = t.keys[i + 1], c = k.curve;
    return b && c.type === 'bezier' ? [k.value, k.value + (b.value - k.value) * c.cy1, k.value + (b.value - k.value) * c.cy2] : [k.value];
  }));
  const left = Math.min(...times, 0), right = Math.max(...times, 1 / fps), low = Math.min(...values), high = Math.max(...values);
  const span = Math.max(1, high - low), duration = Math.max(4 / fps, right - left);
  return { left: left - duration * .04, right: right + duration * .04,
    low: Number.isFinite(low) ? low - span * .15 : -1, high: Number.isFinite(high) ? high + span * .15 : 1 };
}
export function zoomGraph(v: GraphView, x: number, y: number, factorX: number, factorY: number): GraphView {
  const width = Math.max(1e-5, Math.min(1e7, (v.right - v.left) * factorX));
  const height = Math.max(1e-5, Math.min(1e9, (v.high - v.low) * factorY));
  const time = v.left + x * (v.right - v.left), value = v.high - y * (v.high - v.low);
  return { left: time - x * width, right: time + (1 - x) * width, low: value - (1 - y) * height, high: value + y * height };
}
export interface GraphTrackGroup { name: string; items: { track: GraphTrack; label: string }[] }

/**
 * Group tracks by the thing they belong to: the text before the first " / " of the label (a bone or slot name).
 * Each item keeps the rest as its short label, e.g. "confetti-1 / scaleX" becomes group "confetti-1", item "scaleX".
 * Groups and items keep the order in which they first appear.
 */
export function groupGraphTracks(tracks: readonly GraphTrack[]): GraphTrackGroup[] {
  const groups = new Map<string, GraphTrackGroup>();
  for (const track of tracks) {
    const cut = track.label.indexOf(' / ');
    const name = cut < 0 ? track.label : track.label.slice(0, cut);
    let group = groups.get(name);
    if (!group) groups.set(name, group = { name, items: [] });
    group.items.push({ track, label: cut < 0 ? track.label : track.label.slice(cut + 3) });
  }
  return [...groups.values()];
}

export function graphTicks(low: number, high: number, count: number): number[] {
  const raw = (high - low) / count, power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].find(n => n * power >= raw)! * power;
  return Array.from({ length: Math.min(100, Math.max(0, Math.floor(high / step) - Math.ceil(low / step) + 1)) }, (_, i) => (Math.ceil(low / step) + i) * step);
}
