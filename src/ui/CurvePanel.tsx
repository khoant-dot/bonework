import { useRef, useState, type PointerEvent } from 'react';
import type { Curve } from '../core/model';

interface Props {
  curve: Curve;
  frame: number;
  nextFrame: number | null;
  onChange(curve: Curve): void;
}

type Bezier = Extract<Curve, { type: 'bezier' }>;
const DEFAULT_BEZIER: Bezier = { type: 'bezier', cx1: 0.25, cy1: 0.1, cx2: 0.75, cy2: 0.9 };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function CurvePanel({ curve, frame, nextFrame, onChange }: Props) {
  const [preview, setPreview] = useState<Bezier | null>(null);
  const drag = useRef<1 | 2 | null>(null);
  const draft = useRef<Bezier | null>(null);
  const shown = preview ?? curve;
  const path = shown.type === 'linear' ? 'M 20 120 L 180 20'
    : shown.type === 'stepped' ? 'M 20 120 L 180 120 L 180 20'
      : `M 20 120 C ${20 + shown.cx1 * 160} ${120 - shown.cy1 * 100}, ${20 + shown.cx2 * 160} ${120 - shown.cy2 * 100}, 180 20`;
  const begin = (e: PointerEvent<SVGCircleElement>, handle: 1 | 2) => {
    if (e.button !== 0 || shown.type !== 'bezier') return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = handle;
    draft.current = shown;
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (!drag.current || !draft.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = clamp(((e.clientX - rect.left) / rect.width * 200 - 20) / 160, 0, 1);
    const y = clamp((120 - (e.clientY - rect.top) / rect.height * 140) / 100, -1, 2);
    const current = draft.current;
    const next = drag.current === 1
      ? { ...current, cx1: Math.min(x, current.cx2), cy1: y }
      : { ...current, cx2: Math.max(x, current.cx1), cy2: y };
    draft.current = next;
    setPreview(next);
  };
  const end = () => {
    if (!drag.current) return;
    drag.current = null;
    if (draft.current) onChange(draft.current);
    draft.current = null;
    setPreview(null);
  };
  const updateNumber = (field: keyof Omit<Bezier, 'type'>, value: number) => {
    if (shown.type !== 'bezier' || !Number.isFinite(value)) return;
    const next = { ...shown, [field]: value };
    onChange(next);
  };
  return <div className="bone-properties curve-panel">
    <h2>Curve after frame {frame}</h2>
    {nextFrame === null ? <p className="panel-help">Last key: add another key to see this segment.</p>
      : <p className="panel-help">Segment to frame {nextFrame}</p>}
    <label>Type<select aria-label="Curve type" value={curve.type} onChange={e => {
      const type = e.target.value;
      onChange(type === 'bezier' ? DEFAULT_BEZIER : type === 'stepped' ? { type: 'stepped' } : { type: 'linear' });
    }}><option value="linear">Linear</option><option value="stepped">Stepped</option><option value="bezier">Bézier</option></select></label>
    <svg className="curve-graph" viewBox="0 0 200 140" role="img" aria-label="Interpolation curve"
      onPointerMove={move} onPointerUp={end} onPointerCancel={() => { drag.current = null; draft.current = null; setPreview(null); }}>
      <rect x="20" y="20" width="160" height="100" />
      <path className="curve-line" d={path} />
      {shown.type === 'bezier' && <>
        <line x1="20" y1="120" x2={20 + shown.cx1 * 160} y2={120 - shown.cy1 * 100} />
        <line x1="180" y1="20" x2={20 + shown.cx2 * 160} y2={120 - shown.cy2 * 100} />
        <circle className="curve-handle" cx={20 + shown.cx1 * 160} cy={120 - shown.cy1 * 100} r="6"
          aria-label="First Bézier handle" onPointerDown={e => begin(e, 1)} />
        <circle className="curve-handle" cx={20 + shown.cx2 * 160} cy={120 - shown.cy2 * 100} r="6"
          aria-label="Second Bézier handle" onPointerDown={e => begin(e, 2)} />
      </>}
    </svg>
    {shown.type === 'bezier' && <div className="curve-fields">
      {(['cx1', 'cy1', 'cx2', 'cy2'] as const).map(field => <label key={field}>{field}<input type="number" step="0.01"
        key={`${field}-${shown[field]}`} defaultValue={Number(shown[field].toFixed(3))}
        onBlur={e => { if (e.target.value !== String(Number(shown[field].toFixed(3)))) updateNumber(field, Number(e.target.value)); }}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>)}
    </div>}
  </div>;
}
