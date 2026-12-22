/** The time zoom of the dopesheet: how wide a frame is drawn, and what follows from that. */

export const DEFAULT_PX_PER_FRAME = 14, MIN_PX_PER_FRAME = 2, MAX_PX_PER_FRAME = 56;
/** The column of row names, which stays in place, and the gap before frame 0. */
export const LABEL_WIDTH = 150, TRACK_INSET = 8;
/** Frame numbers on the ruler are at least this far apart. */
const MIN_TICK_GAP = 44, MAX_TICKS = 200;
const TICK_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];

export const clampZoom = (pxPerFrame: number) => Math.min(MAX_PX_PER_FRAME, Math.max(MIN_PX_PER_FRAME, pxPerFrame));

/** The zoom after a turn of the wheel, at the same pace as the Graph: up zooms in. */
export function wheelZoom(pxPerFrame: number, deltaY: number): number {
  return clampZoom(pxPerFrame * Math.exp(-Math.min(.8, Math.max(-.8, deltaY * .0015))));
}

/** The horizontal scroll position that keeps the frame at view position `x` in place when the zoom becomes `next`. */
export function scrollAfterZoom(view: { scrollLeft: number; pxPerFrame: number }, x: number, next: number): number {
  const start = LABEL_WIDTH + TRACK_INSET, frame = (view.scrollLeft + x - start) / view.pxPerFrame;
  return Math.max(0, frame * next + start - x);
}

/** Every how many frames the ruler shows a number. */
export function tickStep(pxPerFrame: number, maxFrame: number): number {
  return TICK_STEPS.find(step => step * pxPerFrame >= MIN_TICK_GAP && maxFrame / step <= MAX_TICKS) ?? TICK_STEPS[TICK_STEPS.length - 1];
}

/** The zoom at which frames 0 to `lastFrame`, and one spare frame on each side, fill a view of this width. */
export function fitZoom(viewWidth: number, lastFrame: number): number {
  return clampZoom((viewWidth - LABEL_WIDTH - TRACK_INSET * 2) / (Math.max(1, lastFrame) + 2));
}
