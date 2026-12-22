import { useEffect, useState } from 'react';
import { constraintTimeline, type Raw } from '../core/constraint-values';
import type { Id } from '../core/ids';
import type { Animation, SkeletonDoc } from '../core/model';
import { BoneChips, PickButton, useLatest, type BonePick, type BonePicker } from './BonePick';
import { PathConstraintIcon, TransformConstraintIcon, UiIcon } from './icons';
import { IconButton } from './IconButton';
import { CheckChip, KeyChips, NumField } from './compact';
import { pathConstraints, pathValuesAt, type PathConstraintInfo, type PathKeyChannel } from '../core/path-constraint';
import { transformConstraints, transformMixAt, type TransformConstraintInfo, type TransformMix } from '../core/transform-constraint';

type TransformPatch = Partial<Pick<TransformConstraintInfo,
  'rotateMix' | 'translateMix' | 'scaleMix' | 'shearMix' | 'rotation' | 'x' | 'y' | 'scaleX' | 'scaleY' | 'shearY' | 'local' | 'relative'>>
  & { targetId?: Id };
type PathPatch = Partial<Pick<PathConstraintInfo,
  'position' | 'spacing' | 'rotateMix' | 'translateMix' | 'rotation' | 'positionMode' | 'spacingMode' | 'rotateMode'>>;

interface Props {
  doc: SkeletonDoc; animation: Animation | null; time: number; selectedBoneId: Id | null;
  kind?: 'transform' | 'path';
  /** Undefined keeps the full list; null shows no selected constraint. */
  selectedName?: string | null;
  create?: boolean;
  picker: BonePicker;
  onSelectBone(id: Id): void;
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

export function ConstraintPanel({ doc, animation, time, selectedBoneId, kind, selectedName, create = true, picker, onSelectBone, onAddTransform, onChangeTransform,
  onRemoveTransform, onKeyTransform, onDeleteTransformKey, onAddPathSlot, onAddPath, onChangePath,
  onRemovePath, onKeyPath, onDeletePathKey, onSeek }: Props) {
  const [targetBoneId, setTargetBoneId] = useState('');
  const [targetSlotId, setTargetSlotId] = useState('');
  const pathSlots = doc.slots.filter(slot => doc.skins.some(skin => skin.entries.some(entry =>
    entry.slotId === slot.id && entry.attachment.type === 'preserved' && entry.attachment.spineType === 'path')));
  const frameTime = Math.round(time * doc.fps) / doc.fps;
  const transforms = transformConstraints(doc), paths = pathConstraints(doc);
  const boneName = (id: Id | null | undefined) => doc.bones.find(b => b.id === id)?.name ?? '?';
  const latest = useLatest({ picker, onAddTransform, onChangeTransform, onSelectBone });
  const newKind = create ? kind : undefined;
  const bonePick: BonePick = {
    key: `new-${kind}-bone`, prompt: kind === 'path' ? 'Click the bone that will move along the path' : 'Click the bone that will follow the target',
    onPick: id => latest.current.onSelectBone(id),
  };
  const targetPick: BonePick = {
    key: 'new-transform-target', prompt: `Click the target bone that ${boneName(selectedBoneId)} will follow`,
    exclude: selectedBoneId ? [selectedBoneId] : [], onPick: id => latest.current.onAddTransform(id),
  };
  // As in Spine: a new transform constraint waits for a click on its target at once. Without a bone, a new
  // constraint first asks for the bone.
  useEffect(() => {
    if (!newKind) return;
    const pick = !selectedBoneId ? bonePick : newKind === 'transform' ? targetPick : null;
    if (!pick) return;
    latest.current.picker.start(pick);
    return () => latest.current.picker.cancel(pick.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newKind, selectedBoneId]);
  const boneStep = <div className="pick-step"><span className="step-dot">1</span><span className="row-label">Bone</span>
    <div className="pick-step-body">
      {selectedBoneId ? <BoneChips doc={doc} boneIds={[selectedBoneId]} onSelect={onSelectBone} /> : <em className="pick-empty">not chosen</em>}
      <PickButton compact picker={picker} pick={bonePick} label="Pick the bone to constrain" />
    </div></div>;
  return <div className="bone-properties constraint-panel">
    {kind !== 'path' && <><h2 className={`icon-heading${selectedName === undefined ? '' : ' quiet-heading'}`}><TransformConstraintIcon />Transform constraints<span className="count-badge">{transforms.length}</span></h2>
    {create && <div className="constraint-new">
      <p className="panel-help">A transform constraint makes a bone copy the rotation, position, scale or shear of a target bone.</p>
      {boneStep}
      <div className="pick-step"><span className="step-dot">2</span><span className="row-label">Target</span>
        <div className="pick-step-body">
          <PickButton picker={picker} pick={targetPick} label="Pick in viewport" waiting="Click the target bone…" disabled={!selectedBoneId} />
        </div></div>
      <div className="pick-step sub" title={selectedBoneId ? `${boneName(selectedBoneId)} follows a target` : 'Choose the bone that follows'}>
        <span className="row-label">or by name</span>
        <select aria-label="Transform target" title="Target bone" value={targetBoneId} disabled={!selectedBoneId} onChange={e => setTargetBoneId(e.target.value)}>
          <option value="">Target…</option>
          {doc.bones.filter(b => b.id !== selectedBoneId).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <IconButton icon="plus" label="+ Transform" title="Add transform constraint" disabled={!selectedBoneId || !targetBoneId}
          onClick={() => onAddTransform(targetBoneId)} />
      </div>
    </div>}
    {transforms.filter(info => selectedName === undefined || info.name === selectedName).map(info => {
      const mix = transformMixAt(info, animation, time);
      const keys = constraintTimeline(animation, 'transform', info.name);
      return <details className="constraint-item" key={info.name} data-constraint-kind="transform" data-constraint-name={info.name} open>
        <summary>{info.name}<small>{info.boneIds.map(boneName).join(', ')} → {boneName(info.targetId)}</small></summary>
        <h3 className="item-title"><span className="kind-label"><UiIcon name="transform" />Transform constraint</span><span className="list-name">{info.name}</span><small>→ {boneName(info.targetId)}</small>
          {animation
            ? <IconButton icon="key" label="Key transform" className={`key-btn${keys.some(k => k.time === frameTime) ? ' has-key' : ''}`}
              onClick={() => onKeyTransform(info.name, mix)} />
            : <IconButton icon="trash" label="Delete transform" onClick={() => onRemoveTransform(info.name)} />}</h3>
        {info.skinRequired && <p className="panel-help">Only in skins that include it.</p>}
        <div className="prop-row"><span className="row-label">Bones</span>
          <BoneChips doc={doc} boneIds={info.boneIds} onSelect={onSelectBone} /></div>
        <div className="prop-row"><span className="row-label">Target</span>
          <select aria-label={`${info.name} target`} value={info.targetId ?? ''} disabled={!!animation}
            onChange={e => onChangeTransform(info.name, { targetId: e.target.value })}>
            {doc.bones.filter(b => !info.boneIds.includes(b.id)).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <PickButton compact picker={picker} disabled={!!animation} label={`Pick ${info.name} target in the viewport`} pick={{
            key: `transform-target-${info.name}`, prompt: `Click the new target bone for ${info.name}`, exclude: info.boneIds,
            onPick: id => latest.current.onChangeTransform(info.name, { targetId: id }),
          }} /></div>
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
    {kind !== 'transform' && <><h2 className={`icon-heading${selectedName === undefined ? '' : ' quiet-heading'}`}><PathConstraintIcon />Path constraints<span className="count-badge">{paths.length}</span></h2>
    {create && <div className="constraint-new">
      <p className="panel-help">A path constraint moves a bone along a path. The path is an attachment in a slot.</p>
      {boneStep}
      <div className="pick-step" title={selectedBoneId ? `${boneName(selectedBoneId)} moves along a path` : 'Choose the bone that moves along a path'}>
        <span className="step-dot">2</span><span className="row-label">Path</span>
        <div className="pick-step-body">
          <select aria-label="Path target" title="Path slot to follow" value={targetSlotId} disabled={!selectedBoneId} onChange={e => setTargetSlotId(e.target.value)}>
            <option value="">{pathSlots.length ? 'Path…' : 'No path yet'}</option>
            {pathSlots.map(slot => <option key={slot.id} value={slot.id}>{slot.name}</option>)}
          </select>
          <IconButton icon="plus" label="+ Path constraint" title="Add path constraint" disabled={!selectedBoneId || !targetSlotId}
            onClick={() => onAddPath(targetSlotId)} />
        </div></div>
      <div className="pick-step sub"><span className="row-label">or draw one</span>
        <button type="button" className="text-icon-btn" aria-label="+ Path slot" title="New path slot on the chosen bone" disabled={!selectedBoneId}
          onClick={() => onAddPathSlot(false)}><UiIcon name="path" />Open</button>
        <button type="button" className="text-icon-btn" aria-label="+ Closed path slot" title="New closed path slot on the chosen bone" disabled={!selectedBoneId}
          onClick={() => onAddPathSlot(true)}><UiIcon name="pathClosed" />Closed</button>
      </div>
    </div>}
    {paths.filter(info => selectedName === undefined || info.name === selectedName).map(info => {
      const values = pathValuesAt(info, animation, time);
      return <details className="constraint-item" key={info.name} data-constraint-kind="path" data-constraint-name={info.name} open>
        <summary>{info.name}<small>{info.boneIds.map(boneName).join(', ')} → {doc.slots.find(s=>s.id===info.targetSlotId)?.name}</small></summary>
        <h3 className="item-title"><span className="kind-label"><UiIcon name="path" />Path constraint</span><span className="list-name">{info.name}</span><small>→ {doc.slots.find(s => s.id === info.targetSlotId)?.name}</small>
          {!animation && <IconButton icon="trash" label="Delete path constraint" onClick={() => onRemovePath(info.name)} />}</h3>
        {info.skinRequired && <p className="panel-help">Only in skins that include it.</p>}
        <div className="prop-row"><span className="row-label">Bones</span>
          <BoneChips doc={doc} boneIds={info.boneIds} onSelect={onSelectBone} /></div>
        <div className="prop-row"><span className="row-label">Path</span>
          <span className="prop-value">{doc.slots.find(s => s.id === info.targetSlotId)?.name ?? '?'}</span></div>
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
