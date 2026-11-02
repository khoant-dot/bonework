import { useState } from 'react';
import { eventDefinitions, eventKeys, type EventValues } from '../core/events';
import type { Animation, SkeletonDoc } from '../core/model';
import { EventIcon } from './icons';

interface Props {
  doc: SkeletonDoc; animation: Animation | null; time: number;
  onAdd(): void; onChange(name: string, patch: Partial<EventValues>): void; onRemove(name: string): void;
  onKey(name: string, patch?: Partial<EventValues>): void; onDeleteKey(name: string, time: number): void;
  onSeek(time: number): void;
}

export function EventPanel({ doc, animation, time, onAdd, onChange, onRemove, onKey, onDeleteKey, onSeek }: Props) {
  const defs = eventDefinitions(doc);
  const [chosen, setChosen] = useState('');
  const current = defs.find(d => d.name === chosen) ?? defs[0];
  const list = eventKeys(animation).filter(key => key.name === current?.name);
  const frameTime = Math.round(time * doc.fps) / doc.fps;
  const atFrame = list.find(key => Math.abs(key.time - frameTime) < 1e-8);
  const values = current && atFrame ? { ...current.values, ...atFrame } : current?.values;
  const edit = (patch: Partial<EventValues>) => {
    if (!current) return;
    animation ? onKey(current.name, patch) : onChange(current.name, patch);
  };
  return <div className="bone-properties event-panel">
    <div className="section-heading"><h2 className="icon-heading"><EventIcon />Events<span className="count-badge">{defs.length}</span></h2><button onClick={onAdd}>+ Event</button></div>
    {!current && <p className="panel-help">No events yet. Add one, then key it at a frame while animating to fire it at that moment.</p>}
    {current && <>
      <label>Name<select aria-label="Event name" value={current.name} onChange={e => setChosen(e.target.value)}>
        {defs.map(def => <option key={def.name} value={def.name}>{def.name}</option>)}
      </select></label>
      {(['int', 'float', 'string', 'audio', 'volume', 'balance'] as const).map(field => {
        const value = values?.[field] ?? (field === 'string' || field === 'audio' ? '' : field === 'volume' ? 1 : 0);
        return <label key={field}>{field}<input aria-label={`Event ${field}`} type={field === 'string' || field === 'audio' ? 'text' : 'number'}
          step={field === 'int' ? '1' : 'any'} key={`${current.name}-${field}-${value}`} defaultValue={value}
          onBlur={e => { if (e.target.value !== String(value)) edit({ [field]: field === 'string' || field === 'audio'
            ? e.target.value : Number(e.target.value) }); }}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>;
      })}
      {animation ? <>
        <button onClick={() => onKey(current.name)} className={atFrame ? 'has-key' : ''}>Key event</button>
        <div className="key-list slot-key-list">{list.map(key => <span className="key-chip" key={key.time}>
          <button onClick={() => onSeek(key.time)}>{Math.round(key.time * doc.fps)}</button>
          <button aria-label={`Delete ${current.name} event at frame ${Math.round(key.time * doc.fps)}`}
            onClick={() => onDeleteKey(current.name, key.time)}>×</button>
        </span>)}</div>
      </> : <button onClick={() => onRemove(current.name)}>Delete event</button>}
    </>}
  </div>;
}
