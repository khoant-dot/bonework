import { useEffect, useState } from 'react';
import { ikConstraints, ikStateAt, type IkPoseValues } from '../core/ik';
import type { Id } from '../core/ids';
import type { Animation, SkeletonDoc } from '../core/model';
import { BoneChips, PickButton, useLatest, type BonePick, type BonePicker } from './BonePick';
import { IkConstraintIcon, UiIcon } from './icons';
import { IconButton } from './IconButton';
import { CheckChip, KeyChips, NumField } from './compact';

interface Props {
  doc: SkeletonDoc;
  animation: Animation | null;
  /** The bone a new chain starts at. */
  selectedBoneId: Id | null;
  /** The second bone of a new chain, when two bones were selected. */
  initialChildId?: Id | null;
  /** Undefined keeps the full list; null shows no selected constraint. */
  selectedName?: string | null;
  create?: boolean;
  time: number;
  picker: BonePicker;
  onSelectBone(id: Id): void;
  onAdd(bones: Id[], target: Id): void;
  /** IK onto a new target bone at a world point. */
  onAddAt(bones: Id[], world: readonly [number, number]): void;
  onChange(name: string, patch: { mix?: number; bendPositive?: boolean; targetId?: Id; boneIds?: Id[];
    compress?: boolean; stretch?: boolean; uniform?: boolean; softness?: number }): void;
  onRemove(name: string): void;
  onKey(name: string, values: IkPoseValues): void;
  onDeleteKey(name: string, time: number): void;
  onSeek(time: number): void;
}

/** The bones and everything below them: an IK target has to be outside the chain it moves. */
function withDescendants(doc: SkeletonDoc, boneIds: readonly Id[]): Id[] {
  const inside = new Set(boneIds);
  // Bones come parent first, so one pass finds every descendant.
  for (const bone of doc.bones) if (bone.parentId !== null && inside.has(bone.parentId)) inside.add(bone.id);
  return [...inside];
}

export function IkPanel({ doc, animation, selectedBoneId, initialChildId = null, selectedName, create = true, time, picker, onSelectBone,
  onAdd, onAddAt, onChange, onRemove, onKey, onDeleteKey, onSeek }: Props) {
  const [childId, setChildId] = useState(initialChildId ?? '');
  const [targetId, setTargetId] = useState('');
  const children = doc.bones.filter(b => b.parentId === selectedBoneId);
  const constraints = ikConstraints(doc);
  const raw = doc.extras.ik ?? [];
  const boneName = (id: Id) => doc.bones.find(b => b.id === id)?.name ?? '?';
  const frameTime = Math.round(time * doc.fps) / doc.fps;
  const chain = selectedBoneId ? (childId ? [selectedBoneId, childId] : [selectedBoneId]) : [];
  const outside = withDescendants(doc, chain);
  const latest = useLatest({ picker, chain, onAdd, onAddAt, onChange, onSelectBone });
  const bonePick: BonePick = {
    key: 'new-ik-bone', prompt: 'Click the bone that the IK will move',
    onPick: id => latest.current.onSelectBone(id),
  };
  const targetPick: BonePick = {
    key: 'new-ik-target', exclude: outside,
    prompt: `Click the target bone for ${chain.map(boneName).join(' → ')}${animation ? '' : ', or empty space to make a new target bone'}`,
    onPick: id => latest.current.onAdd(latest.current.chain, id),
    ...(animation ? {} : { onEmpty: world => latest.current.onAddAt(latest.current.chain, world) }),
  };
  // As in Spine: a new IK waits for a click on its target at once. Without a bone it first asks for that.
  useEffect(() => {
    if (!create) return;
    const pick = selectedBoneId ? targetPick : bonePick;
    latest.current.picker.start(pick);
    return () => latest.current.picker.cancel(pick.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [create, selectedBoneId, childId, !animation]);
  return <div className="bone-properties ik-panel">
    <h2 className={`icon-heading${selectedName === undefined ? '' : ' quiet-heading'}`}><IkConstraintIcon />IK constraints<span className="count-badge">{constraints.length}</span></h2>
    {create && <div className="constraint-new">
      <p className="panel-help">An IK constraint turns one bone, or a chain of two, so that it reaches for a target bone.</p>
      <div className="pick-step"><span className="step-dot">1</span><span className="row-label">Bones</span>
        <div className="pick-step-body">
          {selectedBoneId ? <BoneChips doc={doc} boneIds={chain} separator="→" onSelect={onSelectBone} /> : <em className="pick-empty">not chosen</em>}
          <PickButton compact picker={picker} pick={bonePick} label="Pick the bone to constrain" />
        </div></div>
      <div className="pick-step sub"><span className="row-label">Chain</span>
        <select aria-label="IK second bone" title="Add a child bone for a two-bone chain, such as thigh and shin" value={childId} disabled={!selectedBoneId}
          onChange={e => setChildId(e.target.value)}>
          <option value="">1 bone</option>
          {children.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select></div>
      <div className="pick-step"><span className="step-dot">2</span><span className="row-label">Target</span>
        <div className="pick-step-body">
          <PickButton picker={picker} pick={targetPick} label="Pick in viewport" waiting="Click the target bone…" disabled={!selectedBoneId} />
        </div></div>
      <div className="pick-step sub" title={selectedBoneId ? `New IK on ${boneName(selectedBoneId)}` : 'Choose the first bone of the chain'}>
        <span className="row-label">or by name</span>
        <select aria-label="IK target" title="Target bone" value={targetId} disabled={!selectedBoneId} onChange={e => setTargetId(e.target.value)}>
          <option value="">Target…</option>
          {doc.bones.filter(b => !outside.includes(b.id)).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <IconButton icon="plus" label="+ IK" title="Add IK constraint" disabled={!selectedBoneId || !targetId}
          onClick={() => selectedBoneId && onAdd(chain, targetId)} />
      </div>
    </div>}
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
        <h3 className="item-title"><span className="kind-label"><UiIcon name="ik" />IK constraint</span><span className="list-name">{ik.name}</span>
          <small>{ik.boneIds.map(boneName).join(' → ')}</small>
          {animation
            ? <IconButton icon="key" label="Key IK" className={`key-btn${list.some(k => Math.abs(k.time - frameTime) < 1e-8) ? ' has-key' : ''}`}
              onClick={() => onKey(ik.name, values)} />
            : <IconButton icon="trash" label="Delete IK" onClick={() => onRemove(ik.name)} />}</h3>
        {(!ik.supported || ik.skinRequired) && <p className="panel-help">
          {!ik.supported ? 'This imported chain cannot be previewed.' : 'Only in skins that include it.'}</p>}
        <div className="prop-row"><span className="row-label">Bones</span>
          <BoneChips doc={doc} boneIds={ik.boneIds} separator="→" onSelect={onSelectBone} /></div>
        {!animation && <div className="prop-row"><span className="row-label">Chain</span>
          <select aria-label={`${ik.name} second bone`} title="Add a child bone for a two-bone chain, such as thigh and shin" value={ik.boneIds[1] ?? ''}
            onChange={e => onChange(ik.name, { boneIds: e.target.value ? [ik.boneIds[0], e.target.value] : [ik.boneIds[0]] })}>
            <option value="">1 bone</option>
            {doc.bones.filter(b => b.parentId === ik.boneIds[0] && !withDescendants(doc, [b.id]).includes(ik.targetId))
              .map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select></div>}
        <div className="prop-row"><span className="row-label">Target</span>
          <select aria-label={`${ik.name} target`} value={ik.targetId} disabled={!!animation}
            onChange={e => onChange(ik.name, { targetId: e.target.value })}>
            {doc.bones.filter(b => b.id === ik.targetId || !withDescendants(doc, ik.boneIds).includes(b.id))
              .map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <PickButton compact picker={picker} disabled={!!animation} label={`Pick ${ik.name} target in the viewport`} pick={{
            key: `ik-target-${ik.name}`, prompt: `Click the new target bone for ${ik.name}`, exclude: withDescendants(doc, ik.boneIds),
            onPick: id => latest.current.onChange(ik.name, { targetId: id }),
          }} /></div>
        <div className="field-grid">
          <NumField label="Mix" name={`${ik.name} mix`} value={mix} min={0} max={1} step="0.05" onCommit={value => { if (value !== mix) set({ mix: value }); }} />
          <NumField label="Soft" name={`${ik.name} softness`} value={values.softness} min={0} disabled={ik.boneIds.length !== 2}
            title={animation ? 'Slows the chain down before it is stretched out. Spine 3.8.75 leaves softness keys out when it exports a project itself; the exports of Bonework keep them.'
              : 'Slows the chain down before it is stretched out'}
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
