/**
 * The dopesheet follows the work: when a bone or slot is selected, or a timeline is edited somewhere else
 * (viewport, properties, a constraint panel), its rows scroll into view. These are the rules, apart from the DOM.
 */

/**
 * A row, as far as following needs it. `block` joins a heading with the tracks under it: `bone:<id>` or
 * `slot:<id>`. A track without a heading is a block of its own. The heading row has no `track`.
 */
export interface RowRef { block: string; track?: string }
export interface RowSpan { first: number; last: number }

/** The rows of one block: its heading and the tracks that follow it. */
export function blockSpan(rows: readonly RowRef[], block: string): RowSpan | null {
  const first = rows.findIndex(row => row.block === block);
  if (first < 0) return null;
  let last = first;
  while (last + 1 < rows.length && rows[last + 1].block === block) last++;
  return { first, last };
}

/**
 * The rows to show after an edit. One edited block is followed. When an edit touched several blocks at once
 * (undo, a paste, a retime), only a block the user has selected is followed: `preferred`, first match wins.
 */
export function rowsToFollow(rows: readonly RowRef[], changed: ReadonlySet<string>, preferred: readonly string[]): RowSpan | null {
  const blocks = new Set(rows.flatMap(row => row.track !== undefined && changed.has(row.track) ? [row.block] : []));
  const block = blocks.size === 1 ? [...blocks][0] : preferred.find(candidate => blocks.has(candidate));
  return block === undefined ? null : blockSpan(rows, block);
}

/** The tracks whose timeline is another object than before: edited or new. */
export function changedTracks(before: ReadonlyMap<string, unknown>, tracks: readonly { id: string; source: unknown }[]): Set<string> {
  return new Set(tracks.flatMap(track => before.has(track.id) && before.get(track.id) === track.source ? [] : [track.id]));
}

/**
 * The scroll position that shows the rows between `top` and `bottom`. `fixedTop` is the part of the view that
 * a fixed heading covers. Rows that already show leave the position as it is.
 */
export function scrollToShow(view: { scrollTop: number; height: number; fixedTop: number }, top: number, bottom: number): number {
  const visibleTop = view.scrollTop + view.fixedTop, visibleBottom = view.scrollTop + view.height;
  if (top >= visibleTop && bottom <= visibleBottom) return view.scrollTop;
  const fits = bottom - top <= view.height - view.fixedTop;
  return Math.max(0, top < visibleTop || !fits ? top - view.fixedTop : bottom - view.height);
}
