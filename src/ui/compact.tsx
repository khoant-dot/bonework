import type { ReactNode } from 'react';

/** A number field with a short visible label; `name` is its accessible name (and tooltip). Commits on blur / Enter. */
export function NumField({ label, name, title = name, value, onCommit, min, max, step = 'any', disabled }: {
  label: ReactNode; name: string; title?: string; value: number; onCommit(value: number): void;
  min?: number; max?: number; step?: string; disabled?: boolean;
}) {
  return <label className="num-field" title={title}><span>{label}</span>
    <input aria-label={name} type="number" min={min} max={max} step={step} disabled={disabled} key={`${name}-${value}`} defaultValue={value}
      onBlur={e => { if (e.target.value !== String(value)) onCommit(Number(e.target.value)); }}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>;
}

/** A checkbox drawn as a small toggle chip. The real checkbox stays in place (invisible) so it keeps its role and name. */
export function CheckChip({ label, name, checked, onChange, disabled }: {
  label: ReactNode; name: string; checked: boolean; onChange(checked: boolean): void; disabled?: boolean;
}) {
  return <label className={`check-chip${checked ? ' on' : ''}${disabled ? ' disabled' : ''}`} title={name}>
    <input aria-label={name} type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />{label}</label>;
}

/** The keys of one timeline as frame chips: click to seek, × to delete. */
export function KeyChips({ times, fps, deleteLabel, onSeek, onDelete }: {
  times: readonly number[]; fps: number; deleteLabel(frame: number): string; onSeek(time: number): void; onDelete(time: number): void;
}) {
  if (!times.length) return null;
  return <div className="key-list slot-key-list">{times.map(time => {
    const frame = Math.round(time * fps);
    return <span className="key-chip" key={time}>
      <button onClick={() => onSeek(time)} title={`Go to frame ${frame}`}>{frame}</button>
      <button aria-label={deleteLabel(frame)} title="Delete key" onClick={() => onDelete(time)}>×</button>
    </span>;
  })}</div>;
}
