import { ConstraintManager } from './ConstraintManager';
import { ArtworkThumbnail } from './ArtworkThumbnail';
import { SkinLayers, SkinArtwork } from './SkinLayers';
import type { RgbaImage } from '../io/image';
import { constraintList, type ConstraintKind } from '../core/constraint-order';
import { eventDefinitions } from '../core/events';
import { ProjectFolder } from './ProjectFolder';
import { HelpButton } from './HelpWindow';
import './project-tree.css';
import { TransformFields } from './TransformFields';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Id } from '../core/ids';
import { IconButton } from './IconButton';
import type { RGBA } from '../core/color';
import { LINEAR, type Animation, type BlendMode, type Bone, type Curve, type RegionAttachment, type SkeletonDoc, type Skin } from '../core/model';
import { parseCurveJson } from '../io/spine-json/curves';
import { twoColorKeys } from '../core/two-color';
import type { LocalTransform, SlotState } from '../core/pose';
import type { BoneChannel } from '../core/edit-animation';
import { SlotPanel, type MeshWeightActions } from './SlotPanel';
import { CurvePanel } from './CurvePanel';
import { IkPanel } from './IkPanel';
import { EventPanel } from './EventPanel';
import { AnimationActions } from './AnimationActions';
import { SkinMembershipPanel } from './SkinMembershipPanel';
import { SkinActions } from './SkinActions';
import { activeBoneFlags } from '../core/skin-activation';
import { BoneTree } from './BoneTree';
import { BoneActions } from './BoneActions';
import { AnimationIcon, AttachmentIcon, SetupPoseIcon, SlotIcon, UiIcon, type UiIconName } from './icons';
import { animationDuration } from '../core/animation';
import { attachmentKind, slotNodes } from '../core/slot-tree';
import { ownSkinEntry } from '../core/lookup';
import { ConstraintPanel } from './ConstraintPanel';
import type { PathKeyChannel } from '../core/path-constraint';
import type { Raw } from '../core/constraint-values';
import type { changePathConstraint } from '../core/path-constraint';
import type { changeTransformConstraint, TransformMix } from '../core/transform-constraint';
import type { changeIkConstraint } from '../core/edit-ik';
import type { IkPoseValues } from '../core/ik';
import type { PathPaintOptions } from '../core/edit-path';
import type { EventValues } from '../core/events';

interface Props {
  onMoveConstraint(kind:ConstraintKind,name:string,delta:-1|1):void;
  showTree: boolean;
  showTransform: boolean;
  selectedBoneIds: readonly Id[];
  onToggleBone(id: Id): void;
  autoKey: boolean;
  animations: readonly Animation[];
  selected: Id | null;
  onSelect(id: Id | null): void;
  warnings: readonly string[];
  doc: SkeletonDoc;
  skin: Skin;
  previewSkin: Skin;
  images: ReadonlyMap<string, RgbaImage>;
  pinnedSkinIds: readonly Id[];
  onChangeSkinPins(ids: Id[]): void;
  onSelectSkin(id: Id): void;
  onRenameSkin(name: string): void;
  onDuplicateSkin(name: string, copyKeys: boolean): void;
  onDeleteSkin(): void;
  selectedBoneId: Id | null;
  onSelectBone(id: Id): void;
  onReparentBone(id: Id, parentId: Id): void;
  onChangeBone(patch: Partial<Pick<Bone, 'name' | 'x' | 'y' | 'length' | 'rotation' | 'scaleX' | 'scaleY' | 'shearX' | 'shearY' | 'transformMode'>>): void;
  animatedLocal: LocalTransform | null;
  time: number;
  onCreateAnimation(): void;
  onRenameAnimation(name: string): void;
  onDuplicateAnimation(name: string): void;
  onDeleteAnimation(): void;
  onChangeSkinMembership(doc: SkeletonDoc): void;
  onKeyBone(channel: BoneChannel, patch?: Partial<LocalTransform>): void;
  onPreviewBone(channel: BoneChannel, patch: Partial<LocalTransform>): void;
  onSeekKey(time: number): void;
  selectedSlotId: Id | null;
  onSelectSlot(id: Id): void;
  onChangeSlotSetup(patch: { attachmentName?: string | null; blend?: BlendMode; color?: RGBA; darkColor?: RGBA | null }): void;
  onChangeRegion(skinId: Id, key: string,
    patch: Partial<Pick<RegionAttachment, 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY' | 'width' | 'height'>>): void;
  activeAttachmentKey: string | null;
  onKeySlotAttachment(name: string | null): void;
  onDeleteSlotKey(time: number): void;
  activeSlotColor: RGBA | null;
  activeSlotDarkColor: RGBA | null;
  onChangeSlotColor(color: RGBA): void;
  onToggleSlotDarkColor(enabled: boolean): void;
  onChangeSlotDarkColor(color: RGBA): void;
  onKeySlotColor(): void;
  onKeySlotTwoColor(): void;
  onDeleteSlotColorKey(time: number): void;
  onDeleteSlotTwoColorKey(time: number): void;
  drawOrder: readonly Id[];
  slotStates?: readonly SlotState[];
  onMoveSlotOrder(slotId: Id, direction: -1 | 1): void;
  onKeyDrawOrder(): void;
  onDeleteDrawOrderKey(time: number): void;
  onReplaceSkinImage(): void;
  selectedCurveKey: { boneId: Id; channel: BoneChannel; time: number } | null;
  onChangeCurve(curve: Curve): void;
  selectedColorCurveKey: { slotId: Id; time: number; kind?: 'color' | 'twoColor' } | null;
  onChangeColorCurve(curve: Curve): void;
  meshEdit: boolean;
  pathPaint: PathPaintOptions | null;
  onPathPaintChange(options: PathPaintOptions | null): void;
  selectedMeshVertex: number | null;
  onSelectMeshVertex(vertex: number | null): void;
  onToggleMeshEdit(): void;
  onConvertMesh(skinId: Id, key: string): void;
  onMoveMeshVertex(skinId: Id, key: string, vertex: number, x: number, y: number): void;
  onMovePathVertex(skinId: Id, key: string, vertex: number, x: number, y: number): void;
  onInsertMeshVertex(skinId: Id, key: string): void;
  onDeleteMeshVertex(skinId: Id, key: string): void;
  onKeyDeform(skinId: Id, key: string): void;
  onEditDeformVertex(skinId: Id, key: string, vertex: number, x: number, y: number): void;
  onDeleteDeformKey(skinId: Id, key: string, time: number): void;
  onCreateLinkedMesh(sourceSkinId: Id, sourceKey: string, key: string, image: string, inheritDeform: boolean): void;
  onBindMesh(skinId: Id, key: string, boneId: Id): void;
  onAddInfluence(skinId: Id, key: string, vertex: number, boneId: Id): void;
  onChangeInfluence(skinId: Id, key: string, vertex: number, boneId: Id, patch: { weight?: number; x?: number; y?: number }): void;
  onRemoveInfluence(skinId: Id, key: string, vertex: number, boneId: Id): void;
  onMeshWeights: MeshWeightActions;
  onCreateSkin(): void;
  onSetSkinImage(key: string): void;
  onCopySkinAttachment(key: string): void;
  onRemoveSkinAttachment(skinId: Id, key: string): void;
  onAddIk(bones: Id[], target: Id): void;
  onChangeIk(name: string, patch: Parameters<typeof changeIkConstraint>[2]): void;
  onRemoveIk(name: string): void;
  onKeyIk(name: string, values: IkPoseValues): void;
  onDeleteIkKey(name: string, time: number): void;
  onAddEvent(): void;
  onChangeEvent(name: string, patch: Partial<EventValues>): void;
  onRemoveEvent(name: string): void;
  onKeyEvent(name: string, patch?: Partial<EventValues>): void;
  onDeleteEventKey(name: string, time: number): void;
  onAddTransform(targetId: Id): void;
  onChangeTransform(name: string, patch: Parameters<typeof changeTransformConstraint>[2]): void;
  onRemoveTransform(name: string): void;
  onKeyTransform(name: string, mix: Record<TransformMix, number>): void;
  onDeleteTransformKey(name: string, time: number): void;
  onAddPathSlot(closed: boolean): void;
  onAddPolygon(type: 'clipping' | 'boundingbox'): void;
  onChangePolygonEnd(skinId: Id, key: string, end: string): void;
  onAddPath(targetSlotId: Id): void;
  onChangePath(name: string, patch: Parameters<typeof changePathConstraint>[2]): void;
  onRemovePath(name: string): void;
  onKeyPath(name: string, channel: PathKeyChannel, values: Raw): void;
  onDeletePathKey(name: string, channel: PathKeyChannel, time: number): void;
  onDuplicateBone(id: Id): void;
  onDeleteBone(id: Id): void;
  onRenameBone(id: Id, name: string): void;
  onRenameSlot(name: string): void;
  onRenameSlotById(slotId: Id, name: string): void;
  onDuplicateSlot(): void;
  onDeleteSlot(): void;
  onRenameAttachment(key: string, name: string): void;
  onRenameAttachmentById(slotId: Id, key: string, name: string): void;
  onDeleteAttachment(skinId: Id, key: string): void;
  renameToken: number;
  onRequestRename(): void;
  /** The attachment chosen for editing on the selected slot (null when the slot's shown image is the target). */
  selectedAttachmentKey: string | null;
  onSelectAttachment(slotId: Id, key: string): void;
  onToggleAttachmentVisible(slotId: Id, key: string): void;
}

const setupRows: { label: string; icon: UiIconName; fields: ('x' | 'y' | 'length' | 'rotation' | 'scaleX' | 'scaleY' | 'shearX' | 'shearY')[] }[] = [
  { label: 'Rotate', icon: 'rotate', fields: ['rotation'] },
  { label: 'Translate', icon: 'translate', fields: ['x', 'y'] },
  { label: 'Scale', icon: 'scale', fields: ['scaleX', 'scaleY'] },
  { label: 'Shear', icon: 'shear', fields: ['shearX', 'shearY'] },
  { label: 'Length', icon: 'bone', fields: ['length'] },
];
/** Transform values as shown: at most 4 decimals, so a pose sampled between frames does not print 16 digits. */
const shown = (value: number) => String(Math.round(value * 10000) / 10000);
type PropertySection = 'slots' | 'skins' | 'constraints' | 'events';
const CHANNEL_ICON: Record<BoneChannel, UiIconName> = { translate: 'translate', rotate: 'rotate', scale: 'scale', shear: 'shear' };
const channels: { name: BoneChannel; fields: (keyof LocalTransform)[] }[] = [
  { name: 'translate', fields: ['x', 'y'] },
  { name: 'rotate', fields: ['rotation'] },
  { name: 'scale', fields: ['scaleX', 'scaleY'] },
  { name: 'shear', fields: ['shearX', 'shearY'] },
];

export function Sidebar({ onMoveConstraint, animations, selected, onSelect, warnings, doc, skin, previewSkin, images, pinnedSkinIds, onChangeSkinPins, selectedBoneId, onSelectBone, onChangeBone,
  showTree, showTransform, selectedBoneIds, onToggleBone, onReparentBone, autoKey,
  animatedLocal, time, onCreateAnimation, onRenameAnimation, onDuplicateAnimation, onDeleteAnimation,
  onChangeSkinMembership,
  onSelectSkin, onRenameSkin, onDuplicateSkin, onDeleteSkin,
  onKeyBone, onPreviewBone, onSeekKey, selectedSlotId, onSelectSlot,
  onChangeSlotSetup, onChangeRegion, activeAttachmentKey, onKeySlotAttachment, onDeleteSlotKey,
  activeSlotColor, activeSlotDarkColor, onChangeSlotColor, onToggleSlotDarkColor, onChangeSlotDarkColor, onKeySlotColor, onKeySlotTwoColor, onDeleteSlotColorKey, onDeleteSlotTwoColorKey,
  drawOrder, slotStates, onMoveSlotOrder, onKeyDrawOrder, onDeleteDrawOrderKey, onReplaceSkinImage,
  selectedCurveKey, onChangeCurve, selectedColorCurveKey, onChangeColorCurve,
  meshEdit, pathPaint, onPathPaintChange, selectedMeshVertex, onSelectMeshVertex, onToggleMeshEdit,
  onConvertMesh, onMoveMeshVertex, onMovePathVertex, onInsertMeshVertex, onDeleteMeshVertex,
  onAddIk, onChangeIk, onRemoveIk, onKeyIk, onDeleteIkKey,
  onKeyDeform, onEditDeformVertex, onDeleteDeformKey,
  onAddEvent, onChangeEvent, onRemoveEvent, onKeyEvent, onDeleteEventKey, onCreateLinkedMesh,
  onBindMesh, onAddInfluence, onChangeInfluence, onRemoveInfluence, onMeshWeights, onCreateSkin, onSetSkinImage, onCopySkinAttachment, onRemoveSkinAttachment,
  onAddTransform, onChangeTransform, onRemoveTransform, onKeyTransform, onDeleteTransformKey,
  onAddPolygon, onChangePolygonEnd, onAddPathSlot, onAddPath, onChangePath, onRemovePath, onKeyPath, onDeletePathKey,
  onDuplicateBone, onDeleteBone, onRenameBone, onRenameSlot, onRenameSlotById, onDuplicateSlot, onDeleteSlot, onRenameAttachment, onRenameAttachmentById, onDeleteAttachment,
  renameToken, onRequestRename,
  selectedAttachmentKey, onSelectAttachment, onToggleAttachmentVisible }: Props) {
  const [section, setSection] = useState<PropertySection>('slots');
  const [expanded, setExpanded] = useState({ slots: true, skins: false, constraints: false, events: false });
  const [constraint, setConstraint] = useState<{ kind: ConstraintKind; name: string } | null>(null);
  const [newKind, setNewKind] = useState<ConstraintKind>('ik');
  const [creating, setCreating] = useState<ConstraintKind | null>(null);
  const [eventName, setEventName] = useState<string | null>(null);
  const pendingConstraint = useRef<{ kind: ConstraintKind; names: Set<string> } | null>(null);
  const pendingEvent = useRef<Set<string> | null>(null);
  const constraints = constraintList(doc), events = eventDefinitions(doc);
  const chooseSection = (next: PropertySection) => {
    setSection(next); setExpanded(previous => ({ ...previous, [next]: true }));
  };
  useEffect(() => { if (selectedSlotId) chooseSection('slots'); }, [selectedSlotId, selectedAttachmentKey]);
  useEffect(() => {
    const pending = pendingConstraint.current;
    if (pending) {
      const added = constraints.find(item => item.kind === pending.kind && !pending.names.has(item.name));
      if (added) { setConstraint({ kind: added.kind, name: added.name }); setCreating(null); pendingConstraint.current = null; chooseSection('constraints'); }
    }
    if (constraint && !constraints.some(item => item.kind === constraint.kind && item.name === constraint.name)) setConstraint(null);
    if (pendingEvent.current) {
      const added = events.find(item => !pendingEvent.current!.has(item.name));
      if (added) { setEventName(added.name); pendingEvent.current = null; chooseSection('events'); }
    }
    if (eventName && !events.some(item => item.name === eventName)) setEventName(null);
  }, [doc.extras]);
  const addConstraint = (kind: ConstraintKind, add: () => void) => {
    pendingConstraint.current = { kind, names: new Set(constraints.filter(item => item.kind === kind).map(item => item.name)) };
    add();
  };
  const activeConstraint = constraint && constraints.find(item => item.kind === constraint.kind && item.name === constraint.name);
  const constraintKind = creating ?? activeConstraint?.kind;
  const propertyTitle = section === 'skins' ? `Skin · ${skin.name}` : section === 'events' ? `Event · ${eventName ?? 'Select an event'}`
    : section === 'constraints' ? creating ? `New ${creating === 'ik' ? 'IK' : creating} constraint` : activeConstraint?.name ?? 'Constraints'
    : 'Slot & attachment';
  const bone = doc.bones.find(b => b.id === selectedBoneId);
  const activeBones = activeBoneFlags(doc, previewSkin);
  const animation = animations.find(a => a.id === selected);
  // A malformed animation must not take the whole list down with it, so a failed measurement just drops the badge.
  const frameCount = (a: Animation): number | null => { try { return Math.round(animationDuration(a) * doc.fps); } catch { return null; } };
  const slotsByBone = useMemo(() => new Map(doc.bones.map(bone =>
    [bone.id, slotNodes(doc, previewSkin, bone.id)])), [doc, previewSkin]);
  const layersById = useMemo(() => new Map(doc.slots.map((slot, index) => {
    const state = slotStates?.[index];
    const key = state ? state.attachmentKey : slot.attachmentName;
    const entry = key === null ? undefined : ownSkinEntry(previewSkin, slot.id, key)
      ?? ownSkinEntry(doc.skins[0], slot.id, key);
    return [slot.id, { slot, entry }];
  })), [doc.slots, doc.skins, previewSkin, slotStates]);
  const timelines = bone && animation ? animation.bones?.[bone.id] : undefined;
  const curveKeys = selectedCurveKey ? animation?.bones?.[selectedCurveKey.boneId]?.[selectedCurveKey.channel] : undefined;
  const curveIndex = curveKeys?.findIndex(key => Math.abs(key.time - selectedCurveKey!.time) < 1e-8) ?? -1;
  const colorCurveKeys = selectedColorCurveKey && animation
    ? (selectedColorCurveKey.kind === 'twoColor'
      ? twoColorKeys(animation, selectedColorCurveKey.slotId).map(key => {
        let parsed: Curve = LINEAR;
        try { parsed = parseCurveJson(key.raw, 'twoColor'); } catch { /* fall back to linear */ }
        return { time: key.time, curve: parsed };
      })
      : animation.slots?.[selectedColorCurveKey.slotId]?.color)
    : undefined;
  const colorCurveIndex = colorCurveKeys?.findIndex(key => Math.abs(key.time - selectedColorCurveKey!.time) < 1e-8) ?? -1;
  const byId = new Map(doc.bones.map(b => [b.id, b]));
  const canParent = (candidate: Bone): boolean => {
    let current: Bone | undefined = candidate;
    const visited = new Set<Id>();
    while (current) { if (current.id === bone?.id || visited.has(current.id)) return false;
      visited.add(current.id); current = current.parentId ? byId.get(current.parentId) : undefined; }
    return true;
  };
  return (
    <>
    {(showTree || showTransform) && <aside className="sidebar inspector-popover" aria-label="Viewport panels">
      {showTree && <section className="floating-tree-panel" aria-label="Tree panel">
      <div className="tree-heading-row"><h2 className="tree-heading">Tree · Bones</h2><HelpButton topic="bones" />
        {(selectedSlotId !== null || selectedBoneIds.length === 1) && <IconButton icon="rename" label="Rename selected"
          className="tree-rename-btn" title="Rename selected bone, slot or attachment (F2 or double-click)" onClick={onRequestRename} />}
        {selected === null && selectedBoneIds.length === 1 && <BoneActions key={selectedBoneIds[0]} doc={doc} boneId={selectedBoneIds[0]}
          onDuplicate={onDuplicateBone} onDelete={onDeleteBone} />}
      </div>
      <BoneTree bones={doc.bones} activeBones={activeBones} selectedIds={selectedBoneIds} setup={selected === null}
        slotsByBone={slotsByBone} selectedSlotId={selectedSlotId} selectedAttachmentKey={selectedAttachmentKey}
        renameToken={renameToken}
        onSelect={onSelectBone} onToggle={onToggleBone} onReparent={onReparentBone}
        onSelectSlot={onSelectSlot} onSelectAttachment={onSelectAttachment} onToggleAttachment={onToggleAttachmentVisible}
        onRenameBone={onRenameBone} onRenameSlot={onRenameSlotById} onRenameAttachment={onRenameAttachmentById} />
      </section>}
      {showTransform && <section className="floating-transform-panel" aria-label="Transform panel">
      {bone && selected === null && !selectedSlotId && (
        <div className="bone-properties transform-properties" key={bone.id}>
          <h2>Transform · Setup</h2>
          {bone.parentId && <label>Parent<select aria-label="Bone parent" value={bone.parentId}
            title="Keep setup world placement. Animation keys stay relative to the new parent."
            onChange={e => onReparentBone(bone.id, e.target.value as Id)}>
            {doc.bones.filter(canParent).map(parent => <option key={parent.id} value={parent.id}>{parent.name}</option>)}
          </select></label>}
          <label>Name<input key={`name-${bone.name}`} defaultValue={bone.name} onBlur={e => { if (e.target.value !== bone.name) onChangeBone({ name: e.target.value }); }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
          {bone.parentId && <label>Inherit<select aria-label="Bone transform inheritance" value={bone.transformMode}
            onChange={e => onChangeBone({ transformMode: e.target.value as Bone['transformMode'] })}>
            <option value="normal">All transforms</option><option value="onlyTranslation">Translation only</option>
            <option value="noRotationOrReflection">No rotation or reflection</option><option value="noScale">No scale</option>
            <option value="noScaleOrReflection">No scale or reflection</option>
          </select></label>}
          {setupRows.map(({ label, icon, fields }) => <div className="tf-row" key={label}>
            <span className="tf-name" data-scrub title={`${label}: drag to change`}><UiIcon name={icon} />{label}</span>
            <TransformFields fields={fields} values={bone} scale={label === 'Scale'} onCommit={onChangeBone} />
          </div>)}
        </div>
      )}
      {bone && animation && animatedLocal && (
        <div className="bone-properties animate-properties transform-properties" key={`${bone.id}-${animation.id}`}>
          <h2>Transform · {bone.name}</h2>
          {channels.map(({ name, fields }) => {
            const keyed = timelines?.[name]?.some(key => Math.abs(key.time - Math.round(time * doc.fps) / doc.fps) < 1e-8);
            return <div className="tf-row channel-row" key={name}>
              <span className="tf-name" data-scrub title={`${name}: drag to change`}><UiIcon name={CHANNEL_ICON[name]} />{name}</span>
              <TransformFields fields={fields} values={animatedLocal} scale={name === 'scale'} onCommit={patch => (autoKey ? onKeyBone : onPreviewBone)(name, patch)} />
              <IconButton icon="key" label={`Key ${name}`} className={`key-btn${keyed ? ' has-key' : ''}`} onClick={() => onKeyBone(name)} />
            </div>;
          })}
        </div>
      )}
      </section>}
    </aside>}
    <aside className="sidebar scene-sidebar">
      <div className="section-heading animation-heading"><h2 className="icon-heading"><AnimationIcon />Animations</h2><HelpButton topic="dopesheet" /><IconButton icon="plus" label="+ Animation" title="New animation" onClick={onCreateAnimation} /></div>
      <ul className="list">
        <li className={selected === null ? 'active' : ''} onClick={() => onSelect(null)}><SetupPoseIcon /><span className="list-name">Setup pose</span></li>
        {animations.map(a => (
          <li key={a.id} className={selected === a.id ? 'active' : ''} onClick={() => onSelect(a.id)} title={frameCount(a) === null ? a.name : `${a.name}: ${frameCount(a)} frames`}>
            <AnimationIcon /><span className="list-name">{a.name}</span>{frameCount(a) !== null && <small>{frameCount(a)}f</small>}</li>
        ))}
      </ul>
      <AnimationActions animation={animation ?? null} animations={animations}
        onRename={onRenameAnimation} onDuplicate={onDuplicateAnimation} onDelete={onDeleteAnimation} />
      <div className="project-tree" aria-label="Project tree">
        <ProjectFolder label="Draw Order" icon="drawOrder" topic="attachments" count={drawOrder.length} active={section === 'slots'} expanded={expanded.slots}
          onSelect={() => chooseSection('slots')} onToggle={() => setExpanded(value => ({ ...value, slots: !value.slots }))}>
      <div className="draw-order-panel">
        <p className="panel-help">Back → front</p>
        {drawOrder.map((slotId, index) => {
          const layer = layersById.get(slotId);
          if (!layer) return null;
          const { slot, entry } = layer;
          return <div className="draw-order-row" key={slotId}>
            <button className={`draw-order-slot ${selectedSlotId === slotId ? 'active' : ''}`} aria-label={slot.name}
              onClick={() => { chooseSection('slots'); onSelectSlot(slotId); }}>
              <ArtworkThumbnail images={images} entry={entry} />
              {entry && <AttachmentIcon kind={attachmentKind(entry.attachment)} />}<span>{slot.name}</span></button>
            <button aria-label={`Move ${slot.name} toward back`} disabled={index === 0}
              onClick={() => onMoveSlotOrder(slotId, -1)}>↓</button>
            <button aria-label={`Move ${slot.name} toward front`} disabled={index === drawOrder.length - 1}
              onClick={() => onMoveSlotOrder(slotId, 1)}>↑</button>
          </div>;
        })}
        {animation && <>
          <IconButton icon="key" label="Key draw order" className="draw-order-key key-btn" onClick={onKeyDrawOrder} />
          <div className="key-list slot-key-list">{(animation.drawOrder ?? []).map(key => <span className="key-chip" key={key.time}>
            <button onClick={() => onSeekKey(key.time)}>{Math.round(key.time * doc.fps)}</button>
            <button aria-label={`Delete draw order key at frame ${Math.round(key.time * doc.fps)}`}
              onClick={() => onDeleteDrawOrderKey(key.time)}>×</button>
          </span>)}</div>
        </>}
      </div>

        </ProjectFolder>
        <ProjectFolder label="Skins" icon="skin" topic="skins" count={doc.skins.length} active={section === 'skins'} expanded={expanded.skins}
          onSelect={() => chooseSection('skins')} onToggle={() => setExpanded(value => ({ ...value, skins: !value.skins }))}
          actions={<IconButton icon="plus" label="New skin" onClick={() => { chooseSection('skins'); onCreateSkin(); }} />}>
          <SkinLayers doc={doc} skin={skin} images={images} pinnedIds={pinnedSkinIds} onChangePins={onChangeSkinPins}
            onSelect={id => { chooseSection('skins'); onSelectSkin(id); }} />
        </ProjectFolder>
        <ProjectFolder label="Constraints" icon="constraint" topic="constraints" count={constraints.length} active={section === 'constraints'} expanded={expanded.constraints}
          onSelect={() => chooseSection('constraints')} onToggle={() => setExpanded(value => ({ ...value, constraints: !value.constraints }))}>
          <div className="constraint-create"><select aria-label="New constraint type" value={newKind} onChange={event => setNewKind(event.target.value as ConstraintKind)}>
            <option value="ik">IK</option><option value="transform">Transform</option><option value="path">Path</option>
          </select><button aria-label="New constraint" onClick={() => { chooseSection('constraints'); setCreating(newKind); setConstraint(null); }}>New</button></div>
          <ConstraintManager doc={doc} setup={!animation} onMove={onMoveConstraint} selected={creating ? null : constraint}
            onSelect={(kind, name) => { chooseSection('constraints'); setConstraint({ kind, name }); setCreating(null); }} />
        </ProjectFolder>
        <ProjectFolder label="Events" icon="event" topic="events" count={events.length} active={section === 'events'} expanded={expanded.events}
          onSelect={() => chooseSection('events')} onToggle={() => setExpanded(value => ({ ...value, events: !value.events }))}
          actions={<IconButton icon="plus" label="+ Event" title="New event" onClick={() => { chooseSection('events'); pendingEvent.current = new Set(events.map(item => item.name)); onAddEvent(); }} />}>
          {events.map(item => <button key={item.name} className="project-node" aria-label={`Edit event ${item.name}`} aria-pressed={eventName === item.name}
            onClick={() => { chooseSection('events'); setEventName(item.name); }}><UiIcon name="key" /><span>{item.name}</span></button>)}
          {!events.length && <p className="panel-help">New event → chọn frame → Key event.</p>}
        </ProjectFolder>
      </div>
      <section className="project-properties" aria-label="Selected item properties">
      {(section !== 'slots' || !selectedSlotId) && <div className="property-heading"><h2>{propertyTitle}</h2><HelpButton topic={section === 'skins' ? 'skins' : section === 'events' ? 'events' : section === 'constraints' ? constraintKind ?? 'constraints' : 'attachments'} /></div>}
      {section === 'skins' && <>
        <SkinArtwork key={skin.id} skin={skin} images={images} onSelect={onSelectAttachment} />
        <SkinActions showList={false} doc={doc} skin={skin} onSelect={onSelectSkin} onCreate={onCreateSkin} onRename={onRenameSkin} onDuplicate={onDuplicateSkin} onDelete={onDeleteSkin} />
        {!animation && <SkinMembershipPanel doc={doc} skin={skin} selectedBoneId={selectedBoneId} onChange={onChangeSkinMembership} />}
      </>}
      {curveKeys && curveIndex >= 0 && <CurvePanel key={`${selectedCurveKey!.boneId}-${selectedCurveKey!.channel}-${selectedCurveKey!.time}`}
        curve={curveKeys[curveIndex].curve} frame={Math.round(selectedCurveKey!.time * doc.fps)}
        nextFrame={curveIndex + 1 < curveKeys.length ? Math.round(curveKeys[curveIndex + 1].time * doc.fps) : null}
        onChange={onChangeCurve} />}
      {colorCurveKeys && colorCurveIndex >= 0 && <CurvePanel key={`color-${selectedColorCurveKey!.slotId}-${selectedColorCurveKey!.time}`}
        curve={colorCurveKeys[colorCurveIndex].curve} frame={Math.round(selectedColorCurveKey!.time * doc.fps)}
        nextFrame={colorCurveIndex + 1 < colorCurveKeys.length ? Math.round(colorCurveKeys[colorCurveIndex + 1].time * doc.fps) : null}
        onChange={onChangeColorCurve} />}
      {section === 'slots' && <>
      {!selectedSlotId && <p className="panel-help side-empty">Select a slot</p>}
      {bone && !animation && !selectedSlotId && <div className="bone-properties polygon-create"><h2 className="section-title"><UiIcon name="clipping" />Polygons
        <span className="title-tools"><IconButton icon="clipping" label="Add clipping" title={`Add a clipping polygon on ${bone.name}`} onClick={() => onAddPolygon('clipping')} />
        <IconButton icon="boundingbox" label="Add bounding box" title={`Add a bounding box on ${bone.name}`} onClick={() => onAddPolygon('boundingbox')} /></span></h2>
      </div>}
      <SlotPanel doc={doc} skin={skin} previewSkin={previewSkin} images={images} slotId={selectedSlotId} animation={animation ?? null} time={time} focusKey={selectedAttachmentKey}
        activeAttachmentKey={activeAttachmentKey} onChangeSlotSetup={onChangeSlotSetup} onChangeRegion={onChangeRegion}
        onKeyAttachment={onKeySlotAttachment} onDeleteKey={onDeleteSlotKey} onSeekKey={onSeekKey}
        activeSlotColor={activeSlotColor} activeSlotDarkColor={activeSlotDarkColor}
        onChangeSlotColor={onChangeSlotColor} onToggleSlotDarkColor={onToggleSlotDarkColor} onChangeSlotDarkColor={onChangeSlotDarkColor}
        onKeySlotColor={onKeySlotColor} onKeySlotTwoColor={onKeySlotTwoColor}
        onDeleteSlotColorKey={onDeleteSlotColorKey} onDeleteSlotTwoColorKey={onDeleteSlotTwoColorKey}
        onReplaceSkinImage={onReplaceSkinImage}
        meshEdit={meshEdit} pathPaint={pathPaint} onPathPaintChange={onPathPaintChange}
        selectedMeshVertex={selectedMeshVertex} onSelectMeshVertex={onSelectMeshVertex} onToggleMeshEdit={onToggleMeshEdit}
        onConvertMesh={onConvertMesh} onMoveMeshVertex={onMoveMeshVertex} onMovePathVertex={onMovePathVertex}
        onChangePolygonEnd={onChangePolygonEnd}
        onInsertMeshVertex={onInsertMeshVertex} onDeleteMeshVertex={onDeleteMeshVertex}
        onKeyDeform={onKeyDeform} onEditDeformVertex={onEditDeformVertex} onDeleteDeformKey={onDeleteDeformKey}
        onCreateLinkedMesh={onCreateLinkedMesh} onBindMesh={onBindMesh} onAddInfluence={onAddInfluence}
        onChangeInfluence={onChangeInfluence} onRemoveInfluence={onRemoveInfluence} onMeshWeights={onMeshWeights}
        skinActions={{ select: onSelectSkin, create: onCreateSkin, focus: key => { if (selectedSlotId) onSelectAttachment(selectedSlotId, key); },
          setImage: onSetSkinImage, copyFromDefault: onCopySkinAttachment, remove: onRemoveSkinAttachment }}
        onRenameSlot={onRenameSlot} onDuplicateSlot={onDuplicateSlot} onDeleteSlot={onDeleteSlot} onRenameAttachment={onRenameAttachment} onDeleteAttachment={onDeleteAttachment} />
      </>}
      {section === 'constraints' && <>
      {!constraintKind && <div className="property-empty"><strong>Chọn constraint trong cây để chỉnh.</strong><p>Tạo mới: chọn IK, Transform hoặc Path rồi nhấn New. Thứ tự từ trên xuống là thứ tự áp dụng.</p></div>}
      {constraintKind === 'ik' && <IkPanel key={creating ? `new-ik-${selectedBoneId}` : activeConstraint?.name} selectedName={activeConstraint?.name ?? null} create={creating === 'ik'} doc={doc} animation={animation ?? null} selectedBoneId={selectedBoneId} time={time}
        onAdd={(bones, target) => addConstraint('ik', () => onAddIk(bones, target))} onChange={onChangeIk} onRemove={onRemoveIk} onKey={onKeyIk}
        onDeleteKey={onDeleteIkKey} onSeek={onSeekKey} />}
      {(constraintKind === 'transform' || constraintKind === 'path') && <ConstraintPanel key={creating ? `new-${creating}-${selectedBoneId}` : `${constraintKind}-${activeConstraint?.name}`} kind={constraintKind} selectedName={activeConstraint?.name ?? null} create={!!creating} doc={doc} animation={animation ?? null} time={time} selectedBoneId={selectedBoneId}
        onAddTransform={target => addConstraint('transform', () => onAddTransform(target))} onChangeTransform={onChangeTransform} onRemoveTransform={onRemoveTransform}
        onKeyTransform={onKeyTransform} onDeleteTransformKey={onDeleteTransformKey}
        onAddPathSlot={onAddPathSlot} onAddPath={target => addConstraint('path', () => onAddPath(target))} onChangePath={onChangePath}
        onRemovePath={onRemovePath} onKeyPath={onKeyPath} onDeletePathKey={onDeletePathKey} onSeek={onSeekKey} />}
      </>}
      {section === 'events' && <>
      <EventPanel selectedName={eventName} onSelectName={setEventName} doc={doc} animation={animation ?? null} time={time} onAdd={onAddEvent}
        onChange={onChangeEvent} onRemove={onRemoveEvent} onKey={onKeyEvent}
        onDeleteKey={onDeleteEventKey} onSeek={onSeekKey} />
      </>}
      </section>
      {warnings.length > 0 && (
        <div className="project-warnings">
          <h2>Warnings</h2>
          <div className="warnings">
            {warnings.map((w, i) => <p key={i}>{w}</p>)}
          </div>
        </div>
      )}
    </aside>
    </>
  );
}
