import { Fragment, useLayoutEffect, useRef, useState } from 'react';

const shown = (n: number) => String(Math.round(n * 10000) / 10000);

function AxisInput({ field, value, scale, onCommit }: {
  field: string; value: number; scale: boolean; onCommit(next: number): void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const formatted = shown(value);
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (el && document.activeElement !== el && el.value !== formatted) el.value = formatted;
  }, [formatted]);
  return <input ref={inputRef} aria-label={field} title={`${field} — drag its axis label or type a value`}
    type="number" step={scale ? '0.01' : 'any'} defaultValue={formatted}
    onBlur={e => {
      const next = Number(e.target.value);
      if (!Number.isFinite(next) || e.target.value === '') { e.currentTarget.value = formatted; return; }
      if (e.target.value === formatted) return;
      onCommit(next);
    }} onKeyDown={e => {
      if (e.key === 'Enter') e.currentTarget.blur();
      if (e.key === 'Escape') { e.currentTarget.value = formatted; e.currentTarget.blur(); e.stopPropagation(); }
    }} />;
}

/** Each axis has its own scrub handle. Linked scale preserves proportions; other pairs share a delta. */
export function TransformFields<T extends string>({ fields, values, scale = false, onCommit }: {
  fields: T[]; values: Record<T, number>; scale?: boolean; onCommit(patch: Partial<Record<T, number>>): void;
}) {
  const [linked, setLinked] = useState(false);
  return <div className="tf-fields">{fields.map((field, i) => <Fragment key={field}>
    {i === 1 && <button className="axis-link" aria-label={`Link ${fields.join(' and ')}`} aria-pressed={linked}
      title={scale ? 'Keep scale proportions' : 'Change both axes together'} onClick={() => setLinked(!linked)}>
      <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M8 6H5a4 4 0 000 8h3m4-8h3a4 4 0 010 8h-3M6 10h8" /></svg>
    </button>}
    <label className="axis-value"><span title={`Drag ${field}`}>{fields.length > 1 ? i === 0 ? 'X' : 'Y' : scale ? 'S' : '↔'}</span>
      <AxisInput field={field} value={values[field]} scale={scale} onCommit={value => {
        const patch = { [field]: value } as Partial<Record<T, number>>;
        if (linked && fields.length === 2) {
          const other = fields[1 - i];
          patch[other] = scale && Math.abs(values[field]) > 1e-12 ? values[other] * value / values[field] : values[other] + value - values[field];
        }
        onCommit(patch);
      }} />
    </label>
  </Fragment>)}</div>;
}
