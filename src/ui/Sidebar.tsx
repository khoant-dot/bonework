import { TreeDeleteButton } from './TreeDeleteButton';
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
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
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
import type { BonePicker } from './BonePick';
import { EventPanel } from './EventPanel';
import { ParticlePanel, type ParticlePatch } from './ParticlePanel';
import { particleEmitters } from '../core/particles';
import { suggestAnimationCopyName } from '../core/animation-management';
import { SkinMembershipPanel } from './SkinMembershipPanel';
import { SkinActions } from './SkinActions';
import { activeBoneFlags } from '../core/skin-activation';
import { BoneTree } from './BoneTree';
import { BoneActions } from './BoneActions';
import { SlotActions } from './SlotActions';
import { AnimationIcon, SetupPoseIcon, SlotIcon, UiIcon, type UiIconName } from './icons';
import { animationDuration } from '../core/animation';
import { slotNodes } from '../core/slot-tree';
import { dropIndex } from '../core/edit-attachments';
import { ownSkinEntry } from '../core/lookup';
import { ConstraintPanel } from './ConstraintPanel';
import type { PathKeyChannel, PathPoseValues } from '../core/path-constraint';
import type { changePathConstraint } from '../core/path-constraint';
import type { changeTransformConstraint, TransformMix } from '../core/transform-constraint';
import type { changeIkConstraint } from '../core/edit-ik';
import type { IkPoseValues } from '../core/ik';
import type { PathPaintOptions } from '../core/edit-path';
import type { EventValues } from '../core/events';

interface Props {
  onMoveConstraint(kind:ConstraintKind,name:string,delta:-1|1):void;
  axes: 'local' | 'parent' | 'world';
  onChangeAxes(axes: 'local' | 'parent' | 'world'): void;
  onResizeInspector?(deltaX: number, startWidth?: number): number;
  onResetInspectorWidth?(): void;
  onResizeScene?(deltaX: number, startWidth?: number): number;
  onResetSceneWidth?(): void;
  showTree: boolean;
  showTransform: boolean;
  selectedBoneIds: readonly Id[];
  onToggleBone(id: Id): void;
  autoKey: boolean;
  animations: readonly Animation[];
  selected: Id | null;
  onSelect(id: Id | null): void;
  doc: SkeletonDoc;
  skin: Skin;
  previewSkin: Skin;
  images: ReadonlyMap<string, RgbaImage>;
  pinnedSkinIds: readonly Id[];
  onChangeSkinPins(ids: Id[]): void;
  onSelectSkin(id: Id): void;
  onRenameSkin(name: string): void;
  onDuplicateSkin(name: string, copyKeys: boolean): void;
  onDeleteSkin(id?: Id): void;
  selectedBoneId: Id | null;
  onSelectBone(id: Id): void;
  /** Lets a constraint ask for a bone by a click in the viewport or the tree. */
  bonePicker: BonePicker;
  onAddIkAt(bones: Id[], world: readonly [number, number]): void;
  onReparentBone(id: Id, parentId: Id): void;
  onReparentSlot(slotId: Id, boneId: Id): void;
  onMoveAttachment(fromSlotId: Id, key: string, toSlotId: Id): void;
  onChangeBone(patch: Partial<Pick<Bone, 'name' | 'x' | 'y' | 'length' | 'rotation' | 'scaleX' | 'scaleY' | 'shearX' | 'shearY' | 'transformMode'>>): void;
  animatedLocal: LocalTransform | null;
  time: number;
  onCreateAnimation(): void;
  onRenameAnimation(id: Id, name: string): void;
  onDuplicateAnimation(id: Id, name: string): void;
  onDeleteAnimation(id: Id): void;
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
  /** A Draw Order row was dragged: the slot goes to `index` of the order (0 is the back). */
  onMoveSlotOrderTo(slotId: Id, index: number): void;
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
  onAddParticles(): void;
  onChangeParticles(id: Id, patch: ParticlePatch): void;
  onRemoveParticles(id: Id): void;
  onAddEvent(): void;
  onChangeEvent(name: string, patch: Partial<EventValues>): void;
  onRemoveEvent(name: string): void;
  onKeyEvent(name: string, patch?: Partial<EventValues>): void;
  onDeleteEventKey(name: string, time: number): void;
  onAddTransform(boneIds: Id[], targetId: Id): void;
  onChangeTransform(name: string, patch: Parameters<typeof changeTransformConstraint>[2]): void;
  onRemoveTransform(name: string): void;
  onKeyTransform(name: string, mix: Record<TransformMix, number>): void;
  onDeleteTransformKey(name: string, time: number): void;
  onAddPathSlot(closed: boolean): void; onEditPath(slotId: Id): void;
  onAddPolygon(type: 'clipping' | 'boundingbox'): void;
  onChangePolygonEnd(skinId: Id, key: string, end: string): void;
  onAddPath(boneIds: Id[], targetSlotId: Id): void;
  onChangePath(name: string, patch: Parameters<typeof changePathConstraint>[2]): void;
  onRemovePath(name: string): void;
  onKeyPath(name: string, channel: PathKeyChannel, values: PathPoseValues): void;
  onDeletePathKey(name: string, channel: PathKeyChannel, time: number): void;
  onDuplicateBone(id: Id): void;
  onDeleteBone(id: Id): void;
  onRenameBone(id: Id, name: string): void;
  onRenameSlotById(slotId: Id, name: string): void;
  onDuplicateSlot(): void;
  onDeleteSlot(id?: Id): void;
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
type PropertySection = 'slots' | 'skins' | 'constraints' | 'events' | 'particles';
const NEW_CONSTRAINTS: { kind: ConstraintKind; label: string; title: string }[] = [
  { kind: 'ik', label: 'IK', title: 'New IK constraint: a bone or a two-bone chain reaches for a target bone' },
  { kind: 'transform', label: 'Transform', title: 'New transform constraint: a bone copies the transform of a target bone' },
  { kind: 'path', label: 'Path', title: 'New path constraint: a bone moves along a path' },
];
/** What a dragged Draw Order row carries: the id of its slot. */
const DRAW_ORDER_DRAG = 'application/x-bonework-draw-order';
const CHANNEL_ICON: Record<BoneChannel, UiIconName> = { translate: 'translate', rotate: 'rotate', scale: 'scale', shear: 'shear' };
const channels: { name: BoneChannel; label: string; fields: (keyof LocalTransform)[] }[] = [
  { name: 'rotate', label: 'Rotate', fields: ['rotation'] },
  { name: 'translate', label: 'Translate', fields: ['x', 'y'] },
  { name: 'scale', label: 'Scale', fields: ['scaleX', 'scaleY'] },
  { name: 'shear', label: 'Shear', fields: ['shearX', 'shearY'] },
];

export function Sidebar({ bonePicker, onAddIkAt, onMoveConstraint, axes, onChangeAxes, onResizeInspector, onResetInspectorWidth, onResizeScene, onResetSceneWidth, animations, selected, onSelect, doc, skin, previewSkin, images, pinnedSkinIds, onChangeSkinPins, selectedBoneId, onSelectBone, onChangeBone,
  showTree, showTransform, selectedBoneIds, onToggleBone, onReparentBone, onReparentSlot, onMoveAttachment, autoKey,
  animatedLocal, time, onCreateAnimation, onRenameAnimation, onDuplicateAnimation, onDeleteAnimation,
  onChangeSkinMembership,
  onSelectSkin, onRenameSkin, onDuplicateSkin, onDeleteSkin,
  onKeyBone, onPreviewBone, onSeekKey, selectedSlotId, onSelectSlot,
  onChangeSlotSetup, onChangeRegion, activeAttachmentKey, onKeySlotAttachment, onDeleteSlotKey,
  activeSlotColor, activeSlotDarkColor, onChangeSlotColor, onToggleSlotDarkColor, onChangeSlotDarkColor, onKeySlotColor, onKeySlotTwoColor, onDeleteSlotColorKey, onDeleteSlotTwoColorKey,
  drawOrder, slotStates, onMoveSlotOrder, onMoveSlotOrderTo, onKeyDrawOrder, onDeleteDrawOrderKey, onReplaceSkinImage,
  selectedCurveKey, onChangeCurve, selectedColorCurveKey, onChangeColorCurve,
  meshEdit, pathPaint, onPathPaintChange, selectedMeshVertex, onSelectMeshVertex, onToggleMeshEdit,
  onConvertMesh, onMoveMeshVertex, onMovePathVertex, onInsertMeshVertex, onDeleteMeshVertex,
  onAddIk, onChangeIk, onRemoveIk, onKeyIk, onDeleteIkKey,
  onKeyDeform, onEditDeformVertex, onDeleteDeformKey,
  onAddParticles, onChangeParticles, onRemoveParticles,
  onAddEvent, onChangeEvent, onRemoveEvent, onKeyEvent, onDeleteEventKey, onCreateLinkedMesh,
  onBindMesh, onAddInfluence, onChangeInfluence, onRemoveInfluence, onMeshWeights, onCreateSkin, onSetSkinImage, onCopySkinAttachment, onRemoveSkinAttachment,
  onAddTransform, onChangeTransform, onRemoveTransform, onKeyTransform, onDeleteTransformKey,
  onAddPolygon, onChangePolygonEnd, onAddPathSlot, onEditPath, onAddPath, onChangePath, onRemovePath, onKeyPath, onDeletePathKey,
  onDuplicateBone, onDeleteBone, onRenameBone, onRenameSlotById, onDuplicateSlot, onDeleteSlot, onRenameAttachmentById, onDeleteAttachment,
  renameToken, onRequestRename,
  selectedAttachmentKey, onSelectAttachment, onToggleAttachmentVisible }: Props) {
  const [section, setSection] = useState<PropertySection>('slots');
  const [expanded, setExpanded] = useState({ slots: true, skins: false, constraints: false, events: false, particles: false });
  const [constraint, setConstraint] = useState<{ kind: ConstraintKind; name: string } | null>(null);
  const [creating, setCreating] = useState<ConstraintKind | null>(null);
  const [eventName, setEventName] = useState<string | null>(null);
  const [emitterId, setEmitterId] = useState<Id | null>(null);
  const [renamingAnim, setRenamingAnim] = useState<{ id: Id; original: string } | null>(null);
  const [animDraft, setAnimDraft] = useState('');
  const [animError, setAnimError] = useState('');
  const [confirmDeleteAnimId, setConfirmDeleteAnimId] = useState<Id | null>(null);
  const animRenameInputRef = useRef<HTMLInputElement>(null);
  const animRenameCancelledRef = useRef(false);
  useEffect(() => {
    if (renamingAnim && animRenameInputRef.current) {
      animRenameInputRef.current.focus();
      animRenameInputRef.current.select();
    }
  }, [renamingAnim]);
  const startAnimRename = (anim: Animation) => {
    animRenameCancelledRef.current = false;
    setRenamingAnim({ id: anim.id, original: anim.name });
    setAnimDraft(anim.name);
    setAnimError('');
    setConfirmDeleteAnimId(null);
  };
  const commitAnimRename = () => {
    if (!renamingAnim || animRenameCancelledRef.current) { setRenamingAnim(null); return; }
    const trimmed = animDraft.trim();
    if (!trimmed) {
      setAnimError('Animation name cannot be empty.');
      requestAnimationFrame(() => animRenameInputRef.current?.focus());
      return;
    }
    if (trimmed === renamingAnim.original) { setRenamingAnim(null); setAnimError(''); return; }
    if (animations.some(other => other.id !== renamingAnim.id && other.name === trimmed)) {
      setAnimError(`An animation named "${trimmed}" already exists.`);
      requestAnimationFrame(() => animRenameInputRef.current?.focus());
      return;
    }
    try {
      onRenameAnimation(renamingAnim.id, trimmed);
      setRenamingAnim(null);
      setAnimError('');
    } catch (cause) {
      setAnimError(cause instanceof Error ? cause.message : String(cause));
      requestAnimationFrame(() => animRenameInputRef.current?.focus());
    }
  };
  const cancelAnimRename = () => {
    animRenameCancelledRef.current = true;
    setRenamingAnim(null);
    setAnimError('');
  };
  const confirmDeleteAnim = confirmDeleteAnimId ? animations.find(a => a.id === confirmDeleteAnimId) ?? null : null;
  // Panel resize states (all user-adjustable with double-click to reset to default).
  const [transformHeight, setTransformHeight] = useState<number | null>(null);
  const [animListHeight, setAnimListHeight] = useState<number>(132);
  const [projectTreeHeight, setProjectTreeHeight] = useState<number | null>(null);
  const transformSectionRef = useRef<HTMLElement>(null);
  const projectTreeRef = useRef<HTMLDivElement>(null);
  const startVDrag = (e: ReactPointerEvent<HTMLDivElement>, onDelta: (deltaX: number, startWidth: number) => void, startWidth: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const onMove = (ev: PointerEvent) => onDelta(startX - ev.clientX, startWidth);
    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      if (target.hasPointerCapture(e.pointerId)) target.releasePointerCapture(e.pointerId);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };
  const startHDrag = (e: ReactPointerEvent<HTMLDivElement>, startSize: number, invert: boolean, apply: (next: number) => void) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const onMove = (ev: PointerEvent) => apply(startSize + (invert ? startY - ev.clientY : ev.clientY - startY));
    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      if (target.hasPointerCapture(e.pointerId)) target.releasePointerCapture(e.pointerId);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };
  const transformAxesToggle = <span className="transform-axes-pills" role="group" aria-label="Transform axes">
    {([['local', 'Local'], ['parent', 'Parent'], ['world', 'World']] as const).map(([id, label]) => (
      <button key={id} type="button" className={axes === id ? 'active' : ''} aria-pressed={axes === id}
        title={`${label} axes`} onClick={() => onChangeAxes(id)}>{label}</button>
    ))}
  </span>;
  const pendingConstraint = useRef<{ kind: ConstraintKind; names: Set<string> } | null>(null);
  const pendingEvent = useRef<Set<string> | null>(null);
  const pendingEmitter = useRef<Set<Id> | null>(null);
  const emitters = useMemo(() => particleEmitters(doc), [doc]);
  const activeEmitter = emitters.find(item => item.id === emitterId) ?? null;
  const particleHolders = emitters.map(item => item.holderId ?? '').join(',');
  const constraints = useMemo(() => constraintList(doc), [doc]);
  const events = useMemo(() => eventDefinitions(doc), [doc]);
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
    if (pendingEmitter.current) {
      const added = emitters.find(item => !pendingEmitter.current!.has(item.id));
      if (added) { setEmitterId(added.id); pendingEmitter.current = null; chooseSection('particles'); }
    }
  }, [doc.extras]);
  const addConstraint = (kind: ConstraintKind, add: () => void) => {
    pendingConstraint.current = { kind, names: new Set(constraints.filter(item => item.kind === kind).map(item => item.name)) };
    add();
  };
  const activeConstraint = constraint && constraints.find(item => item.kind === constraint.kind && item.name === constraint.name);
  // Two selected bones, one the parent of the other, start a two-bone IK chain; otherwise the chain is the selected bone.
  const ikChain = useMemo((): Id[] => {
    if (selectedBoneIds.length === 2) {
      const [a, b] = selectedBoneIds.map(id => doc.bones.find(bone => bone.id === id));
      if (a && b && b.parentId === a.id) return [a.id, b.id];
      if (a && b && a.parentId === b.id) return [b.id, a.id];
    }
    return selectedBoneId ? [selectedBoneId] : [];
  }, [doc.bones, selectedBoneIds, selectedBoneId]);
  // A new transform or path constraint takes all selected bones, parents first.
  const chosenBones = useMemo((): Id[] => selectedBoneIds.length > 1 ? doc.bones.filter(item => selectedBoneIds.includes(item.id)).map(item => item.id)
    : selectedBoneId ? [selectedBoneId] : [], [doc.bones, selectedBoneIds, selectedBoneId]);
  const constraintKind = creating ?? activeConstraint?.kind;
  const propertyTitle = section === 'skins' ? `Skin · ${skin.name}` : section === 'events' ? `Event · ${eventName ?? 'Select an event'}`
    : section === 'particles' ? `Particles · ${activeEmitter?.name ?? 'Select an emitter'}`
    : section === 'constraints' ? creating ? `New ${creating === 'ik' ? 'IK' : creating} constraint` : activeConstraint?.name ?? 'Constraints'
    : 'Slot & attachment';
  const bone = doc.bones.find(b => b.id === selectedBoneId);
  const selectedSlot = doc.slots.find(item => item.id === selectedSlotId);
  const activeBones = useMemo(() => activeBoneFlags(doc, previewSkin), [doc, previewSkin]);
  const animation = animations.find(a => a.id === selected);
  // A malformed animation must not take the whole list down with it, so a failed measurement just drops the badge.
  const frameCounts = useMemo(() => new Map(animations.map(a => {
    try { return [a.id, Math.round(animationDuration(a) * doc.fps)] as const; }
    catch { return [a.id, null] as const; }
  })), [animations, doc.fps]);
  const frameCount = (a: Animation): number | null => frameCounts.get(a.id) ?? null;
  const slotsByBone = useMemo(() => new Map(doc.bones.map(bone =>
    [bone.id, slotNodes(doc, previewSkin, bone.id)])), [doc, previewSkin]);
  /** The attachment picked in the Tree on the selected slot, as the Tree lists it (with the skin that owns it). */
  const pickedAttachment = selectedSlot && selectedAttachmentKey !== null
    ? slotsByBone.get(selectedSlot.boneId)?.find(node => node.slot.id === selectedSlot.id)?.attachments.find(item => item.key === selectedAttachmentKey)
    : undefined;
  const skinEntryMap = useMemo(() => {
    const map = new Map<string, Skin['entries'][number]>();
    const def = doc.skins[0];
    if (def) for (const entry of def.entries) map.set(`${entry.slotId}\0${entry.key}`, entry);
    for (const entry of previewSkin.entries) map.set(`${entry.slotId}\0${entry.key}`, entry);
    return map;
  }, [doc.skins, previewSkin]);
  const slotIndexById = useMemo(() => new Map(doc.slots.map((slot, index) => [slot.id, index])), [doc.slots]);
  // Signature of draw order + visible slot attachment keys so Draw Order rows skip React reconciliation during playback
  // whenever neither draw order nor attachment visibility actually changed.
  const drawOrderSignature = expanded.slots ? drawOrder.map(slotId => {
    const idx = slotIndexById.get(slotId);
    const key = idx !== undefined ? (slotStates ? slotStates[idx]?.attachmentKey : doc.slots[idx]?.attachmentName) : null;
    return `${slotId}=${key ?? ''}`;
  }).join('|') : '';
  const drawOrderHandlersRef = useRef({ onSelectSlot, onMoveSlotOrder, onMoveSlotOrderTo, onDeleteSlot });
  drawOrderHandlersRef.current = { onSelectSlot, onMoveSlotOrder, onMoveSlotOrderTo, onDeleteSlot };
  // The Draw Order row being dragged, and the row and half under the pointer, where a line shows the drop place.
  const [orderDrag, setOrderDrag] = useState<{ id: Id; over: Id | null; after: boolean } | null>(null);
  const drawOrderRowsEl = useMemo(() => {
    if (!expanded.slots) return null;
    return drawOrder.map((slotId, index) => {
      const idx = slotIndexById.get(slotId);
      if (idx === undefined) return null;
      const slot = doc.slots[idx];
      const key = slotStates ? slotStates[idx]?.attachmentKey : slot.attachmentName;
      const entry = key === null || key === undefined ? undefined : skinEntryMap.get(`${slot.id}\0${key}`);
      // A row names its slot; the attachment the slot shows is added when it is called something else.
      const shownKey = key !== null && key !== undefined && key !== slot.name ? key : null;
      const lowerHalf = (e: React.DragEvent<HTMLDivElement>) => {
        const box = e.currentTarget.getBoundingClientRect();
        return e.clientY > box.top + box.height / 2;
      };
      const drop = orderDrag && orderDrag.over === slotId
        && dropIndex(drawOrder, orderDrag.id, slotId, orderDrag.after) !== drawOrder.indexOf(orderDrag.id)
        ? (orderDrag.after ? ' drop-after' : ' drop-before') : '';
      return <div className={`draw-order-row${orderDrag?.id === slotId ? ' dragging' : ''}${drop}`} key={slotId}
        onDragOver={e => {
          if (!e.dataTransfer.types.includes(DRAW_ORDER_DRAG)) return;
          e.preventDefault(); e.dataTransfer.dropEffect = 'move';
          const after = lowerHalf(e);
          setOrderDrag(drag => drag && (drag.over !== slotId || drag.after !== after) ? { ...drag, over: slotId, after } : drag);
        }}
        onDrop={e => {
          const dragged = e.dataTransfer.getData(DRAW_ORDER_DRAG);
          if (!dragged) return;
          e.preventDefault(); setOrderDrag(null);
          const to = dropIndex(drawOrder, dragged, slotId, lowerHalf(e));
          if (to !== drawOrder.indexOf(dragged)) drawOrderHandlersRef.current.onMoveSlotOrderTo(dragged, to);
        }}>
        <button className={`draw-order-slot ${selectedSlotId === slotId ? 'active' : ''}`} aria-label={slot.name}
          title={shownKey ? `${slot.name} shows ${shownKey}` : slot.name} draggable
          onDragStart={e => { e.dataTransfer.setData(DRAW_ORDER_DRAG, slotId); e.dataTransfer.effectAllowed = 'move';
            setOrderDrag({ id: slotId, over: null, after: false }); }}
          onDragEnd={() => setOrderDrag(null)}
          onClick={() => { chooseSection('slots'); drawOrderHandlersRef.current.onSelectSlot(slotId); }}>
          <span className="draw-order-grip"><UiIcon name="grip" /></span>
          <ArtworkThumbnail images={images} entry={entry} />
          <SlotIcon /><span className="draw-order-name">{slot.name}</span>
          {shownKey && <small className="draw-order-attachment">{shownKey}</small>}</button>
        <button aria-label={`Move ${slot.name} toward back`} disabled={index === 0}
          onClick={() => drawOrderHandlersRef.current.onMoveSlotOrder(slotId, -1)}>↓</button>
        <button aria-label={`Move ${slot.name} toward front`} disabled={index === drawOrder.length - 1}
          onClick={() => drawOrderHandlersRef.current.onMoveSlotOrder(slotId, 1)}>↑</button>
        <TreeDeleteButton kind="slot" name={slot.name} onDelete={() => drawOrderHandlersRef.current.onDeleteSlot(slotId)} />
      </div>;
    });
  }, [expanded.slots, drawOrderSignature, doc.slots, slotIndexById, skinEntryMap, selectedSlotId, images, orderDrag]);
  // While animating the Tree eyes show what each slot draws at the playhead. Both maps keep their identity until
  // their content changes, so that playback does not redraw the whole tree on every frame.
  const shownSignature = animation && slotStates ? slotStates.map(state => state.attachmentKey ?? '\u0001').join('\0') : null;
  const shownBySlot = useMemo(() => shownSignature === null || !slotStates ? null
    : new Map(doc.slots.map((slot, index) => [slot.id, slotStates[index]?.attachmentKey ?? null])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shownSignature, doc.slots]);
  const playheadTime = Math.round(time * doc.fps) / doc.fps;
  const keyedSignature = useMemo(() => !animation ? null : JSON.stringify(Object.entries(animation.slots ?? {}).flatMap(([slotId, timelines]) => {
    const key = timelines.attachment?.find(item => Math.abs(item.time - playheadTime) < 1e-8);
    return key ? [[slotId, key.name]] : [];
  })), [animation, playheadTime]);
  const keyedBySlot = useMemo(() => keyedSignature === null ? null : new Map(JSON.parse(keyedSignature) as [Id, string | null][]), [keyedSignature]);
  const treeHandlersRef = useRef({
    onSelectBone, onToggleBone, onReparentBone, onReparentSlot, onMoveAttachment, onSelectSlot, onSelectAttachment, onToggleAttachmentVisible,
    onRenameBone, onRenameSlotById, onRenameAttachmentById,
  });
  treeHandlersRef.current = {
    onSelectBone, onToggleBone, onReparentBone, onReparentSlot, onMoveAttachment, onSelectSlot, onSelectAttachment, onToggleAttachmentVisible,
    onRenameBone, onRenameSlotById, onRenameAttachmentById,
  };
  const stableTreeHandlers = useMemo(() => ({
    onSelect: (id: Id) => treeHandlersRef.current.onSelectBone(id),
    onToggle: (id: Id) => treeHandlersRef.current.onToggleBone(id),
    onReparent: (id: Id, parentId: Id) => treeHandlersRef.current.onReparentBone(id, parentId),
    onReparentSlot: (slotId: Id, boneId: Id) => treeHandlersRef.current.onReparentSlot(slotId, boneId),
    onMoveAttachment: (fromSlotId: Id, key: string, toSlotId: Id) => treeHandlersRef.current.onMoveAttachment(fromSlotId, key, toSlotId),
    onSelectSlot: (id: Id) => treeHandlersRef.current.onSelectSlot(id),
    onSelectAttachment: (slotId: Id, key: string) => treeHandlersRef.current.onSelectAttachment(slotId, key),
    onToggleAttachment: (slotId: Id, key: string) => treeHandlersRef.current.onToggleAttachmentVisible(slotId, key),
    onRenameBone: (id: Id, name: string) => treeHandlersRef.current.onRenameBone(id, name),
    onRenameSlot: (slotId: Id, name: string) => treeHandlersRef.current.onRenameSlotById(slotId, name),
    onRenameAttachment: (slotId: Id, key: string, name: string) => treeHandlersRef.current.onRenameAttachmentById(slotId, key, name),
  }), []);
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
  // The slot section has something to show only for a selected slot, or for the easing of a selected key.
  const showProperties = section !== 'slots' || !!selectedSlot || (!!curveKeys && curveIndex >= 0) || (!!colorCurveKeys && colorCurveIndex >= 0);
  // The project tree gets shorter when the properties panel comes back: keep the slot that was just picked in view.
  useLayoutEffect(() => {
    projectTreeRef.current?.querySelector('.draw-order-slot.active')?.scrollIntoView({ block: 'nearest' });
  }, [showProperties, selectedSlotId]);
  const byId = useMemo(() => new Map(doc.bones.map(b => [b.id, b])), [doc.bones]);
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
      {onResizeInspector && <div className="inspector-splitter-v" role="separator" aria-label="Resize Tree panel width"
        aria-orientation="vertical" title="Drag to resize width · double-click to reset"
        onDoubleClick={() => onResetInspectorWidth?.()}
        onPointerDown={e => {
          const host = e.currentTarget.parentElement;
          const startW = host ? host.getBoundingClientRect().width : 270;
          startVDrag(e, (dx, base) => onResizeInspector(dx, base), startW);
        }} />}
      {showTree && <section className="floating-tree-panel" aria-label="Tree panel">
      {/* The actions follow the selection: a slot or an attachment picked in the Tree, else the selected bone. */}
      <div className="tree-heading-row"><h2 className="tree-heading">Tree · Bones</h2><HelpButton topic="bones" />
        {selectedSlot ? <SlotActions key={`${selectedSlot.id}:${pickedAttachment?.key ?? ''}`} doc={doc} slot={selectedSlot}
          attachmentKey={pickedAttachment?.key ?? null}
          attachmentSkinId={pickedAttachment && (pickedAttachment.skinId === skin.id || pickedAttachment.skinId === doc.skins[0]?.id) ? pickedAttachment.skinId : null}
          onDuplicateSlot={onDuplicateSlot} onDeleteSlot={() => onDeleteSlot()} onDeleteAttachment={onDeleteAttachment} />
        : <>
          {bone && !animation && <div className="bone-actions" role="group" aria-label="Add polygon">
            <IconButton icon="clipping" label="Add clipping" title={`Add a clipping polygon on ${bone.name}`} onClick={() => onAddPolygon('clipping')} />
            <IconButton icon="boundingbox" label="Add bounding box" title={`Add a bounding box on ${bone.name}`} onClick={() => onAddPolygon('boundingbox')} />
          </div>}
          {selected === null && selectedBoneIds.length === 1 && <BoneActions key={selectedBoneIds[0]} doc={doc} boneId={selectedBoneIds[0]}
            onDuplicate={onDuplicateBone} onDelete={onDeleteBone} />}
        </>}
      </div>
      <BoneTree bones={doc.bones} activeBones={activeBones} selectedIds={selectedBoneIds} setup={selected === null}
        slotsByBone={slotsByBone} selectedSlotId={selectedSlotId} selectedAttachmentKey={selectedAttachmentKey}
        shownBySlot={shownBySlot} keyedBySlot={keyedBySlot}
        renameToken={renameToken} foldOnce={particleHolders}
        onSelect={stableTreeHandlers.onSelect} onToggle={stableTreeHandlers.onToggle} onReparent={stableTreeHandlers.onReparent}
        onReparentSlot={stableTreeHandlers.onReparentSlot} onMoveAttachment={stableTreeHandlers.onMoveAttachment}
        onSelectSlot={stableTreeHandlers.onSelectSlot} onSelectAttachment={stableTreeHandlers.onSelectAttachment} onToggleAttachment={stableTreeHandlers.onToggleAttachment}
        onRenameBone={stableTreeHandlers.onRenameBone} onRenameSlot={stableTreeHandlers.onRenameSlot} onRenameAttachment={stableTreeHandlers.onRenameAttachment} />
      </section>}
      {showTree && showTransform && bone && ((selected === null && !selectedSlotId) || (animation && animatedLocal)) && (
        <div className="panel-splitter-h" role="separator" aria-label="Resize Transform panel height"
          aria-orientation="horizontal" title="Drag to resize Transform height · double-click to auto-fit"
          onDoubleClick={() => setTransformHeight(null)}
          onPointerDown={e => {
            const current = transformSectionRef.current?.getBoundingClientRect().height ?? 190;
            startHDrag(e, current, true, h => setTransformHeight(Math.max(110, Math.min(540, Math.round(h)))));
          }} />
      )}
      {showTransform && <section ref={transformSectionRef} className={`floating-transform-panel ${transformHeight !== null ? 'resized' : ''}`}
        style={transformHeight !== null ? { height: transformHeight } : undefined} aria-label="Transform panel">
      {bone && selected === null && !selectedSlotId && (
        <div className="bone-properties transform-properties spine-transform" key={bone.id}>
          <div className="transform-header"><h2>Transform · {bone.name}</h2>{transformAxesToggle}</div>
          {setupRows.map(({ label, icon, fields }) => <div className="tf-row" key={label}>
            <span className="tf-name" data-scrub title={`${label}: drag to change`}><UiIcon name={icon} />{label}</span>
            <TransformFields fields={fields} values={bone} scale={label === 'Scale'} onCommit={onChangeBone} />
          </div>)}
          <div className="transform-meta-fields">
            <label>Name<input key={`name-${bone.name}`} defaultValue={bone.name} onBlur={e => { if (e.target.value !== bone.name) onChangeBone({ name: e.target.value }); }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
            {bone.parentId && <label>Parent<select aria-label="Bone parent" value={bone.parentId}
              title="Keep setup world placement. Animation keys stay relative to the new parent."
              onChange={e => onReparentBone(bone.id, e.target.value as Id)}>
              {doc.bones.filter(canParent).map(parent => <option key={parent.id} value={parent.id}>{parent.name}</option>)}
            </select></label>}
            {bone.parentId && <label>Inherit<select aria-label="Bone transform inheritance" value={bone.transformMode}
              onChange={e => onChangeBone({ transformMode: e.target.value as Bone['transformMode'] })}>
              <option value="normal">All transforms</option><option value="onlyTranslation">Translation only</option>
              <option value="noRotationOrReflection">No rotation or reflection</option><option value="noScale">No scale</option>
              <option value="noScaleOrReflection">No scale or reflection</option>
            </select></label>}
          </div>
        </div>
      )}
      {bone && animation && animatedLocal && (
        <div className="bone-properties animate-properties transform-properties spine-transform" key={`${bone.id}-${animation.id}`}>
          <div className="transform-header"><h2>Transform · {bone.name}</h2>{transformAxesToggle}</div>
          {channels.map(({ name, label, fields }) => {
            const keyed = timelines?.[name]?.some(key => Math.abs(key.time - Math.round(time * doc.fps) / doc.fps) < 1e-8);
            return <div className="tf-row channel-row" key={name}>
              <span className="tf-name" data-scrub title={`${label}: drag to change`}><UiIcon name={CHANNEL_ICON[name]} />{label}</span>
              <TransformFields fields={fields} values={animatedLocal} scale={name === 'scale'} onCommit={patch => (autoKey ? onKeyBone : onPreviewBone)(name, patch)} />
              <IconButton icon="key" label={`Key ${name}`} className={`key-btn${keyed ? ' has-key' : ''}`} onClick={() => onKeyBone(name)} />
            </div>;
          })}
        </div>
      )}
      </section>}
    </aside>}
    {onResizeScene && <div className="panel-splitter-v scene-splitter-v" role="separator" aria-label="Resize right sidebar width"
      aria-orientation="vertical" title="Drag to resize sidebar width · double-click to reset"
      onDoubleClick={() => onResetSceneWidth?.()}
      onPointerDown={e => {
        const sidebar = e.currentTarget.nextElementSibling as HTMLElement | null;
        const startW = (sidebar?.getBoundingClientRect().width ?? 279) + 36;
        startVDrag(e, (dx, base) => onResizeScene(dx, base), startW);
      }} />}
    <aside className="sidebar scene-sidebar">
      <div className="section-heading animation-heading"><h2 className="icon-heading"><AnimationIcon />Animations</h2><HelpButton topic="dopesheet" /><IconButton icon="plus" label="+ Animation" title="New animation" onClick={onCreateAnimation} /></div>
      <ul className="list anim-list" style={{ height: animListHeight }}>
        <li className={selected === null ? 'active' : ''} onClick={() => onSelect(null)}><SetupPoseIcon /><span className="list-name">Setup pose</span></li>
        {animations.map(a => {
          const isEditing = renamingAnim?.id === a.id;
          const frames = frameCount(a);
          return <li key={a.id} className={`anim-row ${selected === a.id ? 'active' : ''}`}
            onClick={() => { if (!isEditing) onSelect(a.id); }}
            onDoubleClick={e => { e.stopPropagation(); onSelect(a.id); startAnimRename(a); }}
            title={frames === null ? `${a.name} (double-click to rename)` : `${a.name}: ${frames} frames (double-click to rename)`}>
            <AnimationIcon />
            {isEditing ? <input ref={animRenameInputRef} type="text" className="tree-rename-input anim-rename-input"
              aria-label="Animation name" value={animDraft}
              onChange={e => { setAnimDraft(e.target.value); setAnimError(''); }}
              onBlur={commitAnimRename}
              onKeyDown={e => {
                e.stopPropagation();
                if (e.key === 'Enter') { e.preventDefault(); commitAnimRename(); }
                else if (e.key === 'Escape') { e.preventDefault(); cancelAnimRename(); }
              }}
              onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} />
              : <span className="list-name">{a.name}</span>}
            {!isEditing && frames !== null && <small>{frames}f</small>}
            {!isEditing && <span className="anim-row-actions">
              <IconButton icon="duplicate" label={`Duplicate ${a.name}`} title={`Duplicate ${a.name}`}
                onClick={e => {
                  e.stopPropagation(); setAnimError(''); setConfirmDeleteAnimId(null);
                  try { onDuplicateAnimation(a.id, suggestAnimationCopyName(animations, a.name)); }
                  catch (cause) { setAnimError(cause instanceof Error ? cause.message : String(cause)); }
                }} />
              <IconButton icon="trash" label={`Delete ${a.name}`} title={`Delete ${a.name}`}
                onClick={e => { e.stopPropagation(); setAnimError(''); setConfirmDeleteAnimId(a.id); }} />
            </span>}
          </li>;
        })}
      </ul>
      {animError && <p className="anim-inline-error" role="alert">{animError}</p>}
      {confirmDeleteAnim && <div className="bone-properties animation-actions anim-delete-confirm" role="group" aria-label="Confirm animation deletion">
        <p>Delete “{confirmDeleteAnim.name}” and all its keys?</p>
        <div className="animation-action-buttons">
          <button type="button" aria-label="Confirm delete animation" onClick={() => {
            try { onDeleteAnimation(confirmDeleteAnim.id); setConfirmDeleteAnimId(null); setAnimError(''); }
            catch (cause) { setAnimError(cause instanceof Error ? cause.message : String(cause)); }
          }}>Delete animation</button>
          <button type="button" onClick={() => setConfirmDeleteAnimId(null)}>Cancel</button>
        </div>
      </div>}
      <div className="panel-splitter-h" role="separator" aria-label="Resize Animations list height"
        aria-orientation="horizontal" title="Drag to resize Animations list · double-click to reset"
        onDoubleClick={() => setAnimListHeight(132)}
        onPointerDown={e => startHDrag(e, animListHeight, false, h => setAnimListHeight(Math.max(54, Math.min(380, Math.round(h)))))} />
      {/* Without a properties panel under it, the project tree takes the rest of the sidebar. */}
      <div ref={projectTreeRef} className={`project-tree ${!showProperties ? 'fill' : projectTreeHeight !== null ? 'resized' : ''}`}
        style={showProperties && projectTreeHeight !== null ? { height: projectTreeHeight } : undefined} aria-label="Project tree">
        <ProjectFolder label="Draw Order" icon="drawOrder" topic="attachments" count={drawOrder.length} active={section === 'slots'} expanded={expanded.slots}
          onSelect={() => chooseSection('slots')} onToggle={() => setExpanded(value => ({ ...value, slots: !value.slots }))}>
      <div className="draw-order-panel">
        <p className="panel-help">Back → front</p>
        {drawOrderRowsEl}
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
          <SkinLayers doc={doc} skin={skin} images={images} pinnedIds={pinnedSkinIds} onChangePins={onChangeSkinPins} onDelete={onDeleteSkin}
            onSelect={id => { chooseSection('skins'); onSelectSkin(id); }} />
        </ProjectFolder>
        <ProjectFolder label="Constraints" icon="constraint" topic="constraints" count={constraints.length} active={section === 'constraints'} expanded={expanded.constraints}
          onSelect={() => chooseSection('constraints')} onToggle={() => setExpanded(value => ({ ...value, constraints: !value.constraints }))}>
          <div className="constraint-create" role="group" aria-label="New constraint">
            {NEW_CONSTRAINTS.map(item => <button key={item.kind} type="button" className={creating === item.kind ? 'active' : ''}
              aria-label={`New ${item.label} constraint`} aria-pressed={creating === item.kind} title={item.title}
              onClick={() => { chooseSection('constraints'); setCreating(item.kind); setConstraint(null); }}>
              <UiIcon name="plus" />{item.label}</button>)}
          </div>
          <ConstraintManager doc={doc} setup={!animation} onMove={onMoveConstraint}
            onDelete={(kind, name) => ({ ik: onRemoveIk, transform: onRemoveTransform, path: onRemovePath })[kind](name)} selected={creating ? null : constraint}
            onSelect={(kind, name) => { chooseSection('constraints'); setConstraint({ kind, name }); setCreating(null); }} />
        </ProjectFolder>
        <ProjectFolder label="Events" icon="event" topic="events" count={events.length} active={section === 'events'} expanded={expanded.events}
          onSelect={() => chooseSection('events')} onToggle={() => setExpanded(value => ({ ...value, events: !value.events }))}
          actions={<IconButton icon="plus" label="+ Event" title="New event" onClick={() => { chooseSection('events'); pendingEvent.current = new Set(events.map(item => item.name)); onAddEvent(); }} />}>
          {events.map(item => <div key={item.name} className="event-tree-row">
            <button className="project-node" aria-label={`Edit event ${item.name}`} aria-pressed={eventName === item.name}
            onClick={() => { chooseSection('events'); setEventName(item.name); }}><UiIcon name="key" /><span>{item.name}</span></button>
            <TreeDeleteButton kind="event" name={item.name} onDelete={() => onRemoveEvent(item.name)} />
          </div>)}
          {!events.length && <p className="panel-help">New event → chọn frame → Key event.</p>}
        </ProjectFolder>
        <ProjectFolder label="Particles" icon="particles" topic="particles" count={emitters.length} active={section === 'particles'} expanded={expanded.particles}
          onSelect={() => chooseSection('particles')} onToggle={() => setExpanded(value => ({ ...value, particles: !value.particles }))}
          actions={<IconButton icon="plus" label="+ Particles" title={animation ? 'New particle emitter on the selected bone' : 'Open an animation first: particles are keys of an animation'}
            onClick={() => { chooseSection('particles'); pendingEmitter.current = new Set(emitters.map(item => item.id)); onAddParticles(); }} />}>
          {emitters.map(item => <div key={item.id} className="event-tree-row">
            <button className="project-node" aria-label={`Edit particles ${item.name}`} aria-pressed={emitterId === item.id}
              onClick={() => { chooseSection('particles'); setEmitterId(item.id); }}><UiIcon name="particles" /><span>{item.name}</span>
              <small>{doc.animations.find(anim => anim.id === item.animationId)?.name}</small></button>
            <TreeDeleteButton kind="particle emitter" name={item.name} onDelete={() => onRemoveParticles(item.id)} />
          </div>)}
          {!emitters.length && <p className="panel-help">Mở animation → chọn xương → bấm + để phát hạt.</p>}
        </ProjectFolder>
      </div>
      {/* With only a bone selected there is nothing to show about a slot, so the panel is not drawn at all. */}
      {showProperties && <><div className="panel-splitter-h" role="separator" aria-label="Resize Project tree height"
        aria-orientation="horizontal" title="Drag to resize Project tree · double-click to reset"
        onDoubleClick={() => setProjectTreeHeight(null)}
        onPointerDown={e => {
          const current = projectTreeRef.current?.getBoundingClientRect().height ?? 200;
          startHDrag(e, current, false, h => setProjectTreeHeight(Math.max(90, Math.min(540, Math.round(h)))));
        }} />
      <section className="project-properties" aria-label="Selected item properties">
      {section !== 'slots' && <div className="property-heading"><h2>{propertyTitle}</h2><HelpButton topic={section === 'skins' ? 'skins' : section === 'events' ? 'events' : section === 'particles' ? 'particles' : section === 'constraints' ? constraintKind ?? 'constraints' : 'attachments'} /></div>}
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
        onReparentSlot={onReparentSlot} />
      </>}
      {section === 'constraints' && <>
      {!constraintKind && <div className="property-empty"><strong>Chọn constraint trong cây để chỉnh.</strong><p>Tạo mới: chọn xương, bấm + IK, + Transform hoặc + Path, rồi click xương đích ngay trong viewport. Thứ tự từ trên xuống là thứ tự áp dụng.</p></div>}
      {constraintKind === 'ik' && <IkPanel key={creating ? `new-ik-${ikChain.join('-')}` : activeConstraint?.name} selectedName={activeConstraint?.name ?? null} create={creating === 'ik'} doc={doc} animation={animation ?? null}
        selectedBoneId={ikChain[0] ?? null} initialChildId={ikChain[1] ?? null} time={time} picker={bonePicker} onSelectBone={onSelectBone}
        onAdd={(bones, target) => addConstraint('ik', () => onAddIk(bones, target))} onAddAt={(bones, world) => addConstraint('ik', () => onAddIkAt(bones, world))}
        onChange={onChangeIk} onRemove={onRemoveIk} onKey={onKeyIk}
        onDeleteKey={onDeleteIkKey} onSeek={onSeekKey} />}
      {(constraintKind === 'transform' || constraintKind === 'path') && <ConstraintPanel key={creating ? `new-${creating}` : `${constraintKind}-${activeConstraint?.name}`} kind={constraintKind} selectedName={activeConstraint?.name ?? null} create={!!creating} doc={doc} animation={animation ?? null} time={time} boneIds={chosenBones}
        picker={bonePicker} onSelectBone={onSelectBone}
        onAddTransform={(bones, target) => addConstraint('transform', () => onAddTransform(bones, target))} onChangeTransform={onChangeTransform} onRemoveTransform={onRemoveTransform}
        onKeyTransform={onKeyTransform} onDeleteTransformKey={onDeleteTransformKey}
        onAddPathSlot={onAddPathSlot} onEditPath={onEditPath} onAddPath={(bones, target) => addConstraint('path', () => onAddPath(bones, target))} onChangePath={onChangePath}
        onRemovePath={onRemovePath} onKeyPath={onKeyPath} onDeletePathKey={onDeletePathKey} onSeek={onSeekKey} />}
      </>}
      {section === 'events' && <>
      <EventPanel selectedName={eventName} onSelectName={setEventName} doc={doc} animation={animation ?? null} time={time} onAdd={onAddEvent}
        onChange={onChangeEvent} onRemove={onRemoveEvent} onKey={onKeyEvent}
        onDeleteKey={onDeleteEventKey} onSeek={onSeekKey} />
      </>}
      {section === 'particles' && <ParticlePanel key={activeEmitter?.id ?? 'none'} doc={doc} emitter={activeEmitter} animation={animation ?? null} time={time} skin={skin}
        imageNames={[...images.keys()].sort()} picker={bonePicker} onChange={onChangeParticles} onRemove={onRemoveParticles}
        onSelectAnimation={onSelect} onSelectBone={onSelectBone} />}
      </section></>}
    </aside>
    </>
  );
}
