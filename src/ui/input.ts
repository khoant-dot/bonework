/** Pixels per line and per page for wheel events that are not measured in pixels (deltaMode 1 and 2). */
const LINE_PX = 16;
const PAGE_PX = 800;
/** Zoom speed per pixel of wheel travel; trackpad pinch (sent as ctrl+wheel with small deltas) needs more. */
const WHEEL_K = 0.0015;
const PINCH_K = 0.01;
const MAX_STEP = 2;

/** How much one wheel or pinch event zooms: smooth, proportional to the delta, at most ×2 either way. */
export function wheelZoomFactor(e: { deltaY: number; deltaMode: number; ctrlKey: boolean }): number {
  if (e.deltaY === 0) return 1;
  const px = e.deltaY * (e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? PAGE_PX : 1);
  const f = Math.exp(-px * (e.ctrlKey ? PINCH_K : WHEEL_K));
  return Math.min(MAX_STEP, Math.max(1 / MAX_STEP, f));
}

const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image']);

/** True for elements where typing a space means a space (so app shortcuts must leave the key alone). */
export function isTextEntry(el: { tagName: string; type?: string; isContentEditable?: boolean } | null): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  return el.tagName === 'INPUT' && !NON_TEXT_INPUTS.has((el.type ?? 'text').toLowerCase());
}

/** True for controls that use the Left and Right arrows themselves (a field, a slider, a radio, a list). */
export function usesArrowKeys(el: { tagName: string; type?: string; isContentEditable?: boolean } | null): boolean {
  if (!el) return false;
  if (isTextEntry(el) || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && ['range', 'radio'].includes((el.type ?? '').toLowerCase());
}

interface MediaQueryLike {
  addEventListener(type: 'change', fn: () => void): void;
  removeEventListener(type: 'change', fn: () => void): void;
}

/**
 * Calls `onChange` with the new devicePixelRatio whenever it changes (window moved to another screen, OS zoom),
 * which no resize event reports. Returns a function that stops watching.
 */
export function watchPixelRatio(
  win: { devicePixelRatio: number; matchMedia(query: string): MediaQueryLike },
  onChange: (dpr: number) => void,
): () => void {
  let stop = () => {};
  const arm = () => {
    const mq = win.matchMedia(`(resolution: ${win.devicePixelRatio}dppx)`);
    const fn = () => {
      mq.removeEventListener('change', fn);
      onChange(win.devicePixelRatio);
      arm();
    };
    mq.addEventListener('change', fn);
    stop = () => mq.removeEventListener('change', fn);
  };
  arm();
  return () => stop();
}
