/** Distinct colours for the bones of a weighted mesh, in list order (Spine's weights view colours each bone). */
const PALETTE = ['#f25f5c', '#ffd166', '#06d6a0', '#4cc9f0', '#b388ff', '#ff8fab', '#9ef01a', '#ff9f1c'];
export function weightColor(index: number): string { return PALETTE[index % PALETTE.length]; }

/** Heat colour for one bone's weight in [0, 1]: dark blue at zero, through green and yellow, to red at full weight. */
export function heatColor(weight: number, alpha = 1): string {
  const w = Math.max(0, Math.min(1, weight));
  const stops = [[30, 50, 120], [40, 170, 150], [240, 210, 70], [235, 70, 60]];
  const t = w * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(t)), f = t - i;
  const [r, g, b] = stops[i].map((value, c) => Math.round(value + (stops[i + 1][c] - value) * f));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
