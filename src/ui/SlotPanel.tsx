import { useState } from 'react';
import type { Id } from '../core/ids';
import { deformAt, deformKeys } from '../core/deform';
import { deformAttachment } from '../core/deform-attachment';
import { pathEditorData, pathInfluences, type PathPaintOptions } from '../core/edit-path';
import { polygonEditorData, polygonInfluences } from '../core/polygon-attachment';
import { poseAt } from '../core/animation';
import { SlotActions } from './SlotActions';
import { formatColor, parseColor, type RGBA } from '../core/color';
import type { Animation, BlendMode, RegionAttachment, SkeletonDoc, Skin } from '../core/model';

interface Props {
  doc: SkeletonDoc;
  skin: Skin;
  slotId: Id | null;
  /** An attachment picked in the Tree to edit; ignored while animating. */
  focusKey: string | null;
  animation: Animation | null;
  time: number;
  activeAttachmentKey: string | null;
  onChangeSlotSetup(patch: { attachmentName?: string | null; blend?: BlendMode }): void;
  onChangeRegion(skinId: Id, key: string,
    patch: Partial<Pick<RegionAttachment, 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY' | 'width' | 'height'>>): void;
  onKeyAttachment(name: string | null): void;
  onDeleteKey(time: number): void;
  onSeekKey(time: number): void;
  activeSlotColor: RGBA | null;
  onChangeSlotColor(color: RGBA): void;
  onKeySlotColor(): void;
  onDeleteSlotColorKey(time: number): void;
  onReplaceSkinImage(): void;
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
  onRenameSlot(name: string): void;
  onDeleteSlot(): void;
  onRenameAttachment(key: string, name: string): void;
  onDeleteAttachment(skinId: Id, key: string): void;
}

const regionFields = ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'width', 'height'] as const;
const blends: BlendMode[] = ['normal', 'additive', 'multiply', 'screen'];

export function SlotPanel({ doc, skin, slotId, focusKey, animation, time, activeAttachmentKey,
  onChangeSlotSetup, onChangeRegion, onKeyAttachment, onDeleteKey, onSeekKey,
  activeSlotColor, onChangeSlotColor, onKeySlotColor, onDeleteSlotColorKey, onReplaceSkinImage, meshEdit, pathPaint, onPathPaintChange, selectedMeshVertex,
  onSelectMeshVertex, onToggleMeshEdit, onConvertMesh, onMoveMeshVertex, onMovePathVertex, onChangePolygonEnd, onInsertMeshVertex, onDeleteMeshVertex,
  onKeyDeform, onEditDeformVertex, onDeleteDeformKey, onCreateLinkedMesh,
  onBindMesh, onAddInfluence, onChangeInfluence, onRemoveInfluence,
  onRenameSlot, onDeleteSlot, onRenameAttachment, onDeleteAttachment }: Props) {
  const [deformVertex, setDeformVertex] = useState(0);
  const [linkedKey, setLinkedKey] = useState('');
  const [linkedImage, setLinkedImage] = useState('');
  const [inheritDeform, setInheritDeform] = useState(true);
  const [weightVertex, setWeightVertex] = useState(0);
  const [weightBoneId, setWeightBoneId] = useState('');
  const [pathWeightBone, setPathWeightBone] = useState('');
  const [polygonWeightBone, setPolygonWeightBone] = useState('');
  const slot = doc.slots.find(s => s.id === slotId);
  if (!slot) return null;
  const entries = new Map<string, { skinId: Id; attachment: typeof skin.entries[number]['attachment'] }>();
  for (const source of [doc.skins[0], skin]) {
    if (!source) continue;
    for (const entry of source.entries) if (entry.slotId === slot.id) {
      entries.set(entry.key, { skinId: source.id, attachment: entry.attachment });
    }
  }
  const shown = animation ? activeAttachmentKey : slot.attachmentName;
  // In Setup, an attachment picked in the Tree is the edit target even when it is not the one drawn.
  const picked = !animation && focusKey !== null && entries.has(focusKey) ? focusKey : null;
  const active = picked ?? shown;
  // The canvas always edits the drawn attachment, so canvas tools wait until the picked one is the drawn one.
  const canvasEditable = active === shown;
  const region = active !== null ? entries.get(active) : undefined;
  const regionAttachment = region?.attachment.type === 'region' ? region.attachment : null;
  const mesh = region?.attachment.type === 'mesh' ? region.attachment : null;
  let path: ReturnType<typeof pathEditorData> = null;
  if (!animation && region?.attachment.type === 'preserved' && region.attachment.spineType === 'path') {
    try { path = pathEditorData(doc, slot.id, region.attachment, poseAt(doc, null, 0, skin)); } catch { /* Viewport reports pose errors. */ }
  }
  const pathWeights = pathInfluences(doc, region?.attachment);
  let polygonData: ReturnType<typeof polygonEditorData> = null;
  if (!animation && region?.attachment.type === 'preserved' && ['clipping', 'boundingbox'].includes(region.attachment.spineType)) {
    try { polygonData = polygonEditorData(doc, slot.id, region.attachment, poseAt(doc, null, 0, skin)); }
    catch { /* Viewport reports invalid poses. */ }
  }
  const polygon = polygonData?.xy ?? null;
  const polygonWeights = polygonInfluences(doc, region?.attachment);
  const polygonBoneId = doc.bones.some(bone => bone.id === polygonWeightBone) ? polygonWeightBone : slot.boneId;
  const deformMesh = deformAttachment(doc, region?.attachment);
  const meshXY = deformMesh && !deformMesh.vertices.weighted ? deformMesh.vertices.xy : null;
  const shownDeformVertex = meshEdit && selectedMeshVertex !== null ? selectedMeshVertex : deformVertex;
  const vertex = mesh && !mesh.vertices.weighted && selectedMeshVertex !== null && selectedMeshVertex < mesh.vertices.xy.length / 2
    ? [mesh.vertices.xy[selectedMeshVertex * 2], mesh.vertices.xy[selectedMeshVertex * 2 + 1]] : null;
  const simpleMesh = mesh && !mesh.vertices.weighted && mesh.hull === mesh.vertices.xy.length / 2
    && mesh.triangles.length === 3 * (mesh.hull - 2);
  const keys = animation?.slots?.[slot.id]?.attachment ?? [];
  const keyedNow = keys.some(key => Math.abs(key.time - Math.round(time * doc.fps) / doc.fps) < 1e-8);
  const color = activeSlotColor ?? slot.color;
  const colorKeys = animation?.slots?.[slot.id]?.color ?? [];
  const colorKeyedNow = colorKeys.some(key => Math.abs(key.time - Math.round(time * doc.fps) / doc.fps) < 1e-8);
  const deform = animation && deformMesh && region ? deformAt(animation, doc.skins.find(s => s.id === region.skinId)!.name,
    slot.name, active!, deformMesh, time) : null;
  const deformList = animation && deformMesh && region ? deformKeys(animation, doc.skins.find(s => s.id === region.skinId)!.name,
    slot.name, active!) : [];

  return <div className="bone-properties slot-properties" key={`${slot.id}-${skin.id}`}>
    <h2>{animation ? 'Animate slot' : 'Slot setup'}: {slot.name}</h2>
    <label>Image<select aria-label="Slot image" value={shown ?? ''}
      onChange={e => animation ? onKeyAttachment(e.target.value || null) : onChangeSlotSetup({ attachmentName: e.target.value || null })}>
      <option value="">None (hidden)</option>
      {[...entries.keys()].map(key => <option key={key} value={key}>{key}</option>)}
    </select></label>
    {!canvasEditable && <p className="panel-help picked-hint">“{active}” is not drawn in the setup pose. Numbers and weights can be edited here;
      click its eye in the Tree to draw it and edit points on the canvas.</p>}
    <label>Tint<input aria-label="Slot tint" type="color" value={`#${formatColor(color, false)}`}
      onChange={e => onChangeSlotColor({ ...parseColor(e.target.value.slice(1)), a: color.a })} /></label>
    <label>Opacity<input aria-label="Slot opacity" type="number" min="0" max="1" step="0.01"
      key={`opacity-${color.a}`} defaultValue={color.a}
      onBlur={e => { if (e.target.value !== String(color.a)) onChangeSlotColor({ ...color, a: Number(e.target.value) }); }}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
    {animation && <>
      <button className={colorKeyedNow ? 'has-key' : ''} onClick={onKeySlotColor}>Key color</button>
      <div className="key-list slot-key-list">{colorKeys.map(key => <span className="key-chip" key={key.time}>
        <button onClick={() => onSeekKey(key.time)}>{Math.round(key.time * doc.fps)}: {formatColor(key.color)}</button>
        <button aria-label={`Delete color key at frame ${Math.round(key.time * doc.fps)}`}
          onClick={() => onDeleteSlotColorKey(key.time)}>×</button>
      </span>)}</div>
    </>}
    {animation && deformMesh && region && <div className="region-properties mesh-properties">
      <h2>{mesh ? 'Mesh' : region.attachment.type === 'preserved' && region.attachment.spineType === 'path' ? 'Path' : 'Polygon'} deform: {active}</h2>
      <button onClick={() => onKeyDeform(region.skinId, active!)}>Key deform</button>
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
            onBlur={e => { if (e.target.value !== String(value)) onEditDeformVertex(region.skinId, active!, index,
              i === 0 ? Number(e.target.value) : x, i === 1 ? Number(e.target.value) : y); }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>;
        })}
      </>}
      <div className="key-list slot-key-list">{deformList.map(key => <span className="key-chip" key={key.time}>
        <button onClick={() => onSeekKey(key.time)}>{Math.round(key.time * doc.fps)}</button>
        <button aria-label={`Delete deform key at frame ${Math.round(key.time * doc.fps)}`}
          onClick={() => onDeleteDeformKey(region.skinId, active!, key.time)}>×</button>
      </span>)}</div>
    </div>}
    {animation ? <>
      <button className={keyedNow ? 'has-key' : ''} onClick={() => onKeyAttachment(active)}>Key attachment</button>
      <div className="key-list slot-key-list">{keys.map(key => <span className="key-chip" key={key.time}>
        <button onClick={() => onSeekKey(key.time)}>{Math.round(key.time * doc.fps)}: {key.name ?? 'hidden'}</button>
        <button aria-label={`Delete attachment key at frame ${Math.round(key.time * doc.fps)}`}
          onClick={() => onDeleteKey(key.time)}>×</button>
      </span>)}</div>
    </> : <>
      <SlotActions doc={doc} slot={slot} attachmentKey={active}
        attachmentSkinId={region?.skinId ?? null} onRenameSlot={onRenameSlot} onDeleteSlot={onDeleteSlot}
        onRenameAttachment={onRenameAttachment} onDeleteAttachment={onDeleteAttachment} />
      <label>Blend<select aria-label="Slot blend" value={slot.blend} onChange={e => onChangeSlotSetup({ blend: e.target.value as BlendMode })}>
        {blends.map(blend => <option key={blend} value={blend}>{blend}</option>)}
      </select></label>
      {skin.id !== doc.skins[0]?.id && shown !== null &&
        <button onClick={onReplaceSkinImage}>Replace active image in this skin…</button>}
      {regionAttachment && region && <div className="region-properties" key={`${region.skinId}-${active}`}>
        <h2>Region: {active}</h2>
        {regionFields.map(field => <label key={field}>{field}<input type="number" step="any"
          key={`${field}-${regionAttachment[field]}`} defaultValue={regionAttachment[field]}
          onBlur={e => { if (e.target.value !== String(regionAttachment[field])) onChangeRegion(region.skinId, active!, { [field]: Number(e.target.value) }); }}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>)}
      </div>}
      {regionAttachment && region && <button onClick={() => onConvertMesh(region.skinId, active!)}>Convert to mesh</button>}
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
      {mesh && region && <div className="region-properties mesh-properties" key={`${region.skinId}-${active}`}>
        <h2>Mesh: {active}</h2>
        <label>Linked key<input aria-label="Linked mesh key" value={linkedKey} onChange={e => setLinkedKey(e.target.value)} /></label>
        <label>Image path<input aria-label="Linked mesh image" value={linkedImage} onChange={e => setLinkedImage(e.target.value)} /></label>
        <label>Inherit deform<input aria-label="Inherit deform" type="checkbox" checked={inheritDeform}
          onChange={e => setInheritDeform(e.target.checked)} /></label>
        <button disabled={!linkedKey.trim() || !linkedImage.trim()}
          onClick={() => { onCreateLinkedMesh(region.skinId, active!, linkedKey, linkedImage, inheritDeform); setLinkedKey(''); }}>Create linked mesh</button>
        <button className={meshEdit ? 'has-key' : ''} disabled={mesh.vertices.weighted || !canvasEditable} onClick={onToggleMeshEdit}>
          {meshEdit ? 'Finish mesh edit' : 'Edit vertices'}
        </button>
        <label>Weight bone<select aria-label="Weight bone" value={weightBoneId || slot.boneId}
          onChange={e => setWeightBoneId(e.target.value)}>
          {doc.bones.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select></label>
        {mesh.vertices.weighted ? <div className="weight-editor">
          <label>Vertex<select aria-label="Weight vertex" value={Math.min(weightVertex, mesh.vertices.influences.length - 1)}
            onChange={e => setWeightVertex(Number(e.target.value))}>
            {mesh.vertices.influences.map((_, i) => <option key={i} value={i}>{i + 1}</option>)}
          </select></label>
          {(() => {
            const index = Math.min(weightVertex, mesh.vertices.influences.length - 1);
            const influence = mesh.vertices.influences[index];
            if (!influence) return null;
            return <>
              {influence.boneIds.map((boneId, i) => <div className="influence-row" key={boneId}>
                <strong>{doc.bones.find(b => b.id === boneId)?.name ?? 'Missing bone'}</strong>
                {(['weight', 'x', 'y'] as const).map(field => {
                  const value = field === 'weight' ? influence.weights[i] : field === 'x' ? influence.xs[i] : influence.ys[i];
                  return <label key={field}>{field}<input aria-label={`${field} for ${doc.bones.find(b => b.id === boneId)?.name}`}
                    type="number" step="any" key={`${index}-${boneId}-${field}-${value}`} defaultValue={value}
                    onBlur={e => { if (e.target.value !== String(value)) onChangeInfluence(region.skinId, active!, index, boneId,
                      { [field]: Number(e.target.value) }); }}
                    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>;
                })}
                <button disabled={influence.boneIds.length === 1}
                  onClick={() => onRemoveInfluence(region.skinId, active!, index, boneId)}>Remove influence</button>
              </div>)}
              <button disabled={influence.boneIds.includes(weightBoneId || slot.boneId)}
                onClick={() => onAddInfluence(region.skinId, active!, index, weightBoneId || slot.boneId)}>Add influence</button>
            </>;
          })()}
        </div> : <>
          <button onClick={() => onBindMesh(region.skinId, active!, weightBoneId || slot.boneId)}>Bind mesh to bone</button>
          <p className="panel-help">Drag a vertex on the canvas to reshape this mesh.</p>
          {vertex && selectedMeshVertex !== null && <>
            <p>Vertex {selectedMeshVertex + 1}</p>
            {(['x', 'y'] as const).map((axis, i) => <label key={`${selectedMeshVertex}-${axis}`}>{axis}<input type="number" step="any"
              key={`${axis}-${vertex[i]}`} defaultValue={vertex[i]}
              onBlur={e => { if (e.target.value !== String(vertex[i])) onMoveMeshVertex(region.skinId, active!, selectedMeshVertex,
                i === 0 ? Number(e.target.value) : vertex[0], i === 1 ? Number(e.target.value) : vertex[1]); }}
              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>)}
            <div className="mesh-actions">
              <button disabled={!simpleMesh} onClick={() => onInsertMeshVertex(region.skinId, active!)}>Insert after vertex</button>
              <button disabled={!simpleMesh || mesh.hull <= 3} onClick={() => onDeleteMeshVertex(region.skinId, active!)}>Delete vertex</button>
            </div>
          </>}
        </>}
      </div>}
      {region?.attachment.type === 'preserved' && region.attachment.spineType === 'linkedmesh' &&
        <p className="panel-help">Linked mesh uses the geometry and weights of {String(region.attachment.raw.parent)}.</p>}
      <p className="panel-help">Select this slot, then use Add PNGs… to add another image.</p>
    </>}
  </div>;
}
