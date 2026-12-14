import { useState } from 'react';
import { constraintTimeline, type Raw } from '../core/constraint-values';
import type { Id } from '../core/ids';
import type { Animation, SkeletonDoc } from '../core/model';
import { PathConstraintIcon, TransformConstraintIcon } from './icons';
import { IconButton } from './IconButton';
import { CheckChip, KeyChips, NumField } from './compact';
import { pathConstraints, pathValuesAt, type PathConstraintInfo, type PathKeyChannel } from '../core/path-constraint';
import { transformConstraints, transformMixAt, type TransformConstraintInfo, type TransformMix } from '../core/transform-constraint';

type TransformPatch = Partial<Pick<TransformConstraintInfo,
  'rotateMix' | 'translateMix' | 'scaleMix' | 'shearMix' | 'rotation' | 'x' | 'y' | 'scaleX' | 'scaleY' | 'shearY' | 'local' | 'relative'>>;
type PathPatch = Partial<Pick<PathConstraintInfo,
  'position' | 'spacing' | 'rotateMix' | 'translateMix' | 'rotation' | 'positionMode' | 'spacingMode' | 'rotateMode'>>;

interface Props {
  doc: SkeletonDoc; animation: Animation | null; time: number; selectedBoneId: Id | null;
  kind?: 'transform' | 'path';
  /** Undefined keeps the full list; null shows no selected constraint. */
  selectedName?: string | null;
  create?: boolean;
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

export function ConstraintPanel({ doc, animation, time, selectedBoneId, kind, selectedName, create = true, onAddTransform, onChangeTransform,
  onRemoveTransform, onKeyTransform, onDeleteTransformKey, onAddPathSlot, onAddPath, onChangePath,
  onRemovePath, onKeyPath, onDeletePathKey, onSeek }: Props) {
  const [targetBoneId, setTargetBoneId] = useState('');
  const [targetSlotId, setTargetSlotId] = useState('');
  const pathSlots = doc.slots.filter(slot => doc.skins.some(skin => skin.entries.some(entry =>
    entry.slotId === slot.id && entry.attachment.type === 'preserved' && entry.attachment.spineType === 'path')));
  const frameTime = Math.round(time * doc.fps) / doc.fps;
  const transforms = transformConstraints(doc), paths = pathConstraints(doc);
  const boneName = (id: Id | null | undefined) => doc.bones.find(b => b.id === id)?.name ?? '?';
  return <div className="bone-properties constraint-panel">
    {kind !== 'path' && <><h2 className="icon-heading"><TransformConstraintIcon />Transform constraints<span className="count-badge">{transforms.length}</span></h2>
    {create && <><p className="panel-help">Copy transforms from a target. Following bone: {boneName(selectedBoneId)}. Select a target below.</p>
    <div className="create-row" title={selectedBoneId ? `${boneName(selectedBoneId)} follows a target` : 'Select the bone that follows'}>
      <select aria-label="Transform target" title="Target bone" value={targetBoneId} disabled={!selectedBoneId} onChange={e => setTargetBoneId(e.target.value)}>
        <option value="">Target…</option>
        {doc.bones.filter(b => b.id !== selectedBoneId).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
      <IconButton icon="plus" label="+ Transform" title="Add transform constraint" disabled={!selectedBoneId || !targetBoneId}
        onClick={() => onAddTransform(targetBoneId)} />
    </div></>}
    {transforms.filter(info => selectedName === undefined || info.name === selectedName).map(info => {
      const mix = transformMixAt(info, animation, time);
      const keys = constraintTimeline(animation, 'transform', info.name);
      return <details className="constraint-item" key={info.name} data-constraint-kind="transform" data-constraint-name={info.name} open>
        <summary>{info.name}<small>{info.boneIds.map(boneName).join(', ')} → {boneName(info.targetId)}</small></summary>
        <h3 className="item-title"><span className="list-name">{info.name}</span><small>→ {boneName(info.targetId)}</small>
          {animation
            ? <IconButton icon="key" label="Key transform" className={`key-btn${keys.some(k => k.time === frameTime) ? ' has-key' : ''}`}
              onClick={() => onKeyTransform(info.name, mix)} />
            : <IconButton icon="trash" label="Delete transform" onClick={() => onRemoveTransform(info.name)} />}</h3>
        {info.skinRequired && <p className="panel-help">Only in skins that include it.</p>}
        <div className="field-grid mix-grid">{transformMixFields.map(field => <NumField key={field} label={MIX_LABEL[field]} name={field}
          value={mix[field]} min={0} max={1} step="0.05" onCommit={value => animation
            ? onKeyTransform(info.name, { ...mix, [field]: value }) : onChangeTransform(info.name, { [field]: value })} />)}</div>
        {!animation && <>
          <div className="chip-row">
            <CheckChip label="Local" name={`${info.name} local`} checked={info.local} onChange={local => onChangeTransform(info.name, { local })} />
            <CheckChip label="Relative" name={`${info.name} relative`} checked={info.relative} onChange={relative => onChangeTransform(info.name, { relative })} />
          </div>
          <details className="sub-details"><summary>Offset</summary>
            <div className="field-grid">{offsets.map(field => <NumField key={field} label={OFFSET_LABEL[field]} name={field} value={info[field]}
              onCommit={value => onChangeTransform(info.name, { [field]: value })} />)}</div>
          </details>
        </>}
        {animation && <KeyChips times={keys.map(k => Number(k.time))} fps={doc.fps} onSeek={onSeek}
          deleteLabel={frame => `Delete ${info.name} transform key at frame ${frame}`} onDelete={t => onDeleteTransformKey(info.name, t)} />}
      </details>;
    })}</>}
    {kind !== 'transform' && <><h2 className="icon-heading"><PathConstraintIcon />Path constraints<span className="count-badge">{paths.length}</span></h2>
    {create && <><p className="panel-help">Move {boneName(selectedBoneId)} along a path slot. Create a path or choose an existing one.</p>
    <div className="create-row" title={selectedBoneId ? `${boneName(selectedBoneId)} moves along a path` : 'Select the bone that moves along a path'}>
      <IconButton icon="path" label="+ Path slot" title="New path slot" disabled={!selectedBoneId} onClick={() => onAddPathSlot(false)} />
      <IconButton icon="pathClosed" label="+ Closed path slot" title="New closed path slot" disabled={!selectedBoneId} onClick={() => onAddPathSlot(true)} />
      <select aria-label="Path target" title="Path slot to follow" value={targetSlotId} disabled={!selectedBoneId} onChange={e => setTargetSlotId(e.target.value)}>
        <option value="">Path…</option>
        {pathSlots.map(slot => <option key={slot.id} value={slot.id}>{slot.name}</option>)}
      </select>
      <IconButton icon="plus" label="+ Path constraint" title="Add path constraint" disabled={!selectedBoneId || !targetSlotId}
        onClick={() => onAddPath(targetSlotId)} />
    </div></>}
    {paths.filter(info => selectedName === undefined || info.name === selectedName).map(info => {
      const values = pathValuesAt(info, animation, time);
      return <details className="constraint-item" key={info.name} data-constraint-kind="path" data-constraint-name={info.name} open>
        <summary>{info.name}<small>{info.boneIds.map(boneName).join(', ')} → {doc.slots.find(s=>s.id===info.targetSlotId)?.name}</small></summary>
        <h3 className="item-title"><span className="list-name">{info.name}</span><small>→ {doc.slots.find(s => s.id === info.targetSlotId)?.name}</small>
          {!animation && <IconButton icon="trash" label="Delete path constraint" onClick={() => onRemovePath(info.name)} />}</h3>
        {info.skinRequired && <p className="panel-help">Only in skins that include it.</p>}
        {!animation && <div className="mode-grid">
          <label title="Position mode"><span>Pos</span><select aria-label="Position mode" value={info.positionMode} onChange={e => onChangePath(info.name,
            { positionMode: e.target.value as PathConstraintInfo['positionMode'] })}>
            <option value="fixed">fixed</option><option value="percent">percent</option>
          </select></label>
          <label title="Spacing mode"><span>Space</span><select aria-label="Spacing mode" value={info.spacingMode} onChange={e => onChangePath(info.name,
            { spacingMode: e.target.value as PathConstraintInfo['spacingMode'] })}>
            <option value="fixed">fixed</option><option value="length">length</option><option value="percent">percent</option>
          </select></label>
          <label title="Rotate mode"><span>Rotate</span><select aria-label="Rotate mode" value={info.rotateMode} onChange={e => onChangePath(info.name,
            { rotateMode: e.target.value as PathConstraintInfo['rotateMode'] })}>
            <option value="tangent">tangent</option><option value="chain">chain</option><option value="chainScale">chain scale</option>
          </select></label>
          <NumField label="Offset" name="rotation" value={info.rotation} onCommit={rotation => onChangePath(info.name, { rotation })} />
        </div>}
        <div className="field-grid mix-grid">{pathFields.map(field => <NumField key={field} label={PATH_LABEL[field]} name={field}
          value={values[field]} min={field.endsWith('Mix') ? 0 : undefined} max={field.endsWith('Mix') ? 1 : undefined}
          onCommit={value => animation ? onKeyPath(info.name, pathChannel(field), { ...values, [field]: value })
            : onChangePath(info.name, { [field]: value })} />)}</div>
        {animation && (['position', 'spacing', 'mix'] as const).map(channel => {
          const keys = constraintTimeline(animation, 'path', info.name, channel);
          return <div className="path-key-row" key={channel}>
            <IconButton icon="key" label={`Key ${channel}`} className={`key-btn${keys.some(k => k.time === frameTime) ? ' has-key' : ''}`}
              onClick={() => onKeyPath(info.name, channel, values)} /><span className="row-label">{channel}</span>
            <KeyChips times={keys.map(k => Number(k.time))} fps={doc.fps} onSeek={onSeek}
              deleteLabel={frame => `Delete ${info.name} ${channel} key at frame ${frame}`} onDelete={t => onDeletePathKey(info.name, channel, t)} />
          </div>;
        })}
      </details>;
    })}</>}
  </div>;
}

const MIX_LABEL: Record<TransformMix, string> = { rotateMix: 'Rot', translateMix: 'Move', scaleMix: 'Scale', shearMix: 'Shear' };
const OFFSET_LABEL: Record<typeof offsets[number], string> = { rotation: 'R', x: 'X', y: 'Y', scaleX: 'SX', scaleY: 'SY', shearY: 'Sh' };
const PATH_LABEL: Record<typeof pathFields[number], string> = { position: 'Pos', spacing: 'Space', rotateMix: 'Rot', translateMix: 'Move' };
