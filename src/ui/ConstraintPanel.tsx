import { useState } from 'react';
import { constraintTimeline, type Raw } from '../core/constraint-values';
import type { Id } from '../core/ids';
import type { Animation, SkeletonDoc } from '../core/model';
import { PathConstraintIcon, TransformConstraintIcon } from './icons';
import { pathConstraints, pathValuesAt, type PathConstraintInfo, type PathKeyChannel } from '../core/path-constraint';
import { transformConstraints, transformMixAt, type TransformConstraintInfo, type TransformMix } from '../core/transform-constraint';

type TransformPatch = Partial<Pick<TransformConstraintInfo,
  'rotateMix' | 'translateMix' | 'scaleMix' | 'shearMix' | 'rotation' | 'x' | 'y' | 'scaleX' | 'scaleY' | 'shearY' | 'local' | 'relative'>>;
type PathPatch = Partial<Pick<PathConstraintInfo,
  'position' | 'spacing' | 'rotateMix' | 'translateMix' | 'rotation' | 'positionMode' | 'spacingMode' | 'rotateMode'>>;

interface Props {
  doc: SkeletonDoc; animation: Animation | null; time: number; selectedBoneId: Id | null;
  onAddTransform(targetId: Id): void; onChangeTransform(name: string, patch: TransformPatch): void;
  onRemoveTransform(name: string): void; onKeyTransform(name: string, mix: Record<TransformMix, number>): void;
  onDeleteTransformKey(name: string, time: number): void;
  onAddPathSlot(closed: boolean): void; onAddPath(targetSlotId: Id): void; onChangePath(name: string, patch: PathPatch): void;
  onRemovePath(name: string): void; onKeyPath(name: string, channel: PathKeyChannel, values: Raw): void;
  onDeletePathKey(name: string, channel: PathKeyChannel, time: number): void; onSeek(time: number): void;
}

const transformMixFields: TransformMix[] = ['rotateMix', 'translateMix', 'scaleMix', 'shearMix'];
const offsets = ['rotation', 'x', 'y', 'scaleX', 'scaleY', 'shearY'] as const;
const pathFields = ['position', 'spacing', 'rotateMix', 'translateMix'] as const;
const pathChannel = (field: typeof pathFields[number]): PathKeyChannel =>
  field === 'position' || field === 'spacing' ? field : 'mix';

export function ConstraintPanel({ doc, animation, time, selectedBoneId, onAddTransform, onChangeTransform,
  onRemoveTransform, onKeyTransform, onDeleteTransformKey, onAddPathSlot, onAddPath, onChangePath,
  onRemovePath, onKeyPath, onDeletePathKey, onSeek }: Props) {
  const [targetBoneId, setTargetBoneId] = useState('');
  const [targetSlotId, setTargetSlotId] = useState('');
  const pathSlots = doc.slots.filter(slot => doc.skins.some(skin => skin.entries.some(entry =>
    entry.slotId === slot.id && entry.attachment.type === 'preserved' && entry.attachment.spineType === 'path')));
  const frameTime = Math.round(time * doc.fps) / doc.fps;
  const transforms = transformConstraints(doc), paths = pathConstraints(doc);
  return <div className="bone-properties constraint-panel">
    <h2 className="icon-heading"><TransformConstraintIcon />Transform constraints<span className="count-badge">{transforms.length}</span></h2>
    <>
      <label>Target bone<select aria-label="Transform target" value={targetBoneId} disabled={!selectedBoneId} onChange={e => setTargetBoneId(e.target.value)}>
        <option value="">Choose target</option>
        {doc.bones.filter(b => b.id !== selectedBoneId).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select></label>
      <button disabled={!selectedBoneId || !targetBoneId} onClick={() => onAddTransform(targetBoneId)}>+ Transform</button>
      {!selectedBoneId ? <p className="panel-help">Select the bone that should follow a target first.</p>
        : !transforms.length && <p className="panel-help">No transform constraints yet. The selected bone will copy parts of its target's transform.</p>}
    </>
    {transforms.map(info => {
      const mix = transformMixAt(info, animation, time);
      const keys = constraintTimeline(animation, 'transform', info.name);
      return <div className="constraint-item" key={info.name}>
        <h3>{info.name} <small>→ {doc.bones.find(b => b.id === info.targetId)?.name}</small></h3>
        {info.skinRequired && <p className="panel-help">Active only in skins that include this transform constraint.</p>}
        {!animation && <>
          <label>Local<input type="checkbox" checked={info.local} onChange={e => onChangeTransform(info.name, { local: e.target.checked })} /></label>
          <label>Relative<input type="checkbox" checked={info.relative} onChange={e => onChangeTransform(info.name, { relative: e.target.checked })} /></label>
          {offsets.map(field => <label key={field}>{field}<input type="number" step="any"
            key={`${info.name}-${field}-${info[field]}`} defaultValue={info[field]}
            onBlur={e => { if (e.target.value !== String(info[field])) onChangeTransform(info.name, { [field]: Number(e.target.value) }); }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>)}
        </>}
        {transformMixFields.map(field => <label key={field}>{field}<input type="number" min="0" max="1" step="0.05"
          key={`${info.name}-${field}-${mix[field]}`} defaultValue={mix[field]}
          onBlur={e => { if (e.target.value !== String(mix[field])) animation
            ? onKeyTransform(info.name, { ...mix, [field]: Number(e.target.value) })
            : onChangeTransform(info.name, { [field]: Number(e.target.value) }); }}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>)}
        {animation ? <>
          <button onClick={() => onKeyTransform(info.name, mix)}
            className={keys.some(k => k.time === frameTime) ? 'has-key' : ''}>Key transform</button>
          <div className="key-list slot-key-list">{keys.map(k => <span className="key-chip" key={String(k.time)}>
            <button onClick={() => onSeek(Number(k.time))}>{Math.round(Number(k.time) * doc.fps)}</button>
            <button aria-label={`Delete ${info.name} transform key at frame ${Math.round(Number(k.time) * doc.fps)}`}
              onClick={() => onDeleteTransformKey(info.name, Number(k.time))}>×</button>
          </span>)}</div>
        </> : <button onClick={() => onRemoveTransform(info.name)}>Delete transform</button>}
      </div>;
    })}
    <h2 className="icon-heading"><PathConstraintIcon />Path constraints<span className="count-badge">{paths.length}</span></h2>
    <>
      <button disabled={!selectedBoneId} onClick={() => onAddPathSlot(false)}>+ Path slot</button>
      <button disabled={!selectedBoneId} onClick={() => onAddPathSlot(true)}>+ Closed path slot</button>
      <label>Target path<select aria-label="Path target" value={targetSlotId} disabled={!selectedBoneId} onChange={e => setTargetSlotId(e.target.value)}>
        <option value="">Choose path slot</option>
        {pathSlots.map(slot => <option key={slot.id} value={slot.id}>{slot.name}</option>)}
      </select></label>
      <button disabled={!selectedBoneId || !targetSlotId} onClick={() => onAddPath(targetSlotId)}>+ Path constraint</button>
      {!selectedBoneId ? <p className="panel-help">Select the bone to move along a path first.</p>
        : !paths.length && <p className="panel-help">No path constraints yet. Add a path slot, then constrain the selected bone to it.</p>}
    </>
    {paths.map(info => {
      const values = pathValuesAt(info, animation, time);
      return <div className="constraint-item" key={info.name}>
        <h3>{info.name} <small>→ {doc.slots.find(s => s.id === info.targetSlotId)?.name}</small></h3>
        {info.skinRequired && <p className="panel-help">Active only in skins that include this path constraint.</p>}
        {!animation && <>
          <label>Position mode<select value={info.positionMode} onChange={e => onChangePath(info.name,
            { positionMode: e.target.value as PathConstraintInfo['positionMode'] })}>
            <option value="fixed">fixed</option><option value="percent">percent</option>
          </select></label>
          <label>Spacing mode<select value={info.spacingMode} onChange={e => onChangePath(info.name,
            { spacingMode: e.target.value as PathConstraintInfo['spacingMode'] })}>
            <option value="fixed">fixed</option><option value="length">length</option><option value="percent">percent</option>
          </select></label>
          <label>Rotate mode<select value={info.rotateMode} onChange={e => onChangePath(info.name,
            { rotateMode: e.target.value as PathConstraintInfo['rotateMode'] })}>
            <option value="tangent">tangent</option><option value="chain">chain</option><option value="chainScale">chain scale</option>
          </select></label>
          <label>rotation<input type="number" step="any" key={`${info.name}-rotation-${info.rotation}`} defaultValue={info.rotation}
            onBlur={e => { if (e.target.value !== String(info.rotation)) onChangePath(info.name, { rotation: Number(e.target.value) }); }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
        </>}
        {pathFields.map(field => <label key={field}>{field}<input type="number" step="any"
          min={field.endsWith('Mix') ? 0 : undefined} max={field.endsWith('Mix') ? 1 : undefined}
          key={`${info.name}-${field}-${values[field]}`} defaultValue={values[field]}
          onBlur={e => { if (e.target.value !== String(values[field])) animation
            ? onKeyPath(info.name, pathChannel(field), { ...values, [field]: Number(e.target.value) })
            : onChangePath(info.name, { [field]: Number(e.target.value) }); }}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>)}
        {animation ? (['position', 'spacing', 'mix'] as const).map(channel => <div className="path-key-row" key={channel}>
          <button onClick={() => onKeyPath(info.name, channel, values)}>Key {channel}</button>
          <div className="key-list slot-key-list">{constraintTimeline(animation, 'path', info.name, channel).map(k => <span className="key-chip" key={String(k.time)}>
            <button onClick={() => onSeek(Number(k.time))}>{Math.round(Number(k.time) * doc.fps)}</button>
            <button aria-label={`Delete ${info.name} ${channel} key at frame ${Math.round(Number(k.time) * doc.fps)}`}
              onClick={() => onDeletePathKey(info.name, channel, Number(k.time))}>×</button>
          </span>)}</div>
        </div>) : <button onClick={() => onRemovePath(info.name)}>Delete path constraint</button>}
      </div>;
    })}
  </div>;
}
