import { OpacityControl } from './OpacityControl';
import { ArtworkThumbnail } from './ArtworkThumbnail';
import { skinAttachmentSource } from '../core/skin-preview';
import type { RgbaImage } from '../io/image';
import { useState } from 'react';
import { HelpButton } from './HelpWindow';
import type { Id } from '../core/ids';
import { deformAt, deformKeys } from '../core/deform';
import { resolveDeformTarget } from '../core/deform-attachment';
import { pathEditorData, pathInfluences, type PathPaintOptions } from '../core/edit-path';
import { polygonEditorData, polygonInfluences } from '../core/polygon-attachment';
import { poseAt } from '../core/animation';
import { SlotActions } from './SlotActions';
import { IconButton } from './IconButton';
import { AttachmentIcon, SlotIcon, UiIcon } from './icons';
import { meshBoneUsage } from '../core/mesh-weights';
import { slotSkinPlaceholders } from '../core/skin-placeholders';
import { setupOf, setupPositions, vertexCount } from '../core/mesh-weight-math';
import { weightColor } from '../render/weight-colors';
import { formatColor, parseColor, type RGBA } from '../core/color';
import { BLACK, twoColorKeys } from '../core/two-color';
import type { Animation, BlendMode, RegionAttachment, SkeletonDoc, Skin } from '../core/model';

export interface SkinPlaceholderActions {
  select(skinId: Id): void;
  create(): void;
  focus(key: string): void;
  setImage(key: string): void;
  copyFromDefault(key: string): void;
  remove(skinId: Id, key: string): void;
}

export interface MeshWeightActions {
  auto(skinId: Id, key: string, boneIds: Id[]): void;
  smooth(skinId: Id, key: string): void;
  prune(skinId: Id, key: string): void;
  unbind(skinId: Id, key: string): void;
  removeBone(skinId: Id, key: string, boneId: Id): void;
}

interface Props {
  doc: SkeletonDoc;
  skin: Skin;
  previewSkin: Skin;
  images: ReadonlyMap<string, RgbaImage>;
  slotId: Id | null;
  /** An attachment picked in the Tree to edit; ignored while animating. */
  focusKey: string | null;
  animation: Animation | null;
  time: number;
  activeAttachmentKey: string | null;
  onChangeSlotSetup(patch: { attachmentName?: string | null; blend?: BlendMode; darkColor?: RGBA | null }): void;
  onChangeRegion(skinId: Id, key: string,
    patch: Partial<Pick<RegionAttachment, 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY' | 'width' | 'height'>>): void;
  onKeyAttachment(name: string | null): void;
  onDeleteKey(time: number): void;
  onSeekKey(time: number): void;
  activeSlotColor: RGBA | null;
  activeSlotDarkColor: RGBA | null;
  onChangeSlotColor(color: RGBA): void;
  onToggleSlotDarkColor(enabled: boolean): void;
  onChangeSlotDarkColor(color: RGBA): void;
  onKeySlotColor(): void;
  onKeySlotTwoColor(): void;
  onDeleteSlotColorKey(time: number): void;
  onDeleteSlotTwoColorKey(time: number): void;
  onReplaceSkinImage(): void;
  skinActions: SkinPlaceholderActions;
  meshEdit: boolean;
  pathPaint: PathPaintOptions | null;
  onPathPaintChange(options: PathPaintOptions | null): void;
  selectedMeshVertex: number | null;
  onSelectMeshVertex(vertex: number | null): void;
  onToggleMeshEdit(): void;
  onConvertMesh(skinId: Id, key: string): void;
  onMoveMeshVertex(skinId: Id, key: string, vertex: number, x: number, y: number): void;
  onMovePathVertex(skinId: Id, key: string, vertex: number, x: number, y: number): void;
  onChangePolygonEnd(skinId: Id, key: string, end: string): void;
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
  onRenameSlot(name: string): void;
  onReparentSlot?(slotId: Id, boneId: Id): void;
  onDuplicateSlot(): void;
  onDeleteSlot(): void;
  onRenameAttachment(key: string, name: string): void;
  onDeleteAttachment(skinId: Id, key: string): void;
}

const regionFields = ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'width', 'height'] as const;
const blends: BlendMode[] = ['normal', 'additive', 'multiply', 'screen'];
const REGION_SHORT: Record<typeof regionFields[number], string> = { x: 'X', y: 'Y', rotation: 'R', scaleX: 'SX', scaleY: 'SY', width: 'W', height: 'H' };
const BRUSH_LABEL = { add: 'Add', erase: 'Sub', replace: 'Set' } as const;
const BRUSH_TITLE = { add: 'Add weight to the bone', erase: 'Remove weight from the bone', replace: 'Set the weight towards the strength' } as const;
const round = (value: number) => Math.round(value * 100) / 100;

export function SlotPanel({ doc, skin, previewSkin, images, slotId, focusKey, animation, time, activeAttachmentKey,
  onChangeSlotSetup, onChangeRegion, onKeyAttachment, onDeleteKey, onSeekKey,
  activeSlotColor, activeSlotDarkColor, onChangeSlotColor, onToggleSlotDarkColor, onChangeSlotDarkColor, onKeySlotColor, onKeySlotTwoColor, onDeleteSlotColorKey, onDeleteSlotTwoColorKey, onReplaceSkinImage, skinActions, meshEdit, pathPaint, onPathPaintChange, selectedMeshVertex,
  onSelectMeshVertex, onToggleMeshEdit, onConvertMesh, onMoveMeshVertex, onMovePathVertex, onChangePolygonEnd, onInsertMeshVertex, onDeleteMeshVertex,
  onKeyDeform, onEditDeformVertex, onDeleteDeformKey, onCreateLinkedMesh,
  onBindMesh, onAddInfluence, onChangeInfluence, onRemoveInfluence, onMeshWeights,
  onRenameSlot, onReparentSlot, onDuplicateSlot, onDeleteSlot, onRenameAttachment, onDeleteAttachment }: Props) {
  const [deformVertex, setDeformVertex] = useState(0);
  const [linkedKey, setLinkedKey] = useState('');
  const [linkedImage, setLinkedImage] = useState('');
  const [inheritDeform, setInheritDeform] = useState(true);
  const [weightVertex, setWeightVertex] = useState(0);
  const [weightBoneId, setWeightBoneId] = useState('');
  const [pathWeightBone, setPathWeightBone] = useState('');
  const [polygonWeightBone, setPolygonWeightBone] = useState('');
  const [pendingBones, setPendingBones] = useState<Id[]>([]);
  const slot = doc.slots.find(s => s.id === slotId);
  if (!slot) return null;
  const entries = new Map<string, { skinId: Id; attachment: typeof skin.entries[number]['attachment'] }>();
  for (const source of [doc.skins[0], previewSkin]) {
    if (!source) continue;
    for (const entry of source.entries) if (entry.slotId === slot.id) {
      const owner = skinAttachmentSource(doc, previewSkin, slot.id, entry.key) ?? source;
      entries.set(entry.key, { skinId: owner.id, attachment: entry.attachment });
    }
  }
  const shown = animation ? activeAttachmentKey : slot.attachmentName;
  // In Setup, an attachment picked in the Tree is the edit target even when it is not the one drawn.
  const picked = !animation && focusKey !== null && entries.has(focusKey) ? focusKey : null;
  const active = picked ?? shown;
  // The canvas always edits the drawn attachment, so canvas tools wait until the picked one is the drawn one.
  const canvasEditable = active === shown;
  const visibleEntry = active !== null ? entries.get(active) : undefined;
  const pinnedOwner = visibleEntry && visibleEntry.skinId !== skin.id && visibleEntry.skinId !== doc.skins[0]?.id
    ? doc.skins.find(item => item.id === visibleEntry.skinId) : undefined;
  const region = pinnedOwner ? undefined : visibleEntry;
  const regionAttachment = region?.attachment.type === 'region' ? region.attachment : null;
  const mesh = region?.attachment.type === 'mesh' ? region.attachment : null;
  let path: ReturnType<typeof pathEditorData> = null;
  if (!animation && region?.attachment.type === 'preserved' && region.attachment.spineType === 'path') {
    try { path = pathEditorData(doc, slot.id, region.attachment, poseAt(doc, null, 0, previewSkin)); } catch { /* Viewport reports pose errors. */ }
  }
  const pathWeights = pathInfluences(doc, region?.attachment);
  let polygonData: ReturnType<typeof polygonEditorData> = null;
  if (!animation && region?.attachment.type === 'preserved' && ['clipping', 'boundingbox'].includes(region.attachment.spineType)) {
    try { polygonData = polygonEditorData(doc, slot.id, region.attachment, poseAt(doc, null, 0, previewSkin)); }
    catch { /* Viewport reports invalid poses. */ }
  }
  const polygon = polygonData?.xy ?? null;
  const polygonWeights = polygonInfluences(doc, region?.attachment);
  const polygonBoneId = doc.bones.some(bone => bone.id === polygonWeightBone) ? polygonWeightBone : slot.boneId;
  const deformTarget = animation && region && active !== null ? resolveDeformTarget(doc, previewSkin, slot.id, active) : null;
  const deformMesh = deformTarget?.mesh;
  const meshXY = deformMesh && !deformMesh.vertices.weighted ? deformMesh.vertices.xy : null;
  const shownDeformVertex = meshEdit && selectedMeshVertex !== null ? selectedMeshVertex : deformVertex;
  const vertexTotal = mesh ? vertexCount(mesh) : 0;
  let vertex: number[] | null = null;
  if (mesh && selectedMeshVertex !== null && selectedMeshVertex < vertexTotal) {
    if (!mesh.vertices.weighted) vertex = [mesh.vertices.xy[selectedMeshVertex * 2], mesh.vertices.xy[selectedMeshVertex * 2 + 1]];
    else try {
      const { pose, slotBone } = setupOf(doc, slot.id, previewSkin), { local } = setupPositions(doc, pose, slotBone, mesh);
      vertex = [local[selectedMeshVertex * 2], local[selectedMeshVertex * 2 + 1]];
    } catch { /* A zero-scale slot bone: no numeric fields. */ }
  }
  const usage = new Map(mesh ? meshBoneUsage(mesh).map(item => [item.boneId, item]) : []);
  const pending = pendingBones.filter(id => doc.bones.some(bone => bone.id === id) && !usage.has(id));
  const weightBones = mesh?.vertices.weighted ? [...usage.keys(), ...pending] : pending.length ? pending : [slot.boneId];
  const paintBone = weightBones.includes(weightBoneId) ? weightBoneId : weightBones[0];
  const simpleMesh = mesh && !mesh.vertices.weighted && mesh.hull === mesh.vertices.xy.length / 2
    && mesh.triangles.length === 3 * (mesh.hull - 2);
  const keys = animation?.slots?.[slot.id]?.attachment ?? [];
  const keyedNow = keys.some(key => Math.abs(key.time - Math.round(time * doc.fps) / doc.fps) < 1e-8);
  const color = activeSlotColor ?? slot.color;
  const darkColor = activeSlotDarkColor ?? slot.darkColor;
  const colorKeys = animation?.slots?.[slot.id]?.color ?? [];
  const colorKeyedNow = colorKeys.some(key => Math.abs(key.time - Math.round(time * doc.fps) / doc.fps) < 1e-8);
  const twoKeys = twoColorKeys(animation, slot.id);
  const twoKeyedNow = twoKeys.some(key => Math.abs(key.time - Math.round(time * doc.fps) / doc.fps) < 1e-8);
  const deform = animation && deformTarget ? deformAt(animation, deformTarget.skin.name,
    slot.name, deformTarget.key, deformTarget.mesh, time) : null;
  const deformList = animation && deformTarget ? deformKeys(animation, deformTarget.skin.name,
    slot.name, deformTarget.key) : [];

  return <div className="bone-properties slot-properties" key={`${slot.id}-${skin.id}`}>
    <h2 className="icon-heading panel-title" aria-label={`${animation ? 'Animate slot' : 'Slot setup'}: ${slot.name}`}>
      <ArtworkThumbnail images={images} entry={visibleEntry && active !== null ? { slotId: slot.id, key: active, attachment: visibleEntry.attachment } : undefined} />{slot.name}<HelpButton topic="attachments" /><span className={`mode-tag${animation ? ' animate' : ''}`}>{animation ? 'Animate' : 'Setup'}</span></h2>
    <div className="prop-row"><UiIcon name="image" /><select aria-label="Slot image" title="Image shown by the slot" value={shown ?? ''}
      onChange={e => animation ? onKeyAttachment(e.target.value || null) : onChangeSlotSetup({ attachmentName: e.target.value || null })}>
      <option value="">None</option>
      {[...entries.keys()].map(key => <option key={key} value={key}>{key}</option>)}
    </select>
      {!animation && !pinnedOwner && skin.id !== doc.skins[0]?.id && shown !== null &&
        <IconButton icon="replace" label="Replace active image in this skin…" onClick={onReplaceSkinImage} />}</div>
    {!animation && onReparentSlot && <div className="prop-row"><UiIcon name="bone" /><select aria-label="Slot bone" title="Bone this slot is attached to (preserves world placement)"
      value={slot.boneId} onChange={e => onReparentSlot(slot.id, e.target.value as Id)}>
      {doc.bones.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></div>}
    {pinnedOwner && <div className="pinned-attachment-owner"><UiIcon name="pin" /><span>{pinnedOwner.name}</span>
      <button aria-label={`Edit skin ${pinnedOwner.name}`} onClick={() => skinActions.select(pinnedOwner.id)}>Edit skin</button></div>}
    {!canvasEditable && <p className="panel-help picked-hint">“{active}” is not drawn. Click its eye in the Tree to edit it on the canvas.</p>}
    <div className="prop-row color-row">
      <input aria-label="Slot tint" title="Tint" type="color" value={`#${formatColor(color, false)}`}
        onChange={e => onChangeSlotColor({ ...parseColor(e.target.value.slice(1)), a: color.a })} />
      <OpacityControl value={color.a} onCommit={a => onChangeSlotColor({...color,a})} />
      {!animation && <select aria-label="Slot blend" title="Blend mode" value={slot.blend} onChange={e => onChangeSlotSetup({ blend: e.target.value as BlendMode })}>
        {blends.map(blend => <option key={blend} value={blend}>{blend}</option>)}
      </select>}
      {animation && <IconButton icon="key" label="Key color" className={`key-btn${colorKeyedNow ? ' has-key' : ''}`} onClick={onKeySlotColor} />}
    </div>
    {animation && <>
      <div className="key-list slot-key-list">{colorKeys.map(key => <span className="key-chip" key={key.time}>
        <button onClick={() => onSeekKey(key.time)}>{Math.round(key.time * doc.fps)}: {formatColor(key.color)}</button>
        <button aria-label={`Delete color key at frame ${Math.round(key.time * doc.fps)}`}
          onClick={() => onDeleteSlotColorKey(key.time)}>×</button>
      </span>)}</div>
    </>}
    <div className="prop-row dark-color-row">
      <label className="dark-tint-toggle" title="Spine two-color tint (tints dark pixels separately, useful for hit flashes and shadows)">
        <input
          type="checkbox"
          aria-label="Tint black"
          checked={slot.darkColor !== null}
          onChange={e => onToggleSlotDarkColor(e.target.checked)}
        />
        <span>Tint black</span>
      </label>
      {darkColor !== null && <>
        <input
          aria-label="Slot dark tint"
          title="Dark color tint (RGB)"
          type="color"
          value={`#${formatColor(darkColor, false)}`}
          onChange={e => onChangeSlotDarkColor({ ...parseColor(e.target.value.slice(1)), a: 1 })}
        />
        {animation && <IconButton icon="key" label="Key two-color" className={`key-btn${twoKeyedNow ? ' has-key' : ''}`} onClick={onKeySlotTwoColor} />}
      </>}
    </div>
    {animation && twoKeys.length > 0 && (
      <div className="key-list slot-key-list">{twoKeys.map(key => <span className="key-chip" key={key.time}>
        <button onClick={() => onSeekKey(key.time)}>{Math.round(key.time * doc.fps)}: {formatColor(key.light, false)}/{formatColor(key.dark, false)}</button>
        <button aria-label={`Delete two-color key at frame ${Math.round(key.time * doc.fps)}`}
          onClick={() => onDeleteSlotTwoColorKey(key.time)}>×</button>
      </span>)}</div>
    )}
    {animation && deformTarget && region && <div className="region-properties mesh-properties">
      <h2>{mesh || region.attachment.type === 'preserved' && region.attachment.spineType === 'linkedmesh' ? 'Mesh' : region.attachment.type === 'preserved' && region.attachment.spineType === 'path' ? 'Path' : 'Polygon'} deform: {active}</h2>
      <IconButton icon="key" label="Key deform" className="key-btn" onClick={() => onKeyDeform(deformTarget.skin.id, deformTarget.key)} />
      <button className={meshEdit ? 'has-key' : ''} onClick={onToggleMeshEdit}>
        {meshEdit ? 'Finish deform edit' : 'Edit deform on canvas'}
      </button>
      {!meshXY ? <p className="panel-help">Drag weighted points on the canvas; their bone weights are preserved. Numeric coordinates are available for unweighted attachments.</p> : <>
        <label>Vertex<select aria-label="Deform vertex" value={Math.min(shownDeformVertex, meshXY.length / 2 - 1)}
          onChange={e => { const vertex = Number(e.target.value); setDeformVertex(vertex); if (meshEdit) onSelectMeshVertex(vertex); }}>
          {meshXY.filter((_, i) => i % 2 === 0).map((_, i) => <option key={i} value={i}>{i + 1}</option>)}
        </select></label>
        {(['x', 'y'] as const).map((axis, i) => {
          const index = Math.min(shownDeformVertex, meshXY.length / 2 - 1);
          const x = meshXY[index * 2] + (deform?.[index * 2] ?? 0);
          const y = meshXY[index * 2 + 1] + (deform?.[index * 2 + 1] ?? 0);
          const value = i === 0 ? x : y;
          return <label key={axis}>{axis}<input type="number" step="any" key={`${axis}-${index}-${value}`} defaultValue={value}
            onBlur={e => { if (e.target.value !== String(value)) onEditDeformVertex(deformTarget.skin.id, deformTarget.key, index,
              i === 0 ? Number(e.target.value) : x, i === 1 ? Number(e.target.value) : y); }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>;
        })}
      </>}
      <div className="key-list slot-key-list">{deformList.map(key => <span className="key-chip" key={key.time}>
        <button onClick={() => onSeekKey(key.time)}>{Math.round(key.time * doc.fps)}</button>
        <button aria-label={`Delete deform key at frame ${Math.round(key.time * doc.fps)}`}
          onClick={() => onDeleteDeformKey(deformTarget.skin.id, deformTarget.key, key.time)}>×</button>
      </span>)}</div>
    </div>}
    {animation ? <>
      <IconButton icon="key" label="Key attachment" className={`key-btn${keyedNow ? ' has-key' : ''}`} onClick={() => onKeyAttachment(active)} />
      <div className="key-list slot-key-list">{keys.map(key => <span className="key-chip" key={key.time}>
        <button onClick={() => onSeekKey(key.time)}>{Math.round(key.time * doc.fps)}: {key.name ?? 'hidden'}</button>
        <button aria-label={`Delete attachment key at frame ${Math.round(key.time * doc.fps)}`}
          onClick={() => onDeleteKey(key.time)}>×</button>
      </span>)}</div>
      <SlotActions doc={doc} slot={slot} attachmentKey={pinnedOwner ? null : active}
        attachmentSkinId={region?.skinId ?? null} onRenameSlot={onRenameSlot} onDuplicateSlot={onDuplicateSlot} onDeleteSlot={onDeleteSlot}
        onRenameAttachment={onRenameAttachment} onDeleteAttachment={onDeleteAttachment} />
    </> : <>
      <SlotActions doc={doc} slot={slot} attachmentKey={pinnedOwner ? null : active}
        attachmentSkinId={region?.skinId ?? null} onRenameSlot={onRenameSlot} onDuplicateSlot={onDuplicateSlot} onDeleteSlot={onDeleteSlot}
        onRenameAttachment={onRenameAttachment} onDeleteAttachment={onDeleteAttachment} />
      {regionAttachment && region && <div className="region-properties" key={`${region.skinId}-${active}`}>
        <h2 className="section-title" aria-label={`Region: ${active}`}><AttachmentIcon kind="region" />Region</h2>
        <div className="field-grid">{regionFields.map(field => <label key={field} title={field}><span>{REGION_SHORT[field]}</span>
          <input type="number" step="any" aria-label={field}
            key={`${field}-${regionAttachment[field]}`} defaultValue={regionAttachment[field]}
            onBlur={e => { if (e.target.value !== String(regionAttachment[field])) onChangeRegion(region.skinId, active!, { [field]: Number(e.target.value) }); }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>)}</div>
      </div>}
      {region?.attachment.type === 'preserved' && ['clipping', 'boundingbox'].includes(region.attachment.spineType) &&
        <div className="region-properties"><h2>{region.attachment.spineType === 'clipping' ? 'Clipping' : 'Bounding box'}: {active}</h2>
          {region.attachment.spineType === 'clipping' && <label>End slot<select aria-label="Clipping end slot"
            value={typeof region.attachment.raw.end === 'string' ? region.attachment.raw.end : ''}
            onChange={e => onChangePolygonEnd(region.skinId, active!, e.target.value)}>
            <option value="">End of draw order</option>{doc.slots.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
          </select></label>}
          {polygon ? <><button className={meshEdit ? 'has-key' : ''} disabled={!canvasEditable} onClick={onToggleMeshEdit}>
            {meshEdit ? 'Finish polygon edit' : 'Edit polygon'}</button>
            {meshEdit && (() => {
              const index = selectedMeshVertex !== null && selectedMeshVertex < polygon.length / 2 ? selectedMeshVertex : 0;
              const x = polygon[index * 2], y = polygon[index * 2 + 1];
              return <><label>Point<select aria-label="Polygon point" value={index} onChange={e => onSelectMeshVertex(Number(e.target.value))}>
                {Array.from({ length: polygon.length / 2 }, (_, i) => <option key={i} value={i}>{i + 1}</option>)}
              </select></label>{(['x', 'y'] as const).map(axis => <label key={axis}>{axis}<input aria-label={`Polygon point ${axis}`}
                type="number" step="any" key={`${index}-${axis}-${axis === 'x' ? x : y}`} defaultValue={axis === 'x' ? x : y}
                onBlur={e => { const value = Number(e.target.value); if (e.target.value !== String(axis === 'x' ? x : y))
                  onMovePathVertex(region.skinId, active!, index, axis === 'x' ? value : x, axis === 'y' ? value : y); }}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>)}
                {!polygonData?.weighted && <><button onClick={() => onInsertMeshVertex(region.skinId, active!)}>Insert polygon point</button>
                <button disabled={polygon.length <= 6} onClick={() => onDeleteMeshVertex(region.skinId, active!)}>Delete polygon point</button></>}
                <p className="panel-help">Drag points on the canvas. Move the clipping slot in draw order to choose what it affects. Remove deform keys before changing point or influence counts.</p></>;
            })()}</> : <p className="panel-help">This polygon has invalid vertex data.</p>}
          {polygon && <div className="weight-editor polygon-weight-editor">
            <h3>Polygon weights</h3>
            <label>Bone<select aria-label="Polygon weight bone" value={polygonBoneId}
              onChange={e => setPolygonWeightBone(e.target.value)}>
              {doc.bones.map(bone => <option key={bone.id} value={bone.id}>{bone.name}</option>)}
            </select></label>
            {!polygonWeights ? <button onClick={() => onBindMesh(region.skinId, active!, polygonBoneId)}>
              Bind polygon to bone</button> : (() => {
              const index = selectedMeshVertex !== null && selectedMeshVertex >= 0 && selectedMeshVertex < polygonWeights.length
                ? selectedMeshVertex : 0, influence = polygonWeights[index];
              if (!influence) return null;
              return <>
                <label>Point<select aria-label="Polygon weight point" value={index}
                  onChange={e => onSelectMeshVertex(Number(e.target.value))}>
                  {polygonWeights.map((_, i) => <option key={i} value={i}>{i + 1}</option>)}
                </select></label>
                {influence.boneIds.map((boneId, i) => <div className="influence-row" key={`${boneId}-${i}`}>
                  <strong>{doc.bones.find(bone => bone.id === boneId)?.name ?? 'Missing bone'}</strong>
                  <label>Weight<input aria-label={`Polygon weight for ${doc.bones.find(bone => bone.id === boneId)?.name}`}
                    type="number" min="0" max="1" step="0.05" key={`${index}-${boneId}-${influence.weights[i]}`}
                    defaultValue={influence.weights[i]}
                    onBlur={e => { if (e.target.value !== String(influence.weights[i])) onChangeInfluence(region.skinId,
                      active!, index, boneId, { weight: Number(e.target.value) }); }}
                    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
                  <button disabled={influence.boneIds.length === 1} onClick={() => onRemoveInfluence(region.skinId,
                    active!, index, boneId)}>Remove polygon influence</button>
                </div>)}
                <button disabled={influence.boneIds.includes(polygonBoneId)}
                  onClick={() => onAddInfluence(region.skinId, active!, index, polygonBoneId)}>Add polygon influence</button>
              </>;
            })()}
          </div>}
        </div>}
      {region?.attachment.type === 'preserved' && region.attachment.spineType === 'path' && <div className="region-properties path-properties">
        <h2>Path: {active}</h2>
        {path ? <>
          <button className={meshEdit ? 'has-key' : ''} disabled={!canvasEditable} onClick={onToggleMeshEdit}>
            {meshEdit ? 'Finish path edit' : 'Edit path points'}
          </button>
          <div className="weight-editor path-weight-editor">
            <h3>Path weights</h3>
            <label>Bone<select aria-label="Path weight bone" value={pathWeightBone || slot.boneId}
              onChange={e => { setPathWeightBone(e.target.value); if (pathPaint) onPathPaintChange({ ...pathPaint, boneId: e.target.value }); }}>
              {doc.bones.map(bone => <option key={bone.id} value={bone.id}>{bone.name}</option>)}
            </select></label>
            {!pathWeights ? <button onClick={() => onBindMesh(region.skinId, active!, pathWeightBone || slot.boneId)}>
              Bind path to bone</button> : (() => {
              const index = selectedMeshVertex !== null && selectedMeshVertex >= 0 && selectedMeshVertex < pathWeights.length
                ? selectedMeshVertex : 0, influence = pathWeights[index];
              if (!influence) return null;
              return <>
                <label>Point<select aria-label="Path weight point" value={index}
                  onChange={e => onSelectMeshVertex(Number(e.target.value))}>
                  {pathWeights.map((_, i) => <option key={i} value={i}>{i + 1}</option>)}
                </select></label>
                {influence.boneIds.map((boneId, i) => <div className="influence-row" key={`${boneId}-${i}`}>
                  <strong>{doc.bones.find(bone => bone.id === boneId)?.name ?? 'Missing bone'}</strong>
                  <label>Weight<input aria-label={`Path weight for ${doc.bones.find(bone => bone.id === boneId)?.name}`}
                    type="number" min="0" max="1" step="0.05" key={`${index}-${boneId}-${influence.weights[i]}`}
                    defaultValue={influence.weights[i]}
                    onBlur={e => { if (e.target.value !== String(influence.weights[i])) onChangeInfluence(region.skinId,
                      active!, index, boneId, { weight: Number(e.target.value) }); }}
                    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
                  <button disabled={influence.boneIds.length === 1} onClick={() => onRemoveInfluence(region.skinId,
                    active!, index, boneId)}>Remove path influence</button>
                </div>)}
                <button disabled={influence.boneIds.includes(pathWeightBone || slot.boneId)}
                  onClick={() => onAddInfluence(region.skinId, active!, index, pathWeightBone || slot.boneId)}>Add path influence</button>
                <button className={pathPaint ? 'has-key' : ''} disabled={!canvasEditable} onClick={() => onPathPaintChange(pathPaint ? null
                  : { boneId: pathWeightBone || slot.boneId, radius: 36, strength: 0.25, mode: 'add' })}>
                  {pathPaint ? 'Finish weight painting' : 'Paint path weights'}
                </button>
                {pathPaint && <>
                  <label>Mode<select aria-label="Path brush mode" value={pathPaint.mode}
                    onChange={e => onPathPaintChange({ ...pathPaint, mode: e.target.value as PathPaintOptions['mode'] })}>
                    <option value="add">Add</option><option value="erase">Erase</option>
                  </select></label>
                  <label>Radius<input aria-label="Path brush radius" type="number" min="8" max="150" step="1"
                    value={pathPaint.radius} onChange={e => { const value = Number(e.target.value);
                      if (value >= 8 && value <= 150) onPathPaintChange({ ...pathPaint, radius: value }); }} /></label>
                  <label>Strength<input aria-label="Path brush strength" type="number" min="0.01" max="1" step="0.05"
                    value={pathPaint.strength} onChange={e => { const value = Number(e.target.value);
                      if (value >= 0.01 && value <= 1) onPathPaintChange({ ...pathPaint, strength: value }); }} /></label>
                  <p className="panel-help">Paint over points to add or erase the selected bone's weight. Teal is zero and red is full weight; each stroke is one undo step.</p>
                </>}
              </>;
            })()}
          </div>
          {meshEdit && (() => {
            const count = path.xy.length / 2, first = path.closed ? 0 : 1, end = path.closed ? count : count - 1;
            const index = selectedMeshVertex !== null && selectedMeshVertex >= first && selectedMeshVertex < end
              ? selectedMeshVertex : first;
            const x = path.xy[index * 2], y = path.xy[index * 2 + 1];
            return <>
              <label>Point<select aria-label="Path point" value={index} onChange={e => onSelectMeshVertex(Number(e.target.value))}>
                {Array.from({ length: end - first }, (_, i) => first + i).map(i => <option key={i} value={i}>
                  {i % 3 === 1 ? `Knot ${i + 1}` : `Handle ${i + 1}`}
                </option>)}
              </select></label>
              {(['x', 'y'] as const).map(axis => <label key={axis}>{axis}<input aria-label={`Path point ${axis}`}
                type="number" step="any" key={`${index}-${axis}-${axis === 'x' ? x : y}`} defaultValue={axis === 'x' ? x : y}
                onBlur={e => { const value = Number(e.target.value); if (e.target.value !== String(axis === 'x' ? x : y))
                  onMovePathVertex(region.skinId, active!, index, axis === 'x' ? value : x, axis === 'y' ? value : y); }}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>)}
              {!path!.weighted && <>
                <button disabled={index % 3 !== 1 || (!path.closed && index === count - 2)}
                  onClick={() => onInsertMeshVertex(region.skinId, active!)}>Insert path knot after selected</button>
                <button disabled={count <= 6 || index % 3 !== 1 || (!path.closed && (index === 1 || index === count - 2))}
                  onClick={() => onDeleteMeshVertex(region.skinId, active!)}>Delete selected path knot</button>
              </>}
              <p className="panel-help">Drag knots or handles on the canvas to reshape the path.
                {path!.weighted && ' Each point moves with all its existing bone influences.'}</p>
            </>;
          })()}
        </> : <p className="panel-help">Path points or weights are invalid, or the slot bone has zero scale.</p>}
      </div>}
      <SkinGrid doc={doc} skin={skin} slotId={slot.id} active={active} actions={skinActions} />
      {mesh && region && <div className="region-properties mesh-properties" key={`${region.skinId}-${active}`}>
        <h2 className="section-title" aria-label={`Mesh: ${active}`}><AttachmentIcon kind="mesh" />Mesh
          <small>{vertexTotal}v · {mesh.triangles.length / 3}t</small></h2>
        <div className="icon-toolbar" role="toolbar" aria-label="Mesh tools">
          {vertex && selectedMeshVertex !== null && <span className="vertex-fields">
            <span className="vertex-tag" title="Selected vertex">#{selectedMeshVertex + 1}</span>
            {(['x', 'y'] as const).map((axis, i) => <input key={`${selectedMeshVertex}-${axis}-${vertex[i]}`} aria-label={axis} title={axis}
              type="number" step="any" defaultValue={round(vertex[i])}
              onBlur={e => { if (e.target.value !== String(round(vertex[i]))) onMoveMeshVertex(region.skinId, active!, selectedMeshVertex,
                i === 0 ? Number(e.target.value) : vertex[0], i === 1 ? Number(e.target.value) : vertex[1]); }}
              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />)}
          </span>}
        </div>
        <div className="weight-editor mesh-weights">
          <h3 className="section-title"><UiIcon name="weights" />Weights<HelpButton topic="weights" />
            <span className="title-tools">
              {!mesh.vertices.weighted
                ? <IconButton icon="bind" label="Bind mesh to bone" title="Bind to the listed bones with Auto weights"
                  onClick={() => onMeshWeights.auto(region.skinId, active!, weightBones)} />
                : <>
                  <IconButton icon="auto" label="Auto weights" title="Auto: weight by distance to the listed bones"
                    onClick={() => onMeshWeights.auto(region.skinId, active!, weightBones)} />
                  <IconButton icon="smooth" label="Smooth weights" onClick={() => onMeshWeights.smooth(region.skinId, active!)} />
                  <IconButton icon="prune" label="Prune weights" title="Prune: drop influences under 5%, keep 4 bones per vertex"
                    onClick={() => onMeshWeights.prune(region.skinId, active!)} />
                  <IconButton icon="brush" label={pathPaint ? 'Finish weight painting' : 'Paint weights'} aria-pressed={pathPaint !== null}
                    className={pathPaint ? 'tool-on' : ''} disabled={!canvasEditable}
                    onClick={() => onPathPaintChange(pathPaint ? null : { boneId: paintBone, radius: 36, strength: 0.25, mode: 'add' })} />
                  <IconButton icon="unbind" label="Unbind mesh" title="Remove the weights; the mesh keeps its shape"
                    onClick={() => onMeshWeights.unbind(region.skinId, active!)} />
                </>}
            </span></h3>
          <ul className="weight-bones" aria-label="Weight bones">
            {weightBones.map((boneId, i) => {
              const name = doc.bones.find(bone => bone.id === boneId)?.name ?? 'Missing bone', used = usage.get(boneId);
              return <li key={boneId} className={boneId === paintBone ? 'active' : ''}>
                <button className="weight-bone" aria-pressed={boneId === paintBone} title={`Paint ${name}`}
                  onClick={() => { setWeightBoneId(boneId); if (pathPaint) onPathPaintChange({ ...pathPaint, boneId }); }}>
                  <span className="bone-swatch" style={{ background: weightColor(i) }} /><span className="list-name">{name}</span>
                  {used && <small>{Math.round(used.total / vertexTotal * 100)}%</small>}</button>
                <IconButton icon="trash" label={`Remove ${name} from weights`} disabled={weightBones.length === 1}
                  onClick={() => { setPendingBones(list => list.filter(id => id !== boneId));
                    if (used) onMeshWeights.removeBone(region.skinId, active!, boneId); }} />
              </li>;
            })}
          </ul>
          <select aria-label="Weight bone" title="Add a bone to the list" value=""
            onChange={e => { const id = e.target.value; if (!id) return; setPendingBones(list => list.length || mesh.vertices.weighted ? [...list, id] : [slot.boneId, id]); setWeightBoneId(id);
              if (pathPaint) onPathPaintChange({ ...pathPaint, boneId: id }); }}>
            <option value="">+ Bone</option>
            {doc.bones.filter(bone => !weightBones.includes(bone.id)).map(bone => <option key={bone.id} value={bone.id}>{bone.name}</option>)}
          </select>
          {pathPaint && <div className="brush-row" role="group" aria-label="Weight brush">
            {(['add', 'erase', 'replace'] as const).map(mode => <button key={mode} aria-pressed={pathPaint.mode === mode}
              className={pathPaint.mode === mode ? 'tool-on' : ''} title={BRUSH_TITLE[mode]}
              onClick={() => onPathPaintChange({ ...pathPaint, mode })}>{BRUSH_LABEL[mode]}</button>)}
            <input aria-label="Brush radius" title="Brush radius (px)" type="number" min="8" max="150" step="1" value={pathPaint.radius}
              onChange={e => { const value = Number(e.target.value); if (value >= 8 && value <= 150) onPathPaintChange({ ...pathPaint, radius: value }); }} />
            <input aria-label="Brush strength" title="Brush strength" type="number" min="0.01" max="1" step="0.05" value={pathPaint.strength}
              onChange={e => { const value = Number(e.target.value); if (value >= 0.01 && value <= 1) onPathPaintChange({ ...pathPaint, strength: value }); }} />
          </div>}
          {mesh.vertices.weighted && (() => {
            const index = selectedMeshVertex !== null && selectedMeshVertex < mesh.vertices.influences.length ? selectedMeshVertex
              : Math.min(weightVertex, mesh.vertices.influences.length - 1);
            const influence = mesh.vertices.influences[index];
            if (!influence) return null;
            return <details className="sub-details vertex-weights">
              <summary>Vertex <select aria-label="Weight vertex" value={index} onClick={e => e.stopPropagation()}
                onChange={e => { setWeightVertex(Number(e.target.value)); onSelectMeshVertex(Number(e.target.value)); }}>
                {mesh.vertices.influences.map((_, i) => <option key={i} value={i}>#{i + 1}</option>)}
              </select></summary>
              {influence.boneIds.map((boneId, i) => <div className="influence-row" key={boneId}>
                <span className="list-name">{doc.bones.find(b => b.id === boneId)?.name ?? 'Missing bone'}</span>
                {(['weight', 'x', 'y'] as const).map(field => {
                  const value = field === 'weight' ? influence.weights[i] : field === 'x' ? influence.xs[i] : influence.ys[i];
                  return <input key={`${index}-${boneId}-${field}-${value}`} aria-label={`${field} for ${doc.bones.find(b => b.id === boneId)?.name}`}
                    title={field} type="number" step="any" defaultValue={round(value)}
                    onBlur={e => { if (e.target.value !== String(round(value))) onChangeInfluence(region.skinId, active!, index, boneId,
                      { [field]: Number(e.target.value) }); }}
                    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
                })}
                <IconButton icon="trash" label="Remove influence" disabled={influence.boneIds.length === 1}
                  onClick={() => onRemoveInfluence(region.skinId, active!, index, boneId)} />
              </div>)}
              <IconButton icon="plus" label="Add influence" title={`Add ${doc.bones.find(b => b.id === paintBone)?.name ?? 'bone'} to this vertex`}
                disabled={influence.boneIds.includes(paintBone)} onClick={() => onAddInfluence(region.skinId, active!, index, paintBone)} />
            </details>;
          })()}
        </div>
        <details className="sub-details linked-mesh">
          <summary><UiIcon name="link" />Linked mesh</summary>
          <input aria-label="Linked mesh key" placeholder="Key" value={linkedKey} onChange={e => setLinkedKey(e.target.value)} />
          <input aria-label="Linked mesh image" placeholder="Image path" value={linkedImage} onChange={e => setLinkedImage(e.target.value)} />
          <label className="check" title="Use this mesh's deform keys"><input aria-label="Inherit deform" type="checkbox" checked={inheritDeform}
            onChange={e => setInheritDeform(e.target.checked)} />Deform</label>
          <IconButton icon="plus" label="Create linked mesh" disabled={!linkedKey.trim() || !linkedImage.trim()}
            onClick={() => { onCreateLinkedMesh(region.skinId, active!, linkedKey, linkedImage, inheritDeform); setLinkedKey(''); }} />
        </details>
      </div>}
      {region?.attachment.type === 'preserved' && region.attachment.spineType === 'linkedmesh' &&
        <p className="panel-help">Linked to {String(region.attachment.raw.parent)}.</p>}
    </>}
  </div>;
}

/**
 * Spine-style skin placeholders for one slot: a row per attachment key, a column per skin, a filled cell where that
 * skin has its own attachment. Clicking a cell views that skin and picks the key; the tools act on the viewed skin.
 */
function SkinGrid({ doc, skin, slotId, active, actions }: { doc: SkeletonDoc; skin: Skin; slotId: Id; active: string | null;
  actions: SkinPlaceholderActions }) {
  const placeholders = slotSkinPlaceholders(doc, slotId), base = doc.skins[0];
  const current = placeholders.find(item => item.key === active);
  const owned = !!current?.skinIds.includes(skin.id), isDefault = skin.id === base?.id;
  return <div className="region-properties skin-placeholders">
    <h2 className="section-title" aria-label="Skin placeholders"><UiIcon name="skin" />Skin images<HelpButton topic="skins" />
      <span className="title-tools"><IconButton icon="plus" label="New skin" onClick={actions.create} /></span></h2>
    {placeholders.length > 0 && <div className="skin-grid-scroll"><table className="skin-grid">
      <thead><tr><th />{doc.skins.map(item => <th key={item.id}>
        <button className={item.id === skin.id ? 'current' : ''} aria-pressed={item.id === skin.id} title={`View skin ${item.name}`}
          onClick={() => actions.select(item.id)}>{item.name}</button></th>)}</tr></thead>
      <tbody>{placeholders.map(item => <tr key={item.key} className={item.key === active ? 'active' : ''}>
        <th><button title={item.key} onClick={() => actions.focus(item.key)}>{item.key}</button></th>
        {doc.skins.map(column => { const has = item.skinIds.includes(column.id);
          return <td key={column.id}><button className={`skin-cell${has ? ' own' : ''}${column.id === skin.id ? ' current' : ''}`}
            aria-label={`${item.key} in ${column.name}${has ? '' : ' (empty)'}`} title={has ? `${column.name} has its own ${item.key}`
              : column.id === base?.id ? 'Not in the default skin' : `${column.name} uses the default ${item.key}`}
            onClick={() => { actions.select(column.id); actions.focus(item.key); }} /></td>; })}
      </tr>)}</tbody>
    </table></div>}
    {active && !isDefault && <div className="icon-toolbar" role="toolbar" aria-label="Skin placeholder tools">
      <span className="toolbar-caption" title={`${active} in skin ${skin.name}`}>{skin.name} · {active}</span>
      <IconButton icon="image" label={`Set ${active} image in ${skin.name}…`} onClick={() => actions.setImage(active)} />
      <IconButton icon="duplicate" label={`Copy default ${active} into ${skin.name}`}
        disabled={owned || !current?.skinIds.includes(base?.id ?? '')} onClick={() => actions.copyFromDefault(active)} />
      <IconButton icon="trash" label={`Remove ${active} from ${skin.name}`} disabled={!owned} onClick={() => actions.remove(skin.id, active)} />
    </div>}
  </div>;
}
