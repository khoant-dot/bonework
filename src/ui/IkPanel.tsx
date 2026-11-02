import { useState } from 'react';
import { ikConstraints, ikStateAt, type IkPoseValues } from '../core/ik';
import type { Id } from '../core/ids';
import type { Animation, SkeletonDoc } from '../core/model';
import { IkConstraintIcon } from './icons';

interface Props {
  doc: SkeletonDoc;
  animation: Animation | null;
  selectedBoneId: Id | null;
  time: number;
  onAdd(bones: Id[], target: Id): void;
  onChange(name: string, patch: { mix?: number; bendPositive?: boolean; targetId?: Id;
    compress?: boolean; stretch?: boolean; uniform?: boolean; softness?: number }): void;
  onRemove(name: string): void;
  onKey(name: string, values: IkPoseValues): void;
  onDeleteKey(name: string, time: number): void;
  onSeek(time: number): void;
}

export function IkPanel({ doc, animation, selectedBoneId, time, onAdd, onChange, onRemove, onKey, onDeleteKey, onSeek }: Props) {
  const [childId, setChildId] = useState('');
  const [targetId, setTargetId] = useState('');
  const children = doc.bones.filter(b => b.parentId === selectedBoneId);
  const constraints = ikConstraints(doc);
  const raw = doc.extras.ik ?? [];
  return <div className="bone-properties ik-panel">
    <h2 className="icon-heading"><IkConstraintIcon />IK constraints<span className="count-badge">{constraints.length}</span></h2>
    <div className="ik-create">
      <label>Second bone<select aria-label="IK second bone" value={childId} disabled={!selectedBoneId} onChange={e => setChildId(e.target.value)}>
        <option value="">None (one bone)</option>
        {children.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select></label>
      <label>Target<select aria-label="IK target" value={targetId} disabled={!selectedBoneId} onChange={e => setTargetId(e.target.value)}>
        <option value="">Choose target</option>
        {doc.bones.filter(b => b.id !== selectedBoneId && b.id !== childId).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select></label>
      <button disabled={!selectedBoneId || !targetId} onClick={() => selectedBoneId && onAdd(childId ? [selectedBoneId, childId] : [selectedBoneId], targetId)}>+ IK</button>
      {!selectedBoneId ? <p className="panel-help">Select the bone to move first; its child can be the second bone.</p>
        : !constraints.length && <p className="panel-help">No IK constraints yet. Pick a target and add one, then key its mix while animating.</p>}
    </div>
    {raw.length > constraints.length && <p className="panel-help">Some imported IK constraints cannot be previewed or edited.</p>}
    {constraints.map(ik => {
      const values = ikStateAt(ik, animation, time);
      const { mix, bendPositive: bend } = values;
      const keys = animation && typeof animation.preserved.ik === 'object' && animation.preserved.ik !== null
        ? (animation.preserved.ik as Record<string, unknown>)[ik.name] : undefined;
      const list = Array.isArray(keys) ? keys.filter((key): key is { time: number; mix?: number; bendPositive?: boolean } =>
        typeof key === 'object' && key !== null && typeof key.time === 'number') : [];
      return <div className="ik-constraint" key={ik.name}>
        <h3>{ik.name} <small>{ik.boneIds.map(id => doc.bones.find(b => b.id === id)?.name).join(' → ')}</small></h3>
        {!ik.supported && <p className="panel-help">This imported bone chain cannot be previewed.</p>}
        {ik.skinRequired && <p className="panel-help">Active only in skins that include this IK constraint.</p>}
        <label>Target<select aria-label={`${ik.name} target`} value={ik.targetId} disabled={!!animation}
          onChange={e => onChange(ik.name, { targetId: e.target.value })}>
          {doc.bones.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select></label>
        <label>Mix<input aria-label={`${ik.name} mix`} type="number" min="0" max="1" step="0.05"
          key={`${ik.name}-${mix}`} defaultValue={mix}
          onBlur={e => { const value = Number(e.target.value); if (value !== mix) animation
            ? onKey(ik.name, { ...values, mix: value }) : onChange(ik.name, { mix: value }); }}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
        <label>Bend positive<input aria-label={`${ik.name} bend positive`} type="checkbox" checked={bend}
          onChange={e => animation ? onKey(ik.name, { ...values, bendPositive: e.target.checked }) : onChange(ik.name, { bendPositive: e.target.checked })} /></label>
        {(['compress', 'stretch'] as const).map(field => <label key={field}>{field}
          <input aria-label={`${ik.name} ${field}`} type="checkbox" checked={values[field]}
            disabled={field === 'compress' && ik.boneIds.length !== 1}
            onChange={e => animation ? onKey(ik.name, { ...values, [field]: e.target.checked })
              : onChange(ik.name, { [field]: e.target.checked })} /></label>)}
        {!animation && <>
          <label>uniform<input aria-label={`${ik.name} uniform`} type="checkbox" checked={ik.uniform}
            disabled={ik.boneIds.length !== 1} onChange={e => onChange(ik.name, { uniform: e.target.checked })} /></label>
        </>}
          <label>Softness<input aria-label={`${ik.name} softness`} type="number" min="0" step="any"
            disabled={ik.boneIds.length !== 2} key={`${ik.name}-softness-${values.softness}`} defaultValue={values.softness}
            onBlur={e => { if (e.target.value !== String(values.softness)) animation
              ? onKey(ik.name, { ...values, softness: Number(e.target.value) })
              : onChange(ik.name, { softness: Number(e.target.value) }); }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
        {animation ? <>
          <button onClick={() => onKey(ik.name, values)}>Key IK</button>
          <div className="key-list slot-key-list">{list.map(key => <span className="key-chip" key={key.time}>
            <button onClick={() => onSeek(key.time)}>{Math.round(key.time * doc.fps)}</button>
            <button aria-label={`Delete ${ik.name} IK key at frame ${Math.round(key.time * doc.fps)}`}
              onClick={() => onDeleteKey(ik.name, key.time)}>×</button>
          </span>)}</div>
        </> : <button onClick={() => onRemove(ik.name)}>Delete IK</button>}
      </div>;
    })}
  </div>;
}
