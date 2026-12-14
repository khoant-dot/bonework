import { useState } from 'react';
import { ikConstraints, ikStateAt, type IkPoseValues } from '../core/ik';
import type { Id } from '../core/ids';
import type { Animation, SkeletonDoc } from '../core/model';
import { IkConstraintIcon } from './icons';
import { IconButton } from './IconButton';
import { CheckChip, KeyChips, NumField } from './compact';

interface Props {
  doc: SkeletonDoc;
  animation: Animation | null;
  selectedBoneId: Id | null;
  /** Undefined keeps the full list; null shows no selected constraint. */
  selectedName?: string | null;
  create?: boolean;
  time: number;
  onAdd(bones: Id[], target: Id): void;
  onChange(name: string, patch: { mix?: number; bendPositive?: boolean; targetId?: Id;
    compress?: boolean; stretch?: boolean; uniform?: boolean; softness?: number }): void;
  onRemove(name: string): void;
  onKey(name: string, values: IkPoseValues): void;
  onDeleteKey(name: string, time: number): void;
  onSeek(time: number): void;
}

export function IkPanel({ doc, animation, selectedBoneId, selectedName, create = true, time, onAdd, onChange, onRemove, onKey, onDeleteKey, onSeek }: Props) {
  const [childId, setChildId] = useState('');
  const [targetId, setTargetId] = useState('');
  const children = doc.bones.filter(b => b.parentId === selectedBoneId);
  const constraints = ikConstraints(doc);
  const raw = doc.extras.ik ?? [];
  const boneName = (id: Id) => doc.bones.find(b => b.id === id)?.name ?? '?';
  const frameTime = Math.round(time * doc.fps) / doc.fps;
  return <div className="bone-properties ik-panel">
    <h2 className="icon-heading"><IkConstraintIcon />IK constraints<span className="count-badge">{constraints.length}</span></h2>
    {create && <><p className="panel-help">Point a bone or two-bone chain at a target. {selectedBoneId ? `Chain starts at: ${boneName(selectedBoneId)}` : 'Select a bone in the Tree first.'}</p>
    <div className="create-row" title={selectedBoneId ? `New IK on ${boneName(selectedBoneId)}` : 'Select the first bone of the chain'}>
      <select aria-label="IK second bone" title="Second bone (child)" value={childId} disabled={!selectedBoneId} onChange={e => setChildId(e.target.value)}>
        <option value="">1 bone</option>
        {children.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
      <select aria-label="IK target" title="Target bone" value={targetId} disabled={!selectedBoneId} onChange={e => setTargetId(e.target.value)}>
        <option value="">Target…</option>
        {doc.bones.filter(b => b.id !== selectedBoneId && b.id !== childId).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
      <IconButton icon="plus" label="+ IK" title="Add IK constraint" disabled={!selectedBoneId || !targetId}
        onClick={() => selectedBoneId && onAdd(childId ? [selectedBoneId, childId] : [selectedBoneId], targetId)} />
    </div></>}
    {raw.length > constraints.length && <p className="panel-help">Some imported IK constraints cannot be previewed or edited.</p>}
    {constraints.filter(ik => selectedName === undefined || ik.name === selectedName).map(ik => {
      const values = ikStateAt(ik, animation, time);
      const { mix, bendPositive: bend } = values;
      const keys = animation && typeof animation.preserved.ik === 'object' && animation.preserved.ik !== null
        ? (animation.preserved.ik as Record<string, unknown>)[ik.name] : undefined;
      const list = Array.isArray(keys) ? keys.filter((key): key is { time: number; mix?: number; bendPositive?: boolean } =>
        typeof key === 'object' && key !== null && typeof key.time === 'number') : [];
      const set = (patch: Partial<IkPoseValues>) => animation ? onKey(ik.name, { ...values, ...patch }) : onChange(ik.name, patch);
      return <details className="constraint-item ik-constraint" key={ik.name} data-constraint-kind="ik" data-constraint-name={ik.name} open>
        <summary>{ik.name}<small>{ik.boneIds.map(boneName).join(' → ')} → {boneName(ik.targetId)}</small></summary>
        <h3 className="item-title"><span className="list-name">{ik.name}</span>
          <small>{ik.boneIds.map(boneName).join(' → ')}</small>
          {animation
            ? <IconButton icon="key" label="Key IK" className={`key-btn${list.some(k => Math.abs(k.time - frameTime) < 1e-8) ? ' has-key' : ''}`}
              onClick={() => onKey(ik.name, values)} />
            : <IconButton icon="trash" label="Delete IK" onClick={() => onRemove(ik.name)} />}</h3>
        {(!ik.supported || ik.skinRequired) && <p className="panel-help">
          {!ik.supported ? 'This imported chain cannot be previewed.' : 'Only in skins that include it.'}</p>}
        <div className="prop-row"><span className="row-label">Target</span>
          <select aria-label={`${ik.name} target`} value={ik.targetId} disabled={!!animation}
            onChange={e => onChange(ik.name, { targetId: e.target.value })}>
            {doc.bones.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select></div>
        <div className="field-grid">
          <NumField label="Mix" name={`${ik.name} mix`} value={mix} min={0} max={1} step="0.05" onCommit={value => { if (value !== mix) set({ mix: value }); }} />
          <NumField label="Soft" name={`${ik.name} softness`} value={values.softness} min={0} disabled={ik.boneIds.length !== 2}
            onCommit={value => set({ softness: value })} />
        </div>
        <div className="chip-row">
          <CheckChip label="Bend +" name={`${ik.name} bend positive`} checked={bend} onChange={checked => set({ bendPositive: checked })} />
          <CheckChip label="Compress" name={`${ik.name} compress`} checked={values.compress} disabled={ik.boneIds.length !== 1}
            onChange={checked => set({ compress: checked })} />
          <CheckChip label="Stretch" name={`${ik.name} stretch`} checked={values.stretch} onChange={checked => set({ stretch: checked })} />
          {!animation && <CheckChip label="Uniform" name={`${ik.name} uniform`} checked={ik.uniform} disabled={ik.boneIds.length !== 1}
            onChange={checked => onChange(ik.name, { uniform: checked })} />}
        </div>
        {animation && <KeyChips times={list.map(k => k.time)} fps={doc.fps} onSeek={onSeek}
          deleteLabel={frame => `Delete ${ik.name} IK key at frame ${frame}`} onDelete={t => onDeleteKey(ik.name, t)} />}
      </details>;
    })}
  </div>;
}
