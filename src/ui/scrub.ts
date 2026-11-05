/**
 * Desktop-style value scrubbing: drag the label of a number field left or right to change it, as in Spine, Maya or
 * Blender. Works for every field whose label is a `<label>` wrapping a `<span>` and a number input, and for any element
 * marked `data-scrub` (it scrubs the first number input of its row). Shift is 10× faster, Alt 10× finer.
 *
 * The value is written to the input while dragging and committed once on release, through the same `input` event and
 * blur that typing uses, so every field keeps its own validation and undo makes one step.
 */
export function installScrubbing(root: Document): void {
  root.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    const input = scrubTarget(event.target as Element | null);
    if (!input || input.disabled) return;
    event.preventDefault();
    const start = Number(input.value), startX = event.clientX;
    if (!Number.isFinite(start)) return;
    const step = stepOf(input), min = input.min === '' ? -Infinity : Number(input.min), max = input.max === '' ? Infinity : Number(input.max);
    let moved = false;
    const move = (e: PointerEvent) => {
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) < 3) return;
      moved = true;
      const scale = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
      const value = Math.min(max, Math.max(min, start + Math.round(dx) * step * scale));
      setValue(input, String(Number(value.toFixed(decimals(step * scale)))));
    };
    const end = () => {
      root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', end); root.removeEventListener('pointercancel', end);
      root.documentElement.classList.remove('scrubbing');
      if (moved) { input.focus(); input.blur(); } else input.focus();
    };
    root.documentElement.classList.add('scrubbing');
    root.addEventListener('pointermove', move); root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);
  });
}

function scrubTarget(target: Element | null): HTMLInputElement | null {
  if (!target || target.closest('input, select, button, textarea')) return null;
  const marked = target.closest('[data-scrub]');
  if (marked) return marked.closest('.tf-row, label, div')?.querySelector<HTMLInputElement>('input[type="number"]') ?? null;
  const span = target.closest('label > span');
  const input = span?.parentElement?.querySelector<HTMLInputElement>(':scope > input[type="number"]');
  return input ?? null;
}

function stepOf(input: HTMLInputElement): number {
  const step = Number(input.step);
  if (input.step !== 'any' && Number.isFinite(step) && step > 0) return step;
  return input.max !== '' && Number(input.max) <= 1 ? 0.01 : 1;
}

const decimals = (step: number) => Math.max(0, Math.min(6, -Math.floor(Math.log10(step)) + 1));

/** Set an input's value so React sees it (its own value setter is bypassed by React's tracking otherwise). */
function setValue(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
