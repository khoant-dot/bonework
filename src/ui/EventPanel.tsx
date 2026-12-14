import { useState } from 'react';
import { eventDefinitions, eventKeys, type EventValues } from '../core/events';
import type { Animation, SkeletonDoc } from '../core/model';
import { EventIcon } from './icons';
import { IconButton } from './IconButton';
import { KeyChips, NumField } from './compact';

interface Props {
  doc: SkeletonDoc; animation: Animation | null; time: number;
  /** Supplying this selects one event from the project tree instead of the local chooser. */
  selectedName?: string | null;
  onSelectName?(name: string): void;
  onAdd(): void; onChange(name: string, patch: Partial<EventValues>): void; onRemove(name: string): void;
  onKey(name: string, patch?: Partial<EventValues>): void; onDeleteKey(name: string, time: number): void;
  onSeek(time: number): void;
}

const EVENT_LABEL = { int: 'Int', float: 'Float', string: 'Text', audio: 'Audio', volume: 'Vol', balance: 'Bal' } as const;

export function EventPanel({ doc, animation, time, selectedName, onSelectName, onAdd, onChange, onRemove, onKey, onDeleteKey, onSeek }: Props) {
  const defs = eventDefinitions(doc);
  const [chosen, setChosen] = useState('');
  const controlled = selectedName !== undefined;
  const current = controlled ? defs.find(d => d.name === selectedName) : defs.find(d => d.name === chosen) ?? defs[0];
  const list = eventKeys(animation).filter(key => key.name === current?.name);
  const frameTime = Math.round(time * doc.fps) / doc.fps;
  const atFrame = list.find(key => Math.abs(key.time - frameTime) < 1e-8);
  const values = current && atFrame ? { ...current.values, ...atFrame } : current?.values;
  const edit = (patch: Partial<EventValues>) => {
    if (!current) return;
    animation ? onKey(current.name, patch) : onChange(current.name, patch);
  };
  return <div className="bone-properties event-panel">
    <div className="section-heading"><h2 className="icon-heading"><EventIcon />Events<span className="count-badge">{defs.length}</span></h2>
      {!controlled && <IconButton icon="plus" label="+ Event" title="New event" onClick={onAdd} />}</div>
    {controlled && !current && <p className="panel-help">Choose an event in the tree to edit its values.</p>}
    {current && <>
      <div className="create-row">
        {controlled ? <strong className="list-name">{current.name}</strong> : <select aria-label="Event name" title="Event" value={current.name} onChange={e => { setChosen(e.target.value); onSelectName?.(e.target.value); }}>
          {defs.map(def => <option key={def.name} value={def.name}>{def.name}</option>)}
        </select>}
        {animation
          ? <IconButton icon="key" label="Key event" title={`Key ${current.name} at this frame`} className={`key-btn${atFrame ? ' has-key' : ''}`}
            onClick={() => onKey(current.name)} />
          : <IconButton icon="trash" label="Delete event" onClick={() => onRemove(current.name)} />}
      </div>
      <div className="field-grid">{(['int', 'float', 'volume', 'balance'] as const).map(field => {
        const value = values?.[field] ?? (field === 'volume' ? 1 : 0);
        return <NumField key={field} label={EVENT_LABEL[field]} name={`Event ${field}`} value={value} step={field === 'int' ? '1' : 'any'}
          onCommit={next => edit({ [field]: next })} />;
      })}</div>
      {(['string', 'audio'] as const).map(field => {
        const value = values?.[field] ?? '';
        return <label key={field} className="text-field" title={`Event ${field}`}><span>{EVENT_LABEL[field]}</span>
          <input aria-label={`Event ${field}`} type="text" key={`${current.name}-${field}-${value}`} defaultValue={value}
            onBlur={e => { if (e.target.value !== String(value)) edit({ [field]: e.target.value }); }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>;
      })}
      {animation && <KeyChips times={list.map(key => key.time)} fps={doc.fps} onSeek={onSeek}
        deleteLabel={frame => `Delete ${current.name} event at frame ${frame}`} onDelete={t => onDeleteKey(current.name, t)} />}
    </>}
  </div>;
}
