import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import type { TimelineRetime } from '../core/graph-clipboard';
import { GraphIcon } from './icons';

export interface FrameRange { start: number; end: number }
type Edge = keyof FrameRange;
const displayFrame = (frame: number) => String(Number(frame.toFixed(6)));

interface RetimeMenuProps {
  range: FrameRange | null;
  onApply(operation: TimelineRetime): boolean;
}

export function RetimeMenu({ range, onApply }: RetimeMenuProps) {
  const [draft, setDraft] = useState<{ start: string; end: string } | null>(null);
  const container = useRef<HTMLDivElement>(null), toggle = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = () => { setDraft(null); toggle.current?.focus({ preventScroll: true }); };
  useEffect(() => {
    if (!draft) return;
    const outside = (e: globalThis.PointerEvent) => {
      if (e.target instanceof Node && !container.current?.contains(e.target)) setDraft(null);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [!!draft]);
  const commit = (operation: TimelineRetime) => { if (onApply(operation)) close(); };
  const value = (edge: Edge) => draft?.[edge] === displayFrame(range![edge]) ? range![edge] : Number(draft?.[edge]);
  return <div className="retime-menu" ref={container} onKeyDown={e => {
    if (draft && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  }}>
    <button ref={toggle} className="retime-toggle" aria-label="Retime keys" aria-expanded={!!draft}
      aria-controls={draft ? id : undefined} disabled={!range}
      title={range ? 'Set the frame range or reverse the selected keys' : 'Select keys at two different frames to retime'}
      onClick={() => setDraft(draft || !range ? null : { start: displayFrame(range.start), end: displayFrame(range.end) })}>
      <GraphIcon name="moveTime" />Retime
    </button>
    {draft && range && <form id={id} className="retime-form" aria-label="Retime selected keys"
      onSubmit={e => {
        e.preventDefault();
        commit({ kind: 'stretch', anchorFrame: value('start'), durationFrames: value('end') - value('start') });
      }}>
      <div className="retime-frame-fields">
        <label>Start frame<input autoFocus type="number" min="0" step="any" required value={draft.start}
          onChange={e => setDraft({ ...draft, start: e.target.value })} /></label>
        <label>End frame<input type="number" min="0" step="any" required value={draft.end}
          onChange={e => setDraft({ ...draft, end: e.target.value })} /></label>
      </div>
      <div className="retime-form-actions">
        <button type="button" aria-label="Reverse keys" title="Reverse selected keys within their current range"
          onClick={() => commit({ kind: 'reverse' })}>Reverse keys</button>
        <button type="submit">Apply range</button>
      </div>
    </form>}
  </div>;
}

interface RangeHandlesProps {
  range: FrameRange;
  preview: FrameRange | null;
  pixelsPerFrame: number;
  inset: number;
  onPreview(range: FrameRange | null): void;
  onApply(operation: TimelineRetime): boolean;
}

export function RangeHandles({ range, preview, pixelsPerFrame, inset, onPreview, onApply }: RangeHandlesProps) {
  const drag = useRef<{ edge: Edge; clientX: number; scrollLeft: number; range: FrameRange; target: number } | null>(null);
  const cancel = () => { drag.current = null; onPreview(null); };
  const shown = preview ?? range;
  const grab = (e: PointerEvent<HTMLButtonElement>, edge: Edge) => {
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    const button = e.currentTarget, scroll = button.closest('.dopesheet-scroll')!;
    button.focus({ preventScroll: true }); button.setPointerCapture(e.pointerId);
    drag.current = { edge, clientX: e.clientX, scrollLeft: scroll.scrollLeft, range, target: range[edge] };
    onPreview(range);
  };
  const resize = (e: PointerEvent<HTMLButtonElement>) => {
    const active = drag.current;
    if (!active || !(e.buttons & 1)) return;
    e.stopPropagation();
    const scroll = e.currentTarget.closest('.dopesheet-scroll')!, rect = scroll.getBoundingClientRect();
    if (e.clientX > rect.right - 22) scroll.scrollLeft += pixelsPerFrame;
    else if (e.clientX < rect.left + 164) scroll.scrollLeft -= pixelsPerFrame;
    const delta = (e.clientX - active.clientX + scroll.scrollLeft - active.scrollLeft) / pixelsPerFrame;
    const target = active.range[active.edge] + delta;
    active.target = Math.max(0, delta === 0 || e.shiftKey ? target : Math.round(target));
    onPreview({ ...active.range, [active.edge]: active.target });
  };
  const release = (e: PointerEvent<HTMLButtonElement>) => {
    const active = drag.current;
    if (!active) return;
    e.stopPropagation(); cancel();
    if (active.target === active.range[active.edge]) return;
    const durationFrames = active.edge === 'start' ? active.range.end - active.target : active.target - active.range.start;
    onApply({ kind: 'stretch', anchor: active.edge === 'start' ? 'end' : 'start', durationFrames });
  };
  return <div className={preview ? 'retime-range previewing' : 'retime-range'} onKeyDown={e => {
    if (drag.current && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
  }}>
    <span className="retime-range-line" style={{ left: inset + Math.min(shown.start, shown.end) * pixelsPerFrame,
      width: Math.abs(shown.end - shown.start) * pixelsPerFrame }} />
    {(['start', 'end'] as const).map(edge => <button key={edge} type="button" tabIndex={-1}
      className={`retime-handle ${edge}`} aria-label={`Drag range ${edge}`} data-frame={displayFrame(Number(shown[edge].toFixed(3)))}
      title={`Frame ${displayFrame(shown[edge])} · Drag to stretch. Shift for subframes. Cross the other end to reverse.`}
      style={{ left: inset + shown[edge] * pixelsPerFrame }}
      onPointerDown={e => grab(e, edge)} onPointerMove={resize} onPointerUp={release}
      onPointerCancel={cancel} onLostPointerCapture={() => { if (drag.current) cancel(); }} />)}
  </div>;
}
