import { moveConstraint } from '../core/constraint-order';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { animationDuration, poseAt } from '../core/animation';
import { duplicateAnimation, removeAnimation, renameAnimation } from '../core/animation-management';
import { duplicateSkin, isDefaultSkin, removeSkin, renameSkin } from '../core/skin-management';
import { addSkinNamedAfter, applySkinFolder, imagesNoLongerDrawn, matchSkinFolder } from '../core/skin-folder';
import { composeSkinPreview, normalizeSkinPins, skinAttachmentSource } from '../core/skin-preview';
import { duplicateBoneSubtree, removeBoneSubtree } from '../core/hierarchy-management';
import { duplicateSlot, moveAttachmentToSlot, removeAttachment, removeSlot, renameAttachment, renameSlot, reparentSlot } from '../core/slot-management';
import { addBoneFromDrag, changeBone, reparentBone } from '../core/edit-bones';
import { keyBones, moveBoneTo } from '../core/key-bones';
import { rotateBoneFromDrag, rotateBonesFromDrag, type PivotMode } from '../core/rotate-bone';
import { scaleBoneFromDrag, type ScaleAxis } from '../core/scale-bone';
import { addImageSlot, addRegionToSlot, addSkin, changeRegion, changeSlotSetup, moveInOrder, moveSlotInSetupOrder, moveSlotToSetupIndex, overrideSkinRegion, rotateAttachmentSetup, scaleAttachmentSetup, translateAttachmentSetup } from '../core/edit-attachments';
import { addMeshVertex, addVertexInfluence, bindMeshToBone, changeVertexInfluence, convertRegionToMesh, deleteMeshVertex,
  insertMeshVertex, moveMeshVertex, removeVertexInfluence } from '../core/edit-mesh';
import { autoWeightMesh, paintMeshWeights, pruneMeshWeights, removeMeshBone, smoothMeshWeights, unbindMesh } from '../core/mesh-weights';
import type { MeshWeightActions } from './SlotPanel';
import { copyAttachmentToSkin } from '../core/skin-placeholders';
import { addIkConstraint, addIkConstraintAt, changeIkConstraint, removeIkConstraint, removeIkMixKey, setIkKey } from '../core/edit-ik';
import type { BonePick, BonePicker } from './BonePick';
import type { IkPoseValues } from '../core/ik';
import { removeDeformKey, setDeformKey, setUnweightedDeformVertexKey } from '../core/deform';
import { deformAttachment, deformTimelineMesh } from '../core/deform-attachment';
import { addPathInfluence, bindPathToBone, changePathInfluence, changePathTopology, movePathVertex, paintPathWeights, pathInfluences, removePathInfluence,
  addPathThroughBones, type PathPaintOptions } from '../core/edit-path';
import { addEvent, changeEvent, removeEvent, removeEventKey, setEventKey, type EventValues } from '../core/events';
import { addLinkedMesh } from '../core/linked-mesh';
import { addPolygonInfluence, addPolygonSlot, bindPolygonToBone, changePolygonInfluence, changePolygonTopology,
  editPolygon, movePolygonVertex, removePolygonInfluence } from '../core/polygon-attachment';
import { setWeightedDeformWorldVertexKey } from '../core/weighted-deform';
import { addTransformConstraint, changeTransformConstraint, removeTransformConstraint, removeTransformMixKey,
  setTransformMixKey, type TransformMix } from '../core/transform-constraint';
import { addPathConstraint, changePathConstraint, removePathConstraint, removePathConstraintKey,
  setPathConstraintKey, type PathKeyChannel, type PathPoseValues } from '../core/path-constraint';
import { addAnimation, moveBonePoseKey, moveDrawOrderKey, moveSlotAttachmentKey, moveSlotColorKey,
  removeBonePoseKey, removeDrawOrderKey, removeSlotAttachmentKey, removeSlotColorKey,
  setBoneKeyCurve, setBonePoseKey, setDrawOrderKey, setSlotAttachmentKey, setSlotColorKey,
  setSlotColorKeyCurve, type BoneChannel } from '../core/edit-animation';
import { graphDeformVertexCount, graphTracks, graphTracksForSelection, moveGraphKeys, setGraphTrackKeyCurve, setGraphTrackKeyValue, type GraphTrack } from '../core/graph-tracks';
import { copyGraphKeys, deleteGraphKeys, pasteGraphKeys, moveTimelineKeys, retimeTimelineKeys, sameTimelineKey, type GraphKeyClipboard, type GraphKeySelection, type GraphPasteMode, type TimelineRetime } from '../core/graph-clipboard';
import { dopesheetTracks } from '../core/dopesheet-tracks';
import type { RGBA } from '../core/color';
import type { Id } from '../core/ids';
import { createDoc, imageNameOf, type BlendMode, type Bone, type Curve, type RegionAttachment, type SkeletonDoc } from '../core/model';
import pkg from '../../package.json';
import {
  clearRecentProjects, createStarterDoc, loadRecentProjects, recordRecentProject, removeRecentProject,
  WelcomeScreen, type RecentProject, type StarterTemplate,
} from './WelcomeScreen';
import { inverseTransformPoint, keyableLocal, transformPoint, type LocalTransform } from '../core/pose';
import { createProject, saveProject } from '../io/project';
import { DEFAULT_EXPORT_SETTINGS, exportSkeleton } from '../io/export';
import type { RgbaImage } from '../io/image';
import { decodePng, encodePng } from '../io/png';
import { particleSprite, PARTICLE_SPRITES, spriteOfImage } from '../io/particle-sprites';
import { addParticleEmitter, changeParticleEmitter, copyParticleEmitters, defaultLoopFrames, dropParticlesWithoutAnimation, PARTICLE_PRESETS, particlePartIds,
  removeParticleEmitter, type ParticleImage } from '../core/particles';
import type { ParticlePatch } from './ParticlePanel';
import { basenamePath, dirnamePath, joinPath } from '../io/path';
import { rendererFs } from './bridge-fs';
import { droppedDocumentPath } from './drop';
import { Dopesheet } from './Dopesheet';
import { GraphPanel } from './GraphPanel';
import { IconButton } from './IconButton';
import { UiIcon } from './icons';
import { ErrorBoundary } from './ErrorBoundary';
import { isTextEntry, usesArrowKeys } from './input';
import { neighbourKeyTime } from './key-step';
import { loadDocument, loadImportedSpine, type LoadedDocument } from './load-document';
import { PlaybackBar } from './PlaybackBar';
import { initialPlayback, tick, type Playback } from './playback';
import { Sidebar } from './Sidebar';
import type { FrameStats, ImportedSpineSkeleton, MediaFormat, MediaJob } from '../shared/api';
import { SpineSkeletonPicker } from './SpineSkeletonPicker';
import { Viewport } from './Viewport';
import { exportAnimationFrames } from '../render/export-frames';
import { ExportDialog, type ExportFormat } from './ExportDialog';
import { MeshToolbar, type MeshMode, type MeshView } from './MeshToolbar';
import { HelpButton, HelpWindow } from './HelpWindow';
import { GhostingPanel } from './GhostingPanel';
import { MixPreview } from './MixPreview';
import { DEFAULT_GHOSTING, type GhostingSettings } from '../core/ghosting';
import { BLACK, removeSlotTwoColorKey, setSlotTwoColorKey, twoColorKeys } from '../core/two-color';
import { authorMeshVertex, connectMeshVertices, generateMeshVertices, replaceMeshHull, replaceMeshUvHull } from '../core/mesh-authoring';
import { DEFAULT_TRACE_OPTIONS, traceAlpha, type TraceOptions } from '../core/mesh-trace';

interface EditorSnapshot {
  doc: SkeletonDoc; images: Map<string, RgbaImage>; animationId: Id | null; skinId: Id | null; pinnedSkinIds: readonly Id[];
  timelineSelection: GraphKeySelection[]; timelineGraphContext: GraphKeySelection[];
}

export function App() {
  const [loaded, setLoaded] = useState<LoadedDocument | null>(null);
  const [gestureDoc, setGestureDoc] = useState<SkeletonDoc | null>(null);
  const [draftDoc, setDraftDoc] = useState<SkeletonDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<React.ReactNode>(null);
  const [exportWarnings, setExportWarnings] = useState<string[]>([]);
  const [opening, setOpening] = useState(false);
  const [recentProjects, setRecentProjects] = useState<RecentProject[]>(() => loadRecentProjects());
  const openingRef = useRef(false);
  const [skeletonChoice, setSkeletonChoice] = useState<{
    skeletons: ImportedSpineSkeleton[];
    resolve: (skeleton: ImportedSpineSkeleton | null) => void;
  } | null>(null);
  const [selectedSkinId, setSelectedSkinId] = useState<Id | null>(null);
  const [pinnedSkinIds, setPinnedSkinIds] = useState<Id[]>([]);
  const [animId, setAnimId] = useState<Id | null>(null);
  const [playback, setPlayback] = useState<Playback>(initialPlayback);
  const [showBones, setShowBones] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [showImages, setShowImages] = useState(true);
  const [showTree, setShowTree] = useState(true);
  const [showTransform, setShowTransform] = useState(true);
  const [showDopesheet, setShowDopesheet] = useState(true);
  const [showGraph, setShowGraph] = useState(true);
  const [bottomTab, setBottomTab] = useState<'dopesheet' | 'graph'>('dopesheet');
  const [timelineCollapsed, setTimelineCollapsed] = useState(false);
  const [dockHeight, setDockHeight] = useState(340);
  const dockResize = useRef<{ y: number; height: number } | null>(null);
  const [autoKey, setAutoKey] = useState(true);
  const [graphVertex, setGraphVertex] = useState(0);
  const [graphClipboard, setGraphClipboard] = useState<GraphKeyClipboard | null>(null);
  const [timelineSelection, setTimelineSelection] = useState<GraphKeySelection[]>([]);
  /** The animation and the time that Animate was left at, for the way back from Setup. */
  const lastAnimate = useRef<{ id: Id; time: number } | null>(null);
  const [timelineGraphContext, setTimelineGraphContext] = useState<GraphKeySelection[]>([]);
  const [graphPasteMode, setGraphPasteMode] = useState<GraphPasteMode>('merge');
  const [axes, setAxes] = useState<'local' | 'parent' | 'world'>('local');
  const [pivotMode, setPivotMode] = useState<PivotMode>('individual');
  const [frameExportOpen, setFrameExportOpen] = useState(false);
  const [mixPreviewOpen, setMixPreviewOpen] = useState(false);
  const mixPreviewTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [ghosting, setGhosting] = useState<GhostingSettings>(DEFAULT_GHOSTING);
  const [ghostingPanelOpen, setGhostingPanelOpen] = useState(false);
  const ghostingTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [frameFormat, setFrameFormat] = useState<ExportFormat>('png');
  const [exportAnimationId, setExportAnimationId] = useState('');
  const [exportSkinId, setExportSkinId] = useState('');
  const [exportFps, setExportFps] = useState(30);
  const [exportTransparent, setExportTransparent] = useState(true);
  const [exportBackground, setExportBackground] = useState('#000000');
  const [atlasSettings, setAtlasSettings] = useState({ ...DEFAULT_EXPORT_SETTINGS });
  const [frameExportBusy, setFrameExportBusy] = useState(false);
  const [frameExportProgress, setFrameExportProgress] = useState('');
  const [frameWidth, setFrameWidth] = useState(512);
  const [frameHeight, setFrameHeight] = useState(512);
  const [frameStart, setFrameStart] = useState(0);
  const [frameEnd, setFrameEnd] = useState(0);
  const [fitToken, setFitToken] = useState(0);
  const [selectedBoneId, setSelectedBoneId] = useState<Id | null>(null);
  const [selectedBoneIds, setSelectedBoneIds] = useState<Id[]>([]);
  // A bone being chosen by a click, for a constraint. The ref answers at once, before the next render.
  const [bonePick, setBonePickState] = useState<BonePick | null>(null);
  const bonePickRef = useRef<BonePick | null>(null);
  const setBonePick = (pick: BonePick | null) => { bonePickRef.current = pick; setBonePickState(pick); };
  const bonePicker: BonePicker = {
    activeKey: bonePick?.key ?? null,
    start: setBonePick,
    cancel: key => { if (key === undefined || bonePickRef.current?.key === key) setBonePick(null); },
  };
  const [selectedSlotId, setSelectedSlotId] = useState<Id | null>(null);
  // An attachment picked in the Tree to edit; it applies only while its slot stays selected.
  const [selectedAttachment, setSelectedAttachment] = useState<{ slotId: Id; key: string } | null>(null);
  const [meshEdit, setMeshEdit] = useState(false);
  const [meshMode, setMeshMode] = useState<MeshMode>('modify');
  const [meshView, setMeshView] = useState<MeshView>({triangles:true,dim:false,isolate:false});
  const [meshOutline, setMeshOutline] = useState<number[]>([]);
  const [meshTrace, setMeshTrace] = useState<TraceOptions | null>(null);
  const [pathPaint, setPathPaint] = useState<PathPaintOptions | null>(null);
  const [selectedMeshVertex, setSelectedMeshVertex] = useState<number | null>(null);
  const [selectedCurveKey, setSelectedCurveKey] = useState<{ boneId: Id; channel: BoneChannel; time: number } | null>(null);
  const [selectedColorCurveKey, setSelectedColorCurveKey] = useState<{ slotId: Id; time: number; kind?: 'color' | 'twoColor' } | null>(null);
  const [renameToken, setRenameToken] = useState(0);
  const [inspectorWidth, setInspectorWidth] = useState<number | null>(null);
  const [sceneWidth, setSceneWidth] = useState<number | null>(null);
  const [tool, setTool] = useState<'select' | 'create' | 'rotate' | 'scale' | 'scaleX' | 'scaleY' | 'shear'>('select');
  const [undo, setUndo] = useState<EditorSnapshot[]>([]);
  const [redo, setRedo] = useState<EditorSnapshot[]>([]);
  const [dirty, setDirty] = useState(false);
  const statsRef = useRef<FrameStats>({ frames: 0, avgMs: 0, maxMs: 0 });
  const revisionRef = useRef(0);
  const documentSessionRef = useRef(0);
  const savingRef = useRef(false);

  const doc = loaded?.doc ?? null;
  const skin = useMemo(() => doc?.skins.find(s => s.id === selectedSkinId) ?? doc?.skins[0] ?? null, [doc, selectedSkinId]);
  const pins = useMemo(() => doc ? normalizeSkinPins(doc, pinnedSkinIds) : [], [doc, pinnedSkinIds]);
  const previewSkin = useMemo(() => doc && skin ? composeSkinPreview(doc, skin, pins) : null, [doc, skin, pins]);
  const skinForDoc = (source: SkeletonDoc | null) => {
    if (!source || !skin) return null;
    if (source === doc) return previewSkin;
    return composeSkinPreview(source, source.skins.find(item => item.id === skin.id) ?? source.skins[0], pins);
  };
  const animation = useMemo(() => doc?.animations.find(a => a.id === animId) ?? null, [doc, animId]);
  const meshSlot = doc?.slots.find(s=>s.id===selectedSlotId);
  const meshKey = meshSlot?.attachmentName;
  const meshOwner = doc && previewSkin && meshSlot && meshKey ? skinAttachmentSource(doc, previewSkin, meshSlot.id, meshKey) : undefined;
  const meshSource = meshOwner?.id === skin?.id || meshOwner?.id === doc?.skins[0]?.id ? meshOwner : undefined;
  const meshTarget = meshSource?.entries.find(e=>e.slotId===selectedSlotId&&e.key===meshKey)?.attachment;
  useEffect(()=>{ setMeshMode('modify'); setMeshOutline([]); },[selectedSlotId,meshKey,meshEdit,animId]);
  useEffect(()=>{ setMeshTrace(null); },[doc,selectedSlotId,meshKey,meshEdit,animId,selectedSkinId]);
  const tracePreview = useMemo(() => {
    if (!meshTrace || !doc || !meshSource || !meshSlot || !meshKey || meshTarget?.type !== 'mesh') return null;
    try {
      const imageName = imageNameOf(meshKey, meshTarget), image = imageName ? loaded?.images.get(imageName) : undefined;
      if (!image) throw new Error('The image is missing. Relink it before tracing.');
      const result = traceAlpha(image, meshTrace);
      const previewDoc = replaceMeshUvHull(doc, meshSource.id, meshSlot.id, meshKey, result.uvs);
      return { doc: previewDoc, count: result.uvs.length / 2,
        note: result.enclosing ? 'Using one enclosing outline to keep all visible parts. Apply replaces the current mesh.' : undefined };
    } catch (error) { return { count: 0, error: error instanceof Error ? error.message : String(error) }; }
  }, [meshTrace,doc,meshSource,meshSlot,meshKey,meshTarget,loaded?.images]);
  const renderDoc = gestureDoc ?? draftDoc ?? doc;
  const renderSkin = useMemo(() => skinForDoc(renderDoc), [renderDoc, previewSkin]);
  const viewportSkin = useMemo(() => skinForDoc(tracePreview?.doc ?? renderDoc), [tracePreview, renderDoc, previewSkin]);
  const renderAnimation = renderDoc?.animations.find(a => a.id === animId) ?? animation;
  useEffect(() => { setDraftDoc(null); setGestureDoc(null); }, [animId, playback.time]);
  useEffect(() => { setGestureDoc(null); }, [doc, selectedBoneId]);
  useEffect(() => {
    if (!pathPaint || !doc || !skin || !selectedSlotId) return;
    const slot = doc.slots.find(item => item.id === selectedSlotId);
    const entry = slot?.attachmentName ? skin.entries.find(item => item.slotId === slot.id && item.key === slot.attachmentName)
      ?? doc.skins[0]?.entries.find(item => item.slotId === slot.id && item.key === slot.attachmentName) : undefined;
    const weightedMesh = entry?.attachment.type === 'mesh' && entry.attachment.vertices.weighted;
    if (!doc.bones.some(bone => bone.id === pathPaint.boneId) || !pathInfluences(doc, entry?.attachment) && !weightedMesh) setPathPaint(null);
  }, [doc, skin, selectedSlotId, pathPaint]);
  const boneNameById = useMemo(() => new Map(doc?.bones.map(b => [b.id, b.name]) ?? []), [doc]);
  const selectingChips = useMemo(() => {
    if (!selectedBoneIds.length) return <em>No bones selected</em>;
    const MAX_CHIPS = 24;
    if (selectedBoneIds.length <= MAX_CHIPS) {
      return selectedBoneIds.map(id => <span className="selection-chip" key={id}>{boneNameById.get(id) ?? id}</span>);
    }
    const visible = selectedBoneIds.slice(0, 12);
    return <>
      {visible.map(id => <span className="selection-chip" key={id}>{boneNameById.get(id) ?? id}</span>)}
      <span className="selection-chip selection-chip-summary" title={`${selectedBoneIds.length} bones selected`}>
        +{selectedBoneIds.length - visible.length} more ({selectedBoneIds.length} bones)
      </span>
    </>;
  }, [selectedBoneIds, boneNameById]);
  const pose = useMemo(() => {
    if (!renderDoc || !renderAnimation) return null;
    try { return poseAt(renderDoc, renderAnimation, playback.time, renderSkin); } catch { return null; }
  }, [renderDoc, renderAnimation, playback.time, renderSkin]);
  const animatedLocal = doc && selectedBoneId && pose ? keyableLocal(pose, doc.bones.findIndex(b => b.id === selectedBoneId)) ?? null : null;
  const activeAttachmentKey = doc && selectedSlotId && animation && pose
    ? pose.slots[doc.slots.findIndex(s => s.id === selectedSlotId)]?.attachmentKey ?? null : null;
  const selectedOwner = doc && previewSkin && selectedSlotId && activeAttachmentKey
    ? skinAttachmentSource(doc, previewSkin, selectedSlotId, activeAttachmentKey) : undefined;
  const graphSkin = selectedOwner && (selectedOwner.id === skin?.id || selectedOwner.id === doc?.skins[0]?.id) ? previewSkin : null;
  const graphVisible = !timelineCollapsed && showGraph && (bottomTab === 'graph' || !showDopesheet);
  const graphAttachmentKey = selectedSlotId ? activeAttachmentKey : null;
  const allGraphTracks = useMemo(() => {
    if (!doc || !animation || !graphVisible) return [];
    const boneIds = [...new Set([...selectedBoneIds, ...timelineGraphContext.flatMap(key => key.target.kind === 'bone' ? [key.target.boneId] : [])])];
    const tracks = graphTracksForSelection(doc, animation, boneIds, selectedSlotId, graphSkin, graphAttachmentKey, graphVertex);
    for (const key of timelineGraphContext) {
      if (key.target.kind === 'slot' || key.target.kind === 'twoColor' || key.target.kind === 'deform') {
        const target = key.target, sourceSkin = target.kind === 'deform' ? doc.skins.find(s => s.name === target.skinName) ?? skin : null;
        tracks.push(...graphTracks(doc, animation, null, target.slotId, sourceSkin, target.kind === 'deform' ? target.attachment : null, graphVertex));
      }
    }
    return [...new Map(tracks.map(track => [track.id, track])).values()];
  }, [doc, animation, graphVisible, skin, graphSkin, selectedBoneIds, selectedSlotId, graphAttachmentKey, graphVertex, timelineGraphContext]);
  useEffect(() => {
    const keys = doc && animation ? dopesheetTracks(doc, animation).flatMap(track => track.keys.map(key => ({ target: track.target, time: key.time }))) : [];
    setTimelineSelection(current => { const next = current.filter(key => keys.some(item => sameTimelineKey(item, key))); return next.length === current.length ? current : next; });
  }, [doc, animation]);
  const activeSlotColor = doc && selectedSlotId
    ? (pose?.slots[doc.slots.findIndex(s => s.id === selectedSlotId)]?.color
      ?? doc.slots.find(s => s.id === selectedSlotId)?.color ?? null) : null;
  const activeSlotDarkColor = doc && selectedSlotId
    ? (pose?.slots[doc.slots.findIndex(s => s.id === selectedSlotId)]?.darkColor
      ?? doc.slots.find(s => s.id === selectedSlotId)?.darkColor ?? null) : null;
  const currentDrawOrder = doc ? (pose?.drawOrder.map(index => doc.slots[index]?.id).filter((id): id is Id => !!id)
    ?? doc.slots.map(slot => slot.id)) : [];
  // A broken animation reports its error when drawn (Viewport); here it just has no length.
  const duration = useMemo(() => {
    try { return animation ? animationDuration(animation) : 0; } catch { return 0; }
  }, [animation]);
  const [openCount, setOpenCount] = useState(0);

  const open = useCallback(async (path: string) => {
    if (openingRef.current) return;
    if (dirty && !window.confirm('Discard unsaved Bonework changes?')) return;
    openingRef.current = true; setOpening(true);
    const revision = revisionRef.current;
    try {
      let next: LoadedDocument;
      if (/\.spine$/i.test(path)) {
        const exported = await window.bonework.importSpineProject(path);
        if (!exported) return;
        if (!exported.skeletons.length) throw new Error('No exported skeletons were found in this project.');
        const selected = exported.skeletons.length === 1 ? exported.skeletons[0]
          : await new Promise<ImportedSpineSkeleton | null>(resolve => setSkeletonChoice({ skeletons: exported.skeletons, resolve }));
        if (!selected) return;
        next = await loadImportedSpine(rendererFs(), path, selected);
        if (exported.nativeRevision) next.native = { skeletonName: selected.name, revision: exported.nativeRevision };
      } else next = await loadDocument(rendererFs(), path);
      if (revision !== revisionRef.current) throw new Error('The current document changed while opening. Please open the file again.');
      documentSessionRef.current++; revisionRef.current++;
      setLoaded(next);
      setAtlasSettings({ ...DEFAULT_EXPORT_SETTINGS, ...next.project?.exportSettings });
      setExportWarnings([]);
      setGraphClipboard(null);
      setTimelineSelection([]); setTimelineGraphContext([]);
      setDraftDoc(null);
      setError(null);
      const missing = next.warnings.filter(message => message.startsWith('Missing image '));
      setNotice(missing.length > 1 ? <details className="export-warnings">
        <summary>{missing.length} missing images</summary>
        <ul>{missing.map((message, i) => <li key={i}>{message}</li>)}</ul>
      </details> : missing[0] ?? null);
      const savedPreview = next.project?.editor.skinPreview;
      const saved = savedPreview && typeof savedPreview === 'object' ? savedPreview as Record<string, unknown> : {};
      setSelectedSkinId(next.doc.skins.find(item => item.id === saved.activeSkinId)?.id ?? next.doc.skins[0]?.id ?? null);
      setPinnedSkinIds(normalizeSkinPins(next.doc, saved.pinnedSkinIds));
      setAnimId(null);
      setPlayback(initialPlayback());
      setSelectedBoneId(next.doc.bones[0]?.id ?? null);
      setSelectedBoneIds(next.doc.bones[0] ? [next.doc.bones[0].id] : []);
      setSelectedSlotId(null);
      setMeshEdit(false); setPathPaint(null); setSelectedMeshVertex(null);
      setSelectedCurveKey(null);
      setSelectedColorCurveKey(null);
      setTool('select');
      setUndo([]);
      setRedo([]);
      setDirty(false);
      setFitToken(t => t + 1);
      setOpenCount(n => n + 1);
      setRecentProjects(curr => recordRecentProject(curr, {
        path, name: next.name, boneCount: next.doc.bones.length, animationCount: next.doc.animations.length,
      }));
      document.title = `${next.name} — Bonework`;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      openingRef.current = false; setOpening(false);
    }
  }, [dirty]);

  const newProject = (template: StarterTemplate = 'blank') => {
    if (dirty && !window.confirm('Discard unsaved Bonework changes?')) return;
    const { doc: fresh, name } = template === 'blank' ? { doc: createDoc(), name: 'Untitled' } : createStarterDoc(template);
    documentSessionRef.current++; revisionRef.current++;
    setLoaded({ path: '', name, doc: fresh, images: new Map(), warnings: [] });
    setAtlasSettings({ ...DEFAULT_EXPORT_SETTINGS });
    setExportWarnings([]);
    setGraphClipboard(null);
    setTimelineSelection([]); setTimelineGraphContext([]);
    setDraftDoc(null);
    setPinnedSkinIds([]); setSelectedSkinId(fresh.skins[0]?.id ?? null); setAnimId(null); setPlayback(initialPlayback());
    setSelectedBoneId(fresh.bones[0].id); setSelectedBoneIds([fresh.bones[0].id]); setTool('select');
    setSelectedSlotId(null);
    setMeshEdit(false); setPathPaint(null); setSelectedMeshVertex(null);
    setSelectedCurveKey(null);
    setSelectedColorCurveKey(null);
    setUndo([]); setRedo([]); setDirty(false); setError(null);
    setNotice(null);
    setFitToken(t => t + 1); document.title = `${name} — Bonework`;
    setOpenCount(count => count + 1);
  };

  const snapshot = (current: LoadedDocument): EditorSnapshot => ({
    doc: current.doc, images: current.images, animationId: animId, skinId: skin?.id ?? null, pinnedSkinIds: pins,
    timelineSelection, timelineGraphContext,
  });
  const restoreSkinPreview = (next: EditorSnapshot) => {
    const nextPins = normalizeSkinPins(next.doc, next.pinnedSkinIds);
    if (next.skinId !== skin?.id || pins.length !== nextPins.length || nextPins.some((id, i) => id !== pins[i])) {
      setMeshEdit(false); setPathPaint(null); setSelectedMeshVertex(null);
    }
    setSelectedSkinId(next.skinId);
    setPinnedSkinIds(nextPins);
  };
  const commitDoc = (next: SkeletonDoc, images = loaded?.images) => {
    if (!doc || !loaded || next === doc) return;
    revisionRef.current++;
    setUndo(h => [...h, snapshot(loaded)].slice(-100));
    setRedo([]);
    setLoaded({ ...loaded, doc: next, images: images! });
    setDraftDoc(null);
    setDirty(true);
    setError(null);
    setNotice(null);
  };

  const undoEdit = () => {
    if (!loaded || !undo.length) return;
    revisionRef.current++;
    const next = undo[undo.length - 1];
    setRedo(h => [...h, snapshot(loaded)]);
    setLoaded({ ...loaded, doc: next.doc, images: next.images });
    restoreSkinPreview(next);
    if (next.doc.skins !== loaded.doc.skins) setGraphClipboard(null);
    setDraftDoc(null);
    if (next.animationId !== animId) selectAnimation(next.animationId);
    else setPlayback(p => ({ ...p, playing: false }));
    setTimelineSelection(next.timelineSelection); setTimelineGraphContext(next.timelineGraphContext);
    setSelectedBoneId(id => id && next.doc.bones.some(b => b.id === id) ? id : next.doc.bones[0]?.id ?? null);
    setSelectedBoneIds(ids => ids.filter(id => next.doc.bones.some(b => b.id === id)));
    setSelectedSlotId(id => id && next.doc.slots.some(s => s.id === id) ? id : null);
    setUndo(undo.slice(0, -1)); setDirty(true);
  };
  const redoEdit = () => {
    if (!loaded || !redo.length) return;
    revisionRef.current++;
    const next = redo[redo.length - 1];
    setUndo(h => [...h, snapshot(loaded)]);
    setLoaded({ ...loaded, doc: next.doc, images: next.images });
    restoreSkinPreview(next);
    if (next.doc.skins !== loaded.doc.skins) setGraphClipboard(null);
    setDraftDoc(null);
    if (next.animationId !== animId) selectAnimation(next.animationId);
    else setPlayback(p => ({ ...p, playing: false }));
    setTimelineSelection(next.timelineSelection); setTimelineGraphContext(next.timelineGraphContext);
    setSelectedBoneId(id => id && next.doc.bones.some(b => b.id === id) ? id : next.doc.bones[0]?.id ?? null);
    setSelectedBoneIds(ids => ids.filter(id => next.doc.bones.some(b => b.id === id)));
    setSelectedSlotId(id => id && next.doc.slots.some(s => s.id === id) ? id : null);
    setRedo(redo.slice(0, -1)); setDirty(true);
  };

  const save = async (saveAs = false) => {
    if (!loaded || savingRef.current) return;
    savingRef.current = true;
    const session = documentSessionRef.current, revision = revisionRef.current;
    try {
      const canSaveHere = loaded.native || /\.bonework$/i.test(loaded.path);
      const suggested = loaded.native ? basenamePath(loaded.path) : loaded.name + '.bonework';
      const path = !saveAs && canSaveHere ? loaded.path : await window.bonework.saveDialog(suggested);
      if (!path || session !== documentSessionRef.current) return;
      if (!/\.(spine|bonework)$/i.test(path)) throw new Error('Choose a .spine or .bonework extension.');
      const pngs = new Map([...loaded.images].map(([name, image]) => [name, encodePng(image)]));
      const name = basenamePath(path).replace(/\.(bonework|spine)$/i, '');
      let native: LoadedDocument['native'], project: LoadedDocument['project'];
      if (/\.spine$/i.test(path)) {
        const skeletonName = loaded.native?.skeletonName ?? loaded.name;
        const saved = await window.bonework.saveSpineProject({
          projectPath: path, skeletonName, doc: loaded.doc, images: [...pngs],
          source: loaded.native ? { path: loaded.path, revision: loaded.native.revision } : undefined,
        });
        native = { skeletonName, revision: saved };
      } else {
        project = { ...(loaded.project ?? createProject(loaded.doc)), doc: loaded.doc, exportSettings: { ...atlasSettings },
          editor: { ...loaded.project?.editor, skinPreview: { activeSkinId: skin?.id ?? null, pinnedSkinIds: pins } } };
        await saveProject(rendererFs(), path, project, pngs);
      }
      if (documentSessionRef.current !== session) return;
      setLoaded(current => current ? { ...current, path, name, project, native } : current);
      setRecentProjects(curr => recordRecentProject(curr, {
        path, name, boneCount: loaded.doc.bones.length, animationCount: loaded.doc.animations.length,
      }));
      if (revisionRef.current === revision) setDirty(false);
      setError(null); document.title = `${name} — Bonework`;
    } catch (e) { if (documentSessionRef.current === session) setError(e instanceof Error ? e.message : String(e)); }
    finally { savingRef.current = false; }
  };

  const exportSpine = async () => {
    if (!loaded || frameExportBusy) return;
    setFrameExportBusy(true); setError(null); setNotice(null); setExportWarnings([]);
    try {
      const chosen = await window.bonework.exportDialog(`${loaded.name}.json`);
      if (!chosen) return;
      const path = chosen.toLowerCase().endsWith('.json') ? chosen : `${chosen}.json`;
      const name = basenamePath(path).replace(/\.json$/i, '');
      const settings = { ...atlasSettings, name };
      const result = await exportSkeleton(loaded.doc, async imageName => {
        const image = loaded.images.get(imageName);
        return image ? encodePng(image) : null;
      }, settings);
      const fs = rendererFs();
      const folder = dirnamePath(path);
      await fs.mkdirp(folder);
      for (const file of result.files) {
        const output = joinPath(folder, file.path);
        if (typeof file.data === 'string') await fs.writeText(output, file.data);
        else await fs.writeBytes(output, file.data);
      }
      setNotice(`Exported ${result.files.length} Spine files to ${folder}${result.warnings.length ? ` (${result.warnings.length} warnings)` : ''}.`);
      setExportWarnings(result.warnings);
      setError(null);
      setFrameExportOpen(false);
      setMixPreviewOpen(false);
      setGhostingPanelOpen(false);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setNotice(null); }
    finally { setFrameExportBusy(false); }
  };

  const exportFrames = async () => {
    const animation = loaded?.doc.animations.find(a => a.id === exportAnimationId);
    const skin = exportSkinId === '' && pins.length ? previewSkin : loaded?.doc.skins.find(s => s.id === exportSkinId);
    if (!loaded || !skin || !animation || frameExportBusy || frameFormat === 'json') return;
    setFrameExportBusy(true); setFrameExportProgress('Choosing location…'); setNotice(null); setError(null); setExportWarnings([]);
    let mediaJob: MediaJob | null = null;
    try {
      const base = `${loaded.name}-${animation.name}`.replace(/[\\/:*?"<>|]/g, '_');
      if (frameFormat !== 'png') mediaJob = await window.bonework.mediaDialog(frameFormat, `${base}.${frameFormat}`);
      const path = frameFormat === 'png' ? await window.bonework.framesDialog(`${base}.png`) : mediaJob?.framePrefix;
      if (!path) return;
      setFrameExportProgress('Preparing frames…');
      const count = await exportAnimationFrames(rendererFs(), path, loaded.doc, animation, skin, loaded.images,
        { width: frameWidth, height: frameHeight, startFrame: frameStart, endFrame: frameEnd, fps: exportFps,
          background: frameFormat !== 'mp4' && exportTransparent ? undefined
            : [1, 3, 5].map(i => parseInt(exportBackground.slice(i, i + 2), 16) / 255) as [number, number, number] },
        (done, total) => setFrameExportProgress(`Exporting ${done} / ${total}…`));
      if (mediaJob) {
        setFrameExportProgress(`Encoding ${frameFormat.toUpperCase()}…`);
        const output = await window.bonework.encodeMedia(mediaJob.id, frameStart, exportFps);
        setNotice(`Exported ${count} frames as ${frameFormat.toUpperCase()} to ${output}.`);
      } else setNotice(`Exported ${count} PNG frames to ${dirnamePath(path)}.`);
      setError(null); setFrameExportOpen(false); setMixPreviewOpen(false); setGhostingPanelOpen(false);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setNotice(null); }
    finally { if (mediaJob) await window.bonework.cancelMedia(mediaJob.id); setFrameExportBusy(false); setFrameExportProgress(''); }
  };

  const openExport = (format: ExportFormat) => {
    if (!loaded) return;
    const chosen = animation ?? loaded.doc.animations[0];
    setExportAnimationId(chosen?.id ?? ''); setExportSkinId(pins.length ? '' : skin?.id ?? loaded.doc.skins[0]?.id ?? '');
    setExportFps(loaded.doc.fps); setFrameFormat(format); setFrameStart(0);
    setFrameEnd(chosen ? Math.ceil(animationDuration(chosen) * loaded.doc.fps) : 0);
    setPlayback(p => ({ ...p, playing: false })); setError(null); setMixPreviewOpen(false); setGhostingPanelOpen(false); setFrameExportOpen(true);
  };

  const createBone = (start: readonly [number, number], end: readonly [number, number]) => {
    if (!doc || animation) return;
    try {
      const parentId = selectedBoneId ?? doc.bones[0].id;
      const result = addBoneFromDrag(doc, parentId, start, end);
      commitDoc(result.doc);
      setSelectedBoneId(result.bone.id);
      setSelectedBoneIds([result.bone.id]);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const dragBone = (boneId: Id, wx: number, wy: number, preview = false) => {
    if (!doc) return;
    try {
      const source = draftDoc ?? doc;
      const sourceAnimation = draftDoc?.animations.find(a => a.id === animId) ?? animation;
      const next = moveBoneTo(source, skinForDoc(source), boneId, sourceAnimation, playback.time, wx, wy);
      if (animation) {
        const time = Math.round(playback.time * doc.fps) / doc.fps;
        if (preview) { setGestureDoc(next); setPlayback(p => ({ ...p, playing: false })); }
        else if (autoKey) { setGestureDoc(null); commitDoc(next); setPlayback(p => ({ ...p, time, playing: false })); }
        else { setGestureDoc(null); setDraftDoc(next); setPlayback(p => ({ ...p, playing: false })); }
      } else if (preview) setGestureDoc(next); else { setGestureDoc(null); commitDoc(next); }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const rotateBone = (boneId: Id, start: readonly [number, number], end: readonly [number, number], preview = false) => {
    if (!doc || !skin) return;
    try {
      const source = draftDoc ?? doc, sourceAnimation = draftDoc?.animations.find(a => a.id === animId) ?? animation;
      const useMulti = selectedBoneIds.length > 1 && selectedBoneIds.includes(boneId);
      const next = useMulti
        ? rotateBonesFromDrag(source, skinForDoc(source)!, selectedBoneIds, boneId, sourceAnimation, playback.time, start, end, pivotMode)
        : rotateBoneFromDrag(source, skinForDoc(source)!, boneId, sourceAnimation, playback.time, start, end);
      if(preview){setGestureDoc(next);return;} setGestureDoc(null);
      if (animation && !autoKey) { setDraftDoc(next); setPlayback(p => ({ ...p, playing: false })); }
      else { commitDoc(next); if (animation) setPlayback(p => ({ ...p, time: Math.round(p.time * doc.fps) / doc.fps, playing: false })); }
    }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const scaleBone = (boneId: Id, start: readonly [number, number], end: readonly [number, number], axis: ScaleAxis, preview = false) => {
    if (!doc || !skin) return;
    try {
      const source = draftDoc ?? doc, sourceAnimation = draftDoc?.animations.find(a => a.id === animId) ?? animation;
      const next = scaleBoneFromDrag(source, skinForDoc(source)!, boneId, sourceAnimation, playback.time, start, end, axis);
      if(preview){setGestureDoc(next);return;} setGestureDoc(null);
      if (animation && !autoKey) { setDraftDoc(next); setPlayback(p => ({ ...p, playing: false })); }
      else { commitDoc(next); if (animation) setPlayback(p => ({ ...p, time: Math.round(p.time * doc.fps) / doc.fps, playing: false })); }
    }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const shearBone = (boneId: Id, start: readonly [number, number], end: readonly [number, number], origin: readonly [number, number]) => {
    if (!doc || !skin) return;
    try {
      const source = draftDoc ?? doc, sourceAnimation = draftDoc?.animations.find(a => a.id === animId) ?? animation;
      const index = doc.bones.findIndex(b => b.id === boneId);
      if (index < 0) return;
      const local = keyableLocal(poseAt(source, sourceAnimation, playback.time, skinForDoc(source)), index);
      const delta = (Math.atan2(end[1] - origin[1], end[0] - origin[0])
        - Math.atan2(start[1] - origin[1], start[0] - origin[0])) * 180 / Math.PI;
      if (animation) {
        const time = Math.round(playback.time * doc.fps) / doc.fps;
        const next = setBonePoseKey(source, animation.id, boneId, 'shear', time, { ...local, shearX: local.shearX + delta });
        if (autoKey) { commitDoc(next); setPlayback(p => ({ ...p, time, playing: false })); }
        else { setDraftDoc(next); setPlayback(p => ({ ...p, playing: false })); }
      } else commitDoc(changeBone(doc, boneId, { shearX: doc.bones[index].shearX + delta }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const editBone = (patch: Partial<Pick<Bone, 'name' | 'x' | 'y' | 'length' | 'rotation' | 'scaleX' | 'scaleY' | 'shearX' | 'shearY' | 'transformMode'>>) => {
    const renameOnly = Object.keys(patch).length === 1 && patch.name !== undefined;
    if (!doc || !selectedBoneId || (animation && !renameOnly)) return;
    try { commitDoc(changeBone(doc, selectedBoneId, patch)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const renameBoneById = (id: Id, name: string) => {
    if (!doc) return;
    const next = changeBone(doc, id, { name });
    if (next !== doc) commitDoc(next);
  };

  const changeBoneParent = (id: Id, parentId: Id) => {
    if (!doc || animation) return;
    try { const next = reparentBone(doc, id, parentId); if (next !== doc) commitDoc(next); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const changeSlotBone = (slotId: Id, boneId: Id) => {
    if (!doc || animation) return;
    try {
      const next = reparentSlot(doc, slotId, boneId, true);
      if (next !== doc) {
        commitDoc(next);
        if (selectedSlotId === slotId) { setSelectedBoneId(boneId); setSelectedBoneIds([boneId]); }
      }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const moveAttachment = (fromSlotId: Id, key: string, toSlotId: Id) => {
    if (!doc || animation) return;
    try {
      const next = moveAttachmentToSlot(doc, fromSlotId, key, toSlotId, true);
      if (next !== doc) {
        commitDoc(next);
        selectSlot(toSlotId, next);
        setSelectedAttachment({ slotId: toSlotId, key });
      }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const dragAttachment = (skinId: Id, slotId: Id, key: string, wx: number, wy: number, fromWorld?: readonly [number, number], preview = false) => {
    if (!doc || animation) return;
    try {
      const next = translateAttachmentSetup(doc, skinId, slotId, key, wx, wy, fromWorld);
      if (preview) setGestureDoc(next);
      else { setGestureDoc(null); if (next !== doc) commitDoc(next); }
    } catch (e) { setGestureDoc(null); setError(e instanceof Error ? e.message : String(e)); }
  };

  const rotateAttachment = (skinId: Id, slotId: Id, key: string, start: readonly [number, number], end: readonly [number, number], preview = false) => {
    if (!doc || animation) return;
    try {
      const next = rotateAttachmentSetup(doc, skinId, slotId, key, start, end);
      if (preview) setGestureDoc(next);
      else { setGestureDoc(null); if (next !== doc) commitDoc(next); }
    } catch (e) { setGestureDoc(null); setError(e instanceof Error ? e.message : String(e)); }
  };

  const scaleAttachment = (skinId: Id, slotId: Id, key: string, start: readonly [number, number], end: readonly [number, number], axis: ScaleAxis, preview = false) => {
    if (!doc || animation) return;
    try {
      const next = scaleAttachmentSetup(doc, skinId, slotId, key, start, end, axis);
      if (preview) setGestureDoc(next);
      else { setGestureDoc(null); if (next !== doc) commitDoc(next); }
    } catch (e) { setGestureDoc(null); setError(e instanceof Error ? e.message : String(e)); }
  };

  const createAnimation = () => {
    if (!doc) return;
    const result = addAnimation(doc);
    commitDoc(result.doc);
    selectAnimation(result.animation.id);
  };
  const renameAnimationById = (id: Id, name: string) => {
    if (doc) commitDoc(renameAnimation(doc, id, name));
  };
  const duplicateAnimationById = (id: Id, name: string) => {
    if (!doc) return;
    const next = copyParticleEmitters(duplicateAnimation(doc, id, name), id, skin);
    commitDoc(next);
    selectAnimation(next.animations.at(-1)!.id);
  };
  const deleteAnimationById = (id: Id) => {
    if (!doc) return;
    commitDoc(dropParticlesWithoutAnimation(removeAnimation(doc, id)));
    if (animId === id) selectAnimation(null);
  };
  const createSkinVariant = () => {
    if (!doc) return;
    const result = addSkin(doc);
    commitDoc(result.doc);
    selectSkin(result.doc.skins.at(-1)!.id);
  };

  const selectSkin = (id: Id) => {
    if (id !== selectedSkinId) {
      revisionRef.current++;
      if (pins.length || savingRef.current || loaded?.project) setDirty(true);
    }
    setSelectedSkinId(id); setError(null); setDraftDoc(null); setGestureDoc(null);
    setPathPaint(null); setMeshEdit(false); setSelectedMeshVertex(null);
    setPlayback(p => ({ ...p, playing: false }));
  };
  const changeSkinPins = (ids: Id[]) => {
    if (!doc || !loaded || !skin) return;
    const next = normalizeSkinPins(doc, ids);
    if (next.length === pins.length && next.every((id, index) => id === pins[index])) return;
    revisionRef.current++;
    setUndo(history => [...history, snapshot(loaded)].slice(-100));
    setRedo([]); setPinnedSkinIds(next); setDirty(true);
    selectSkin(skin.id);
  };
  const renameSelectedSkin = (name: string) => {
    if (!doc || !skin) return;
    const next = renameSkin(doc, skin.id, name);
    if (next === doc) return;
    commitDoc(next); setGraphClipboard(null); selectSkin(skin.id);
  };
  const duplicateSelectedSkin = (name: string, copyKeys: boolean) => {
    if (!doc || !skin) return;
    const result = duplicateSkin(doc, skin.id, name, copyKeys);
    commitDoc(result.doc); selectSkin(result.skin.id);
  };
  const deleteSelectedSkin = (id = skin?.id) => {
    if (!doc || !id) return;
    const next = removeSkin(doc, id);
    commitDoc(next); setGraphClipboard(null);
    setPinnedSkinIds(normalizeSkinPins(next, pins));
    if (skin?.id === id) selectSkin(next.skins[0].id);
  };

  // Structure edits throw on dependency conflicts; the action panels show the message in place.
  const duplicateBranch = (id: Id) => {
    if (!doc) return;
    const result = duplicateBoneSubtree(doc, id);
    commitDoc(result.doc); setGraphClipboard(null); selectBone(result.bone.id);
  };
  const deleteBranch = (id: Id) => {
    if (!doc) return;
    const parentId = doc.bones.find(b => b.id === id)?.parentId ?? null;
    commitDoc(removeBoneSubtree(doc, id)); setGraphClipboard(null); selectBone(parentId);
  };
  const renameSlotById = (slotId: Id, name: string) => {
    if (!doc) return;
    const next = renameSlot(doc, slotId, name);
    if (next !== doc) { commitDoc(next); setGraphClipboard(null); }
  };
  const duplicateSelectedSlot = () => {
    if (!doc || !selectedSlotId) return;
    const result = duplicateSlot(doc, selectedSlotId);
    commitDoc(result.doc); setGraphClipboard(null); selectSlot(result.slot.id, result.doc);
  };
  const deleteSelectedSlot = (id = selectedSlotId) => {
    if (!doc || !id) return;
    const boneId = doc.slots.find(s => s.id === id)?.boneId ?? null;
    commitDoc(removeSlot(doc, id)); setGraphClipboard(null);
    if (selectedSlotId === id) selectBone(boneId);
  };
  const renameAttachmentById = (slotId: Id, key: string, name: string) => {
    if (!doc) return;
    const next = renameAttachment(doc, slotId, key, name);
    if (next !== doc) {
      commitDoc(next); setGraphClipboard(null);
      setSelectedAttachment(pick => pick && pick.slotId === slotId && pick.key === key ? { slotId: pick.slotId, key: name.trim() } : pick);
    }
  };
  const deleteSlotAttachment = (skinId: Id, key: string) => {
    if (!doc || !selectedSlotId) return;
    commitDoc(removeAttachment(doc, skinId, selectedSlotId, key)); setGraphClipboard(null);
    setMeshEdit(false); setPathPaint(null); setSelectedMeshVertex(null);
  };

  const keyBone = (channel: BoneChannel, patch: Partial<LocalTransform> = {}) => {
    if (!doc || !animation || !selectedBoneId || !animatedLocal) return;
    try {
      const source = draftDoc ?? doc, sourceAnimation = source.animations.find(a => a.id === animation.id) ?? animation;
      const boneIds = Object.keys(patch).length === 0 && selectedBoneIds.length > 1 ? selectedBoneIds : [selectedBoneId];
      commitDoc(keyBones(source, skinForDoc(source), sourceAnimation, boneIds, channel, playback.time, patch));
      setPlayback(p => ({ ...p, time: Math.round(playback.time * doc.fps) / doc.fps, playing: false }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const previewBone = (channel: BoneChannel, patch: Partial<LocalTransform>) => {
    if (!doc || !animation || !selectedBoneId || !animatedLocal) return;
    try {
      const source = draftDoc ?? doc, sourceAnimation = source.animations.find(a => a.id === animation.id) ?? animation;
      setDraftDoc(keyBones(source, skinForDoc(source), sourceAnimation, [selectedBoneId], channel, playback.time, patch));
      setPlayback(p => ({ ...p, playing: false }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  // Key deletion from the Dopesheet: the key is addressed by its own bone/slot, not by the current selection.
  const deleteBoneKeyAt = (boneId: Id, channel: BoneChannel, time: number) => {
    if (!doc || !animation) return;
    try {
      commitDoc(removeBonePoseKey(doc, animation.id, boneId, channel, time));
      setSelectedCurveKey(key => key && key.boneId === boneId && key.channel === channel && key.time === time ? null : key);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const deleteSlotAttachmentKeyAt = (slotId: Id, time: number) => {
    if (!doc || !animation) return;
    try { commitDoc(removeSlotAttachmentKey(doc, animation.id, slotId, time)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const deleteSlotColorKeyAt = (slotId: Id, time: number) => {
    if (!doc || !animation) return;
    try {
      commitDoc(removeSlotColorKey(doc, animation.id, slotId, time));
      setSelectedColorCurveKey(key => key && key.slotId === slotId && key.time === time ? null : key);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const moveBoneKey = (boneId: Id, channel: BoneChannel, fromTime: number, toTime: number) => {
    if (!doc || !animation) return;
    try {
      commitDoc(moveBonePoseKey(doc, animation.id, boneId, channel, fromTime, toTime));
      setPlayback(p => ({ ...p, time: toTime, playing: false }));
      setSelectedCurveKey({ boneId, channel, time: toTime });
      setSelectedColorCurveKey(null);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const changeCurve = (curve: Curve) => {
    if (!doc || !animation || !selectedCurveKey) return;
    try { commitDoc(setBoneKeyCurve(doc, animation.id, selectedCurveKey.boneId, selectedCurveKey.channel, selectedCurveKey.time, curve)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const changeColorCurve = (curve: Curve) => {
    if (!doc || !animation || !selectedColorCurveKey) return;
    try {
      commitDoc(selectedColorCurveKey.kind === 'twoColor'
        ? setGraphTrackKeyCurve(doc, animation.id, { kind: 'twoColor', slotId: selectedColorCurveKey.slotId, field: 'r' }, selectedColorCurveKey.time, curve)
        : setSlotColorKeyCurve(doc, animation.id, selectedColorCurveKey.slotId, selectedColorCurveKey.time, curve));
    }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const changeGraphKey = (track: GraphTrack, keyTime: number, value: number) => {
    if (!doc || !animation) return;
    try { commitDoc(setGraphTrackKeyValue(doc, animation.id, track.target, keyTime, value)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const editGraphKeys = (changes: { track: GraphTrack; fromTime: number; toTime: number; value: number }[], preview = false) => {
    if (!doc || !animation) return false;
    try {
      const next = moveGraphKeys(doc, animation.id, changes.map(({ track, ...change }) => ({ ...change, target: track.target })));
      if (preview) setGestureDoc(next); else { setGestureDoc(null); commitDoc(next); } return true;
    } catch (e) { if (!preview) setError(e instanceof Error ? e.message : String(e)); else setGestureDoc(null); return false; }
  };
  const changeGraphCurve = (track: GraphTrack, keyTime: number, curve: Curve, preview = false) => {
    if (!doc || !animation) return;
    try {
      const next = setGraphTrackKeyCurve(doc, animation.id, track.target, keyTime, curve);
      if (preview) setGestureDoc(next); else { setGestureDoc(null); commitDoc(next); }
    }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  /** Tangent buttons: every change lands in one commit, so one Undo reverts the whole selection. */
  const changeGraphCurves = (edits: { track: GraphTrack; time: number; curve: Curve }[]) => {
    if (!doc || !animation || !edits.length) return;
    try {
      const next = edits.reduce((current, edit) => setGraphTrackKeyCurve(current, animation.id, edit.track.target, edit.time, edit.curve), doc);
      setGestureDoc(null); commitDoc(next);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const copySelectedGraphKeys = (selection: GraphKeySelection[]) => {
    if (!doc || !animation || !selection.length) return 0;
    try {
      const clipboard = copyGraphKeys(doc, animation.id, selection);
      setGraphClipboard(clipboard);
      setError(null);
      return clipboard.items.length;
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); return 0; }
  };
  const deleteSelectedGraphKeys = (selection: GraphKeySelection[]) => {
    if (!doc || !animation || !selection.length) return false;
    try { commitDoc(deleteGraphKeys(doc, animation.id, selection)); return true; }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); return false; }
  };
  const pasteSelectedGraphKeys = (atTime: number, mode: GraphPasteMode): GraphKeySelection[] | null => {
    if (!doc || !animation || !graphClipboard) return null;
    try {
      const result = pasteGraphKeys(doc, animation.id, graphClipboard, atTime, mode);
      commitDoc(result.doc);
      return result.selection;
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); return null; }
  };
  const moveSelectedTimelineKeys = (selection: GraphKeySelection[], deltaFrames: number): GraphKeySelection[] | null => {
    if (!doc || !animation) return null;
    try { const result = moveTimelineKeys(doc, animation.id, selection, deltaFrames); commitDoc(result.doc); return result.selection; }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); return null; }
  };
  const retimeSelectedTimelineKeys = (selection: GraphKeySelection[], operation: TimelineRetime): GraphKeySelection[] => {
    if (!doc || !animation) throw new Error('Select an animation to retime keys.');
    const result = retimeTimelineKeys(doc, animation.id, selection, operation);
    commitDoc(result.doc);
    return result.selection;
  };

  // One selected Dopesheet key opens its easing in the properties panel; a group is edited in the Graph.
  const selectDopesheetKeys = (keys: GraphKeySelection[]) => {
    setTimelineSelection(keys); setTimelineGraphContext(keys);
    const only = keys.length === 1 ? keys[0] : null;
    setSelectedCurveKey(only?.target.kind === 'bone' ? { boneId: only.target.boneId, channel: only.target.channel, time: only.time } : null);
    setSelectedColorCurveKey(
      only?.target.kind === 'slot' ? { slotId: only.target.slotId, time: only.time, kind: 'color' }
      : only?.target.kind === 'twoColor' ? { slotId: only.target.slotId, time: only.time, kind: 'twoColor' }
      : null,
    );
  };

  const selectBone = (id: Id | null) => { setTimelineGraphContext([]); setSelectedBoneId(id); setSelectedBoneIds(id ? [id] : []); setSelectedSlotId(null); setSelectedCurveKey(null);
    setSelectedColorCurveKey(null); setMeshEdit(false); setPathPaint(null); setSelectedMeshVertex(null); };
  /** A click on a bone in the viewport or the tree: it answers a waiting pick, and selects the bone otherwise. */
  const pickBone = (id: Id): boolean => {
    const pick = bonePickRef.current;
    if (!pick) return false;
    if (pick.exclude?.includes(id)) return true;
    if (!pick.repeat) setBonePick(null);
    pick.onPick(id);
    return true;
  };
  const pickEmpty = (world: readonly [number, number]) => {
    const pick = bonePickRef.current;
    if (!pick?.onEmpty) return;
    setBonePick(null);
    pick.onEmpty(world);
  };
  const chooseBone = (id: Id | null) => { if (id === null || !pickBone(id)) selectBone(id); };
  const toggleBoneSelection = (id: Id) => {
    const next = selectedBoneIds.includes(id) ? selectedBoneIds.filter(item => item !== id) : [...selectedBoneIds, id];
    setSelectedBoneIds(next); setSelectedBoneId(next.at(-1) ?? null); setSelectedSlotId(null);
  };
  const selectSlot = (id: Id, sourceDoc = doc) => {
    setTimelineGraphContext([]);
    const slot = sourceDoc?.slots.find(s => s.id === id);
    if (!slot) return;
    setSelectedSlotId(id);
    setSelectedAttachment(null);
    setSelectedBoneId(slot.boneId);
    setSelectedBoneIds([slot.boneId]);
    setSelectedCurveKey(null);
    setSelectedColorCurveKey(null);
    setMeshEdit(false); setPathPaint(null); setSelectedMeshVertex(null);
  };
  const editSlotSetup = (patch: { attachmentName?: string | null; blend?: BlendMode; color?: RGBA; darkColor?: RGBA | null }) => {
    if (!doc || !selectedSlotId || animation) return;
    try { commitDoc(changeSlotSetup(doc, selectedSlotId, patch));
      if (patch.attachmentName !== undefined) { setPathPaint(null); setMeshEdit(false); setSelectedMeshVertex(null); } }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const selectAttachment = (slotId: Id, key: string) => { selectSlot(slotId); setSelectedAttachment({ slotId, key }); };
  /**
   * The Tree eye. In Setup: draw this attachment in the setup pose, or hide the slot again when it is already the
   * drawn one. While animating: the same choice, keyed at the playhead, and the selection stays as it is.
   */
  const toggleAttachmentVisible = (slotId: Id, key: string) => {
    if (!doc) return;
    const index = doc.slots.findIndex(item => item.id === slotId), slot = doc.slots[index];
    if (!slot) return;
    if (animation) {
      const time = Math.round(playback.time * doc.fps) / doc.fps;
      const drawn = pose?.slots[index]?.attachmentKey ?? null;
      try {
        commitDoc(setSlotAttachmentKey(doc, animation.id, slotId, time, drawn === key ? null : key));
        setPlayback(p => ({ ...p, time, playing: false }));
      } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
      return;
    }
    const show = slot.attachmentName !== key;
    try {
      commitDoc(changeSlotSetup(doc, slotId, { attachmentName: show ? key : null }));
      selectSlot(slotId); if (show) setSelectedAttachment({ slotId, key });
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const changeSlotColor = (color: RGBA) => {
    if (!doc || !selectedSlotId) return;
    try {
      if (animation) {
        const time = Math.round(playback.time * doc.fps) / doc.fps;
        if (twoColorKeys(animation, selectedSlotId).length > 0) {
          commitDoc(setSlotTwoColorKey(doc, animation.id, selectedSlotId, time, color, activeSlotDarkColor ?? BLACK));
        } else {
          commitDoc(setSlotColorKey(doc, animation.id, selectedSlotId, time, color));
        }
        setPlayback(p => ({ ...p, time, playing: false }));
      } else commitDoc(changeSlotSetup(doc, selectedSlotId, { color }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const toggleSlotDarkColor = (enabled: boolean) => {
    if (!doc || !selectedSlotId) return;
    try { commitDoc(changeSlotSetup(doc, selectedSlotId, { darkColor: enabled ? { ...BLACK } : null })); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const changeSlotDarkColor = (dark: RGBA) => {
    if (!doc || !selectedSlotId) return;
    try {
      if (animation) {
        const time = Math.round(playback.time * doc.fps) / doc.fps;
        commitDoc(setSlotTwoColorKey(doc, animation.id, selectedSlotId, time, activeSlotColor ?? { r: 1, g: 1, b: 1, a: 1 }, dark));
        setPlayback(p => ({ ...p, time, playing: false }));
      } else commitDoc(changeSlotSetup(doc, selectedSlotId, { darkColor: dark }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const keySlotColor = () => { if (activeSlotColor) changeSlotColor(activeSlotColor); };
  const keySlotTwoColor = () => {
    if (!doc || !animation || !selectedSlotId) return;
    const time = Math.round(playback.time * doc.fps) / doc.fps;
    try {
      commitDoc(setSlotTwoColorKey(doc, animation.id, selectedSlotId, time, activeSlotColor ?? { r: 1, g: 1, b: 1, a: 1 }, activeSlotDarkColor ?? BLACK));
      setPlayback(p => ({ ...p, time, playing: false }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const deleteColorKey = (time: number) => {
    if (!doc || !animation || !selectedSlotId) return;
    try { commitDoc(removeSlotColorKey(doc, animation.id, selectedSlotId, time));
      if (selectedColorCurveKey?.slotId === selectedSlotId && selectedColorCurveKey.time === time) setSelectedColorCurveKey(null); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const deleteTwoColorKey = (time: number) => {
    if (!doc || !animation || !selectedSlotId) return;
    try { commitDoc(removeSlotTwoColorKey(doc, animation.id, selectedSlotId, time));
      if (selectedColorCurveKey?.kind === 'twoColor' && selectedColorCurveKey.slotId === selectedSlotId && Math.abs(selectedColorCurveKey.time - time) < 1e-8) {
        setSelectedColorCurveKey(null);
      } }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const moveColorKey = (slotId: Id, fromTime: number, toTime: number) => {
    if (!doc || !animation) return;
    try { commitDoc(moveSlotColorKey(doc, animation.id, slotId, fromTime, toTime));
      setPlayback(p => ({ ...p, time: toTime, playing: false })); setSelectedColorCurveKey({ slotId, time: toTime }); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const moveSlotOrder = (slotId: Id, direction: -1 | 1) => {
    if (!doc) return;
    try {
      if (animation) {
        const order = currentDrawOrder.slice();
        const at = order.indexOf(slotId), to = at + direction;
        if (at < 0 || to < 0 || to >= order.length) return;
        [order[at], order[to]] = [order[to], order[at]];
        const time = Math.round(playback.time * doc.fps) / doc.fps;
        commitDoc(setDrawOrderKey(doc, animation.id, time, order));
        setPlayback(p => ({ ...p, time, playing: false }));
      } else commitDoc(moveSlotInSetupOrder(doc, slotId, direction));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  /** A Draw Order row dropped at `index`: the setup order in Setup, a draw order key at the current frame while animating. */
  const moveSlotOrderTo = (slotId: Id, index: number) => {
    if (!doc) return;
    try {
      if (animation) {
        const order = moveInOrder(currentDrawOrder, slotId, index);
        if (order === currentDrawOrder) return;
        const time = Math.round(playback.time * doc.fps) / doc.fps;
        commitDoc(setDrawOrderKey(doc, animation.id, time, order));
        setPlayback(p => ({ ...p, time, playing: false }));
      } else commitDoc(moveSlotToSetupIndex(doc, slotId, index));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const keyDrawOrder = () => {
    if (!doc || !animation) return;
    try {
      const time = Math.round(playback.time * doc.fps) / doc.fps;
      commitDoc(setDrawOrderKey(doc, animation.id, time, currentDrawOrder));
      setPlayback(p => ({ ...p, time, playing: false }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const addIk = (bones: Id[], target: Id) => {
    if (!doc) return;
    try { commitDoc(addIkConstraint(doc, bones, target)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  /** IK onto empty space: the target is a new bone at that point, in the same undo step. */
  const addIkAt = (bones: Id[], world: readonly [number, number]) => {
    if (!doc) return;
    try { commitDoc(addIkConstraintAt(doc, bones, world).doc); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const changeIk = (name: string, patch: Parameters<typeof changeIkConstraint>[2]) => {
    if (!doc) return;
    try { commitDoc(changeIkConstraint(doc, name, patch)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const removeIk = (name: string) => {
    if (!doc) return;
    try { commitDoc(removeIkConstraint(doc, name)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const keyIk = (name: string, values: IkPoseValues) => {
    if (!doc || !animation) return;
    try {
      const time = Math.round(playback.time * doc.fps) / doc.fps;
      commitDoc(setIkKey(doc, animation.id, name, time, values));
      setPlayback(p => ({ ...p, time, playing: false }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const deleteIkKey = (name: string, time: number) => {
    if (!doc || !animation) return;
    try { commitDoc(removeIkMixKey(doc, animation.id, name, time)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const keyDeform = (skinId: Id, key: string) => {
    if (!doc || !animation || !selectedSlotId) return;
    try {
      const time = Math.round(playback.time * doc.fps) / doc.fps;
      commitDoc(setDeformKey(doc, animation.id, skinId, selectedSlotId, key, time));
      setPlayback(p => ({ ...p, time, playing: false }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const editDeformVertex = (skinId: Id, key: string, vertex: number, x: number, y: number) => {
    if (!doc || !animation || !selectedSlotId) return;
    try {
      const time = Math.round(playback.time * doc.fps) / doc.fps;
      commitDoc(setUnweightedDeformVertexKey(doc, animation.id, skinId, selectedSlotId, key, time, vertex, x, y));
      setPlayback(p => ({ ...p, time, playing: false }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const deleteDeformKey = (skinId: Id, key: string, time: number) => {
    if (!doc || !animation || !selectedSlotId) return;
    try { commitDoc(removeDeformKey(doc, animation.id, skinId, selectedSlotId, key, time)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  /** An image for particles by name. A built-in one is drawn and joins the images of the project when it is first used. */
  const particleImage = (name: string, images: Map<string, RgbaImage>): ParticleImage => {
    let image = images.get(name);
    if (!image) {
      const sprite = spriteOfImage(name);
      if (!sprite) throw new Error(`The image "${name}" is not in this project.`);
      image = particleSprite(sprite);
      images.set(name, image);
    }
    return { name, width: image.width, height: image.height };
  };
  const addParticles = () => {
    if (!doc || !loaded) return;
    try {
      if (!animation) throw new Error('Open an animation first: particles are keys of an animation.');
      const preset = PARTICLE_PRESETS.sparkle, images = new Map(loaded.images);
      const boneId = selectedBoneId && doc.bones.some(b => b.id === selectedBoneId) ? selectedBoneId : doc.bones[0].id;
      const settings = { ...preset.settings, loopFrames: defaultLoopFrames(Math.round(animationDuration(animation) * doc.fps)) };
      commitDoc(addParticleEmitter(doc, animation.id, boneId, particleImage(PARTICLE_SPRITES[preset.sprite].image, images), settings, skin).doc, images);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const changeParticles = (id: Id, patch: ParticlePatch) => {
    if (!doc || !loaded) return;
    try {
      const images = new Map(loaded.images);
      const image = patch.image === undefined ? undefined : particleImage(patch.image, images);
      commitDoc(changeParticleEmitter(doc, id, { settings: patch.settings, boneId: patch.boneId, image }, skin), image ? images : loaded.images);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const removeParticles = (id: Id) => {
    if (!doc) return;
    try { commitDoc(removeParticleEmitter(doc, id, skin)); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const addEventDef = () => {
    if (!doc) return;
    try { commitDoc(addEvent(doc).doc); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const changeEventDef = (name: string, patch: Partial<EventValues>) => {
    if (!doc) return;
    try { commitDoc(changeEvent(doc, name, patch)); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const removeEventDef = (name: string) => {
    if (!doc) return;
    try { commitDoc(removeEvent(doc, name)); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const keyEvent = (name: string, patch: Partial<EventValues> = {}) => {
    if (!doc || !animation) return;
    try {
      const time = Math.round(playback.time * doc.fps) / doc.fps;
      commitDoc(setEventKey(doc, animation.id, name, time, patch));
      setPlayback(p => ({ ...p, time, playing: false }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const deleteEventKey = (name: string, time: number) => {
    if (!doc || !animation) return;
    try { commitDoc(removeEventKey(doc, animation.id, name, time)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const createLinkedMesh = (sourceSkinId: Id, sourceKey: string, key: string, image: string, inheritDeform: boolean) => {
    if (!doc || !skin || !selectedSlotId || animation) return;
    try { commitDoc(addLinkedMesh(doc, sourceSkinId, skin.id, selectedSlotId, sourceKey, key, image, inheritDeform)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const editWeight = (fn: () => SkeletonDoc) => {
    try { commitDoc(fn()); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const isPathAttachment = (skinId: Id, key: string): boolean => {
    const attachment = doc?.skins.find(item => item.id === skinId)?.entries
      .find(entry => entry.slotId === selectedSlotId && entry.key === key)?.attachment;
    return attachment?.type === 'preserved' && attachment.spineType === 'path';
  };
  const isPolygonAttachment = (skinId: Id, key: string): boolean => {
    const attachment = doc?.skins.find(item => item.id === skinId)?.entries
      .find(entry => entry.slotId === selectedSlotId && entry.key === key)?.attachment;
    return attachment?.type === 'preserved' && ['clipping', 'boundingbox'].includes(attachment.spineType);
  };
  const bindMesh = (skinId: Id, key: string, boneId: Id) => {
    if (doc && selectedSlotId && !animation) editWeight(() => isPathAttachment(skinId, key)
      ? bindPathToBone(doc, skinId, selectedSlotId, key, boneId) : isPolygonAttachment(skinId, key)
        ? bindPolygonToBone(doc, skinId, selectedSlotId, key, boneId) : bindMeshToBone(doc, skinId, selectedSlotId, key, boneId));
  };
  const addInfluence = (skinId: Id, key: string, vertex: number, boneId: Id) => {
    if (doc && selectedSlotId && !animation) editWeight(() => isPathAttachment(skinId, key)
      ? addPathInfluence(doc, skinId, selectedSlotId, key, vertex, boneId) : isPolygonAttachment(skinId, key)
        ? addPolygonInfluence(doc, skinId, selectedSlotId, key, vertex, boneId) : addVertexInfluence(doc, skinId, selectedSlotId, key, vertex, boneId));
  };
  const changeInfluence = (skinId: Id, key: string, vertex: number, boneId: Id,
    patch: { weight?: number; x?: number; y?: number }) => {
    if (doc && selectedSlotId && !animation) editWeight(() => isPathAttachment(skinId, key)
      ? changePathInfluence(doc, skinId, selectedSlotId, key, vertex, boneId, patch)
      : isPolygonAttachment(skinId, key) ? changePolygonInfluence(doc, skinId, selectedSlotId, key, vertex, boneId, patch)
        : changeVertexInfluence(doc, skinId, selectedSlotId, key, vertex, boneId, patch));
  };
  const removeInfluence = (skinId: Id, key: string, vertex: number, boneId: Id) => {
    if (doc && selectedSlotId && !animation) editWeight(() => isPathAttachment(skinId, key)
      ? removePathInfluence(doc, skinId, selectedSlotId, key, vertex, boneId)
      : isPolygonAttachment(skinId, key) ? removePolygonInfluence(doc, skinId, selectedSlotId, key, vertex, boneId)
        : removeVertexInfluence(doc, skinId, selectedSlotId, key, vertex, boneId));
  };
  const paintPath = (skinId: Id, key: string, options: PathPaintOptions, changes: { vertex: number; amount: number }[]) => {
    if (!doc || !selectedSlotId || animation) return;
    const attachment = doc.skins.find(item => item.id === skinId)?.entries.find(entry => entry.slotId === selectedSlotId && entry.key === key)?.attachment;
    editWeight(() => attachment?.type === 'mesh' ? paintMeshWeights(doc, skinId, selectedSlotId, key, options, changes)
      : paintPathWeights(doc, skinId, selectedSlotId, key, options.boneId, options.mode === 'replace' ? 'add' : options.mode, changes));
  };
  const meshEditable = () => doc && selectedSlotId && !animation ? { doc, slotId: selectedSlotId } : null;
  const meshWeights: MeshWeightActions = {
    auto: (skinId, key, boneIds) => { const at = meshEditable(); if (at) editWeight(() => autoWeightMesh(at.doc, skinId, at.slotId, key, boneIds)); },
    smooth: (skinId, key) => { const at = meshEditable(); if (at) editWeight(() => smoothMeshWeights(at.doc, skinId, at.slotId, key)); },
    prune: (skinId, key) => { const at = meshEditable(); if (at) editWeight(() => pruneMeshWeights(at.doc, skinId, at.slotId, key)); },
    unbind: (skinId, key) => { const at = meshEditable(); if (at) { setPathPaint(null); editWeight(() => unbindMesh(at.doc, skinId, at.slotId, key)); } },
    removeBone: (skinId, key, boneId) => { const at = meshEditable(); if (at) editWeight(() => removeMeshBone(at.doc, skinId, at.slotId, key, boneId)); },
  };
  const addVertexAt = (skinId: Id, key: string, wx: number, wy: number) => {
    const at = meshEditable();
    if (!at) return;
    const slot = at.doc.slots.find(item => item.id === at.slotId);
    const attachment = at.doc.skins.find(item => item.id === skinId)?.entries.find(entry => entry.slotId === at.slotId && entry.key === key)?.attachment;
    try {
      const world = poseAt(at.doc, null, 0, skinForDoc(at.doc)).world[at.doc.bones.findIndex(bone => bone.id === slot?.boneId)];
      if (!world || attachment?.type !== 'mesh') return;
      const count = attachment.vertices.weighted ? attachment.vertices.influences.length : attachment.vertices.xy.length / 2;
      commitDoc(addMeshVertex(at.doc, skinId, at.slotId, key, ...inverseTransformPoint(world, wx, wy)));
      setSelectedMeshVertex(count);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const addTransform = (boneIds: Id[], targetId: Id) => {
    if (doc) editWeight(() => addTransformConstraint(doc, boneIds, targetId));
  };
  const changeTransform = (name: string, patch: Parameters<typeof changeTransformConstraint>[2]) => {
    if (doc && !animation) editWeight(() => changeTransformConstraint(doc, name, patch));
  };
  const removeTransform = (name: string) => {
    if (doc) commitDoc(removeTransformConstraint(doc, name));
  };
  const keyTransform = (name: string, mix: Record<TransformMix, number>) => {
    if (!doc || !animation) return;
    const time = Math.round(playback.time * doc.fps) / doc.fps;
    editWeight(() => setTransformMixKey(doc, animation.id, name, time, mix));
    setPlayback(p => ({ ...p, time, playing: false }));
  };
  const deleteTransformKey = (name: string, time: number) => {
    if (doc && animation) editWeight(() => removeTransformMixKey(doc, animation.id, name, time));
  };
  const createPathSlot = (closed: boolean) => {
    if (doc && selectedBoneId) editWeight(() => addPathThroughBones(doc, selectedBoneIds.length > 1 ? selectedBoneIds : [selectedBoneId], closed, skin ?? undefined));
  };
  const editPathPoints = (slotId: Id) => { selectSlot(slotId); setTool('select'); setMeshEdit(true); };
  const createPolygon = (type: 'clipping' | 'boundingbox') => {
    if (!doc || !selectedBoneId || animation) return;
    try { const next = addPolygonSlot(doc, selectedBoneId, type); commitDoc(next);
      setSelectedSlotId(next.slots[next.slots.length - 1].id); setMeshEdit(true); setSelectedMeshVertex(0); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const changePolygonEnd = (skinId: Id, key: string, end: string) => {
    if (doc && selectedSlotId && !animation) editWeight(() => editPolygon(doc, skinId, selectedSlotId, key, { end }));
  };
  const addPath = (boneIds: Id[], targetSlotId: Id) => {
    if (doc) editWeight(() => addPathConstraint(doc, boneIds, targetSlotId));
  };
  const changePath = (name: string, patch: Parameters<typeof changePathConstraint>[2]) => {
    if (doc && !animation) editWeight(() => changePathConstraint(doc, name, patch));
  };
  const removePath = (name: string) => {
    if (doc) commitDoc(removePathConstraint(doc, name));
  };
  const keyPath = (name: string, channel: PathKeyChannel, values: PathPoseValues) => {
    if (!doc || !animation) return;
    const time = Math.round(playback.time * doc.fps) / doc.fps;
    editWeight(() => setPathConstraintKey(doc, animation.id, name, channel, time, values));
    setPlayback(p => ({ ...p, time, playing: false }));
  };
  const deletePathKey = (name: string, channel: PathKeyChannel, time: number) => {
    if (doc && animation) editWeight(() => removePathConstraintKey(doc, animation.id, name, channel, time));
  };
  const deleteOrderKey = (time: number) => {
    if (!doc || !animation) return;
    try { commitDoc(removeDrawOrderKey(doc, animation.id, time)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const moveOrderKey = (fromTime: number, toTime: number) => {
    if (!doc || !animation) return;
    try { commitDoc(moveDrawOrderKey(doc, animation.id, fromTime, toTime)); setPlayback(p => ({ ...p, time: toTime, playing: false })); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const editRegion = (skinId: Id, key: string,
    patch: Partial<Pick<RegionAttachment, 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY' | 'width' | 'height'>>) => {
    if (!doc || !selectedSlotId || animation) return;
    try { commitDoc(changeRegion(doc, skinId, selectedSlotId, key, patch)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const convertMesh = (skinId: Id, key: string) => {
    if (!doc || !selectedSlotId || animation) return;
    try { commitDoc(convertRegionToMesh(doc, skinId, selectedSlotId, key)); setMeshEdit(true); setSelectedMeshVertex(0); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const meshAction = (action: (doc: SkeletonDoc, skin: string, slot: string, key: string)=>SkeletonDoc) => {
    if(!doc||!meshSource||!selectedSlotId||!meshKey||animation) return;
    try { commitDoc(action(doc,meshSource.id,selectedSlotId,meshKey)); setError(null); setSelectedMeshVertex(null); }
    catch(e) { setError(e instanceof Error?e.message:String(e)); }
  };
  const closeMeshOutline = () => {
    if(!doc||!skin||!meshSlot||!meshSource||!meshKey||meshOutline.length<6) return;
    try {
      const world=poseAt(doc,null,0,previewSkin).world[doc.bones.findIndex(b=>b.id===meshSlot.boneId)];
      const local=meshOutline.flatMap((x,i)=>i%2?[]:inverseTransformPoint(world,x,meshOutline[i+1]));
      commitDoc(replaceMeshHull(doc,meshSource.id,meshSlot.id,meshKey,local));
      setMeshMode('modify'); setMeshOutline([]); setSelectedMeshVertex(null); setError(null); return true;
    } catch(e) { setError(e instanceof Error?e.message:String(e)); }
  };
  const editMeshVertex = (skinId: Id, key: string, vertex: number, x: number, y: number) => {
    if (!doc || !selectedSlotId || animation) return;
    try { commitDoc(moveMeshVertex(doc, skinId, selectedSlotId, key, vertex, x, y)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const editPathVertex = (skinId: Id, key: string, vertex: number, x: number, y: number) => {
    if (!doc || !selectedSlotId || animation) return;
    try {
      const att = doc.skins.find(s => s.id === skinId)?.entries.find(e => e.slotId === selectedSlotId && e.key === key)?.attachment;
      if (att?.type === 'preserved' && ['clipping', 'boundingbox'].includes(att.spineType)) {
        const polygon = deformAttachment(doc, att);
        if (polygon?.vertices.weighted) {
          const slot = doc.slots.find(item => item.id === selectedSlotId);
          const world = slot && poseAt(doc, null, 0, previewSkin).world[doc.bones.findIndex(bone => bone.id === slot.boneId)];
          if (!world) throw new Error('Polygon slot bone no longer exists.');
          const [wx, wy] = transformPoint(world, x, y);
          commitDoc(movePolygonVertex(doc, skinId, selectedSlotId, key, vertex, wx, wy, previewSkin ?? undefined));
        } else commitDoc(editPolygon(doc, skinId, selectedSlotId, key, { vertex, x, y }));
      } else commitDoc(movePathVertex(doc, skinId, selectedSlotId, key, vertex, x, y, previewSkin ?? undefined));
    }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const dragPathVertex = (skinId: Id, key: string, vertex: number, wx: number, wy: number) => {
    if (!doc || !selectedSlotId) return;
    try {
      const att = doc.skins.find(s => s.id === skinId)?.entries.find(e => e.slotId === selectedSlotId && e.key === key)?.attachment;
      if (animation && att?.type === 'preserved' && ['clipping', 'boundingbox', 'path'].includes(att.spineType)
        && deformAttachment(doc, att)?.vertices.weighted) {
        const time = Math.round(playback.time * doc.fps) / doc.fps;
        commitDoc(setWeightedDeformWorldVertexKey(doc, animation.id, skinId, selectedSlotId, key, time, vertex, wx, wy, previewSkin ?? undefined));
        setPlayback(p => ({ ...p, time, playing: false }));
        return;
      }
      if (!animation && att?.type === 'preserved' && ['clipping', 'boundingbox'].includes(att.spineType)
        && deformAttachment(doc, att)?.vertices.weighted) {
        commitDoc(movePolygonVertex(doc, skinId, selectedSlotId, key, vertex, wx, wy, previewSkin ?? undefined));
        return;
      }
      const slot = doc.slots.find(s => s.id === selectedSlotId);
      const world = slot && poseAt(doc, animation, playback.time, previewSkin).world[doc.bones.findIndex(b => b.id === slot.boneId)];
      if (!world) throw new Error('Path slot bone no longer exists.');
      const [x, y] = inverseTransformPoint(world, wx, wy);
      if (animation) editDeformVertex(skinId, key, vertex, x, y);
      else editPathVertex(skinId, key, vertex, x, y);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const dragMeshVertex = (skinId: Id, key: string, vertex: number, wx: number, wy: number) => {
    if (!doc || !selectedSlotId) return;
    const slot = doc.slots.find(s => s.id === selectedSlotId);
    const targetMesh = animation && deformTimelineMesh(doc, doc.skins.find(item => item.id === skinId), selectedSlotId, key);
    if (animation && targetMesh?.vertices.weighted) {
      try {
        const time = Math.round(playback.time * doc.fps) / doc.fps;
        commitDoc(setWeightedDeformWorldVertexKey(doc, animation.id, skinId, selectedSlotId, key, time, vertex, wx, wy, previewSkin ?? undefined));
        setPlayback(p => ({ ...p, time, playing: false }));
      } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
      return;
    }
    const world = slot && poseAt(doc, animation, playback.time, previewSkin).world[doc.bones.findIndex(b => b.id === slot.boneId)];
    if (!world) return;
    try { const [x, y] = inverseTransformPoint(world, wx, wy);
      if (animation) editDeformVertex(skinId, key, vertex, x, y);
      else if(meshEdit && meshTarget?.type==='mesh' && !meshTarget.vertices.weighted) commitDoc(authorMeshVertex(doc,skinId,selectedSlotId,key,vertex,x,y));
      else editMeshVertex(skinId, key, vertex, x, y); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const insertVertex = (skinId: Id, key: string) => {
    if (!doc || !selectedSlotId || animation) return;
    const att = doc.skins.find(s => s.id === skinId)?.entries.find(e => e.slotId === selectedSlotId && e.key === key)?.attachment;
    const polygon = att?.type === 'preserved' && ['clipping', 'boundingbox'].includes(att.spineType);
    const path = att?.type === 'preserved' && att.spineType === 'path';
    if (!polygon && !path && selectedMeshVertex === null) return;
    const index = selectedMeshVertex ?? (path ? 1 : 0);
    try { commitDoc(path ? changePathTopology(doc, skinId, selectedSlotId, key, index, 'insert')
      : polygon ? changePolygonTopology(doc, skinId, selectedSlotId, key, index, 'insert')
      : insertMeshVertex(doc, skinId, selectedSlotId, key, index)); setSelectedMeshVertex(path ? index + 3 : index + 1); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const deleteVertex = (skinId: Id, key: string) => {
    if (!doc || !selectedSlotId || animation) return;
    const att = doc.skins.find(s => s.id === skinId)?.entries.find(e => e.slotId === selectedSlotId && e.key === key)?.attachment;
    const polygon = att?.type === 'preserved' && ['clipping', 'boundingbox'].includes(att.spineType);
    const path = att?.type === 'preserved' && att.spineType === 'path';
    if (!polygon && !path && selectedMeshVertex === null) return;
    try { commitDoc(path ? changePathTopology(doc, skinId, selectedSlotId, key, selectedMeshVertex ?? 1, 'delete')
      : polygon ? changePolygonTopology(doc, skinId, selectedSlotId, key, selectedMeshVertex ?? 0, 'delete')
      : deleteMeshVertex(doc, skinId, selectedSlotId, key, selectedMeshVertex!)); setSelectedMeshVertex(null); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const keySlotAttachment = (name: string | null) => {
    if (!doc || !animation || !selectedSlotId) return;
    try {
      const time = Math.round(playback.time * doc.fps) / doc.fps;
      commitDoc(setSlotAttachmentKey(doc, animation.id, selectedSlotId, time, name));
      setPlayback(p => ({ ...p, time, playing: false }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const deleteSlotKey = (time: number) => {
    if (!doc || !animation || !selectedSlotId) return;
    try { commitDoc(removeSlotAttachmentKey(doc, animation.id, selectedSlotId, time)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const moveSlotKey = (slotId: Id, fromTime: number, toTime: number) => {
    if (!doc || !animation) return;
    try {
      commitDoc(moveSlotAttachmentKey(doc, animation.id, slotId, fromTime, toTime));
      setPlayback(p => ({ ...p, time: toTime, playing: false }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const importPngs = async () => {
    if (!doc || !loaded) return;
    try {
      const paths = await window.bonework.imageDialog();
      if (!paths.length) return;
      const images = new Map(loaded.images);
      let next = doc;
      const boneId = selectedBoneId && doc.bones.some(b => b.id === selectedBoneId) ? selectedBoneId : doc.bones[0].id;
      for (const path of paths) {
        const base = basenamePath(path).replace(/\.png$/i, '');
        let name = base, suffix = 2;
        while (images.has(name) || next.slots.some(s => s.name === name)) name = `${base}${suffix++}`;
        const image = decodePng(await rendererFs().readBytes(path));
        next = selectedSlotId && next.slots.some(s => s.id === selectedSlotId) && skin
          ? addRegionToSlot(next, skin.id, selectedSlotId, name, image.width, image.height)
          : addImageSlot(next, boneId, name, image.width, image.height);
        images.set(name, image);
      }
      commitDoc(next, images);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  /**
   * Top bar: every PNG of a chosen folder that is named like an image of the skeleton becomes that image in the
   * skin being viewed. The default skin holds what all skins share, so while it is viewed the folder becomes a
   * new skin called like the folder. One undo step.
   */
  const importSkinFolder = async () => {
    if (!doc || !loaded || !skin) return;
    try {
      const folder = await window.bonework.imageFolderDialog();
      if (!folder) return;
      const fs = rendererFs(), folderName = basenamePath(folder);
      const files = (await fs.listFiles(folder)).filter(item => /\.png$/i.test(item));
      const made = isDefaultSkin(doc, skin) ? addSkinNamedAfter(doc, folderName) : null;
      const base = made?.doc ?? doc, target = made?.skin ?? skin;
      const plan = matchSkinFolder(base, target.id, files);
      if (!plan.matches.length) {
        setError(files.length ? `No PNG in "${folderName}" has the name of an image of this skeleton, so nothing was changed.`
          : `"${folderName}" holds no PNG files.`);
        return;
      }
      const decoded = new Map<string, RgbaImage>();
      for (const match of plan.matches) {
        if (!decoded.has(match.file)) decoded.set(match.file, decodePng(await fs.readBytes(joinPath(folder, match.file))));
      }
      const next = applySkinFolder(base, target.id, plan.matches, decoded);
      const images = new Map(loaded.images);
      for (const name of imagesNoLongerDrawn(base, next)) images.delete(name);
      for (const match of plan.matches) images.set(match.image, decoded.get(match.file)!);
      commitDoc(next, images);
      selectSkin(target.id);
      const count = plan.matches.length, left = plan.unmatched;
      setNotice(<>Skin "{target.name}": {count} image{count === 1 ? '' : 's'} set from "{folderName}".
        {left.length > 0 && <details className="export-warnings">
          <summary>{left.length} PNG{left.length === 1 ? '' : 's'} matched no image name</summary>
          <ul>{left.map(item => <li key={item}>{item}</li>)}</ul>
        </details>}</>);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const replaceSkinImage = async (forKey?: string) => {
    if (!doc || !loaded || !skin || skin.id === doc.skins[0]?.id || !selectedSlotId) return;
    const key = forKey ?? doc.slots.find(slot => slot.id === selectedSlotId)?.attachmentName;
    if (!key) { setError('Choose a visible slot image before replacing it in this skin.'); return; }
    try {
      const paths = await window.bonework.imageDialog();
      if (!paths.length) return;
      const path = paths[0];
      const base = basenamePath(path).replace(/\.png$/i, '');
      let name = base, suffix = 2;
      while (loaded.images.has(name)) name = `${base}${suffix++}`;
      const image = decodePng(await rendererFs().readBytes(path));
      const next = overrideSkinRegion(doc, skin.id, selectedSlotId, key, name, image.width, image.height);
      const images = new Map(loaded.images);
      images.set(name, image);
      commitDoc(next, images);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const chooseAndOpen = useCallback(async () => {
    const path = await window.bonework.openDialog();
    if (path) await open(path);
  }, [open]);

  useEffect(() => window.bonework.onOpenFile(path => { void open(path); }), [open]);

  // Dropping a .json or .bonework on the window opens it; anything else dropped is ignored.
  useEffect(() => {
    const onDragOver = (e: DragEvent) => e.preventDefault();
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      const path = droppedDocumentPath(Array.from(e.dataTransfer?.files ?? []), f => window.bonework.pathForFile(f));
      if (path) void open(path);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => { window.removeEventListener('dragover', onDragOver); window.removeEventListener('drop', onDrop); };
  }, [open]);

  // Advance playback once per animation frame while playing.
  useEffect(() => {
    if (!playback.playing) return;
    let last = performance.now();
    let id = requestAnimationFrame(function step(now) {
      const dt = (now - last) / 1000;
      last = now;
      setPlayback(p => tick(p, dt, duration));
      id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [playback.playing, duration]);

  const dockHoverRef = useRef(false);
  const togglePlay = useCallback(() => {
    if (!animation) return;
    setPlayback(p => (!p.playing && !p.loop && p.time >= duration ? { ...p, time: 0, direction: 1, playing: true } : { ...p, direction: 1, playing: !p.playing }));
  }, [animation, duration]);
  const playReverse = () => {
    if (!animation) return;
    setPlayback(p => ({ ...p, time: p.time <= 0 ? duration : p.time, direction: -1, playing: p.playing && p.direction === -1 ? false : true }));
  };
  const stop = () => setPlayback(p => ({ ...p, time: 0, playing: false }));
  const changeFps = (fps: number) => {
    if (!doc || ![60, 24, 25, 30].includes(fps) || fps === doc.fps) return;
    const frame = Math.round(playback.time * doc.fps);
    commitDoc({ ...doc, fps });
    setPlayback(p => ({ ...p, time: frame / fps, playing: false }));
  };

  const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  onKeyRef.current = (e: KeyboardEvent) => {
    if (openingRef.current) return;
    if (e.target instanceof Element && e.target.closest('.mix-preview-window, .ghosting-window')) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); void save(e.shiftKey); return; }
    if (meshTrace && e.key === 'Escape') { e.preventDefault(); setMeshTrace(null); return; }
    if (bonePickRef.current && e.key === 'Escape') { e.preventDefault(); setBonePick(null); return; }
    if (isTextEntry(e.target as HTMLInputElement | null)) return;
    if (e.key === 'F2' && doc && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      setShowTree(true);
      setRenameToken(t => t + 1);
      return;
    }
    const noModifier = !e.ctrlKey && !e.metaKey && !e.shiftKey;
    const inDialog = e.target instanceof Element && !!e.target.closest('[role="dialog"], dialog');
    // Tab switches Setup / Animate. A text field (returned above) and a dialog keep Tab for moving the focus.
    if (e.key === 'Tab' && noModifier && !e.altKey && doc && !inDialog) { e.preventDefault(); toggleMode(); return; }
    // Left / Right: the playhead goes to the nearest key on that side. With Alt the selected Dopesheet keys move one frame.
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && noModifier && doc && animation && !inDialog
      && !usesArrowKeys(e.target as HTMLInputElement | null)) {
      e.preventDefault();
      const direction = e.key === 'ArrowRight' ? 1 : -1;
      if (e.altKey) {
        const moved = timelineSelection.length ? moveSelectedTimelineKeys(timelineSelection, direction) : null;
        if (moved) selectDopesheetKeys(moved);
      } else {
        // The keys of particles sit on nearly every frame: stepping from key to key passes them by.
        const parts = particlePartIds(doc);
        const times = dopesheetTracks(doc, animation).filter(track => !track.group || !parts.has(track.group.id)).flatMap(track => track.keys.map(item => item.time));
        const time = neighbourKeyTime(times, playback.time, direction);
        if (time !== null) setPlayback(p => ({ ...p, time, playing: false }));
      }
      return;
    }
    if ((e.code === 'Space' || e.code === 'Enter') && e.target instanceof Element
      && e.target.closest('.skin-list button, .skin-pins button, .skin-artwork button, .pinned-attachment-owner button, .empty-actions button, .welcome-screen button, .dopesheet button')) return;
    if (meshEdit && !animation && e.key==='Escape') { e.preventDefault(); if(meshMode==='new') {setMeshMode('modify');setMeshOutline([]);} else setMeshEdit(false); return; }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redoEdit() : undoEdit(); return; }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'y') { e.preventDefault(); redoEdit(); return; }
    if (e.code === 'Space' && doc) { e.preventDefault();
      setSelectedBoneIds(doc.bones.map(b => b.id)); setSelectedBoneId(selectedBoneId ?? doc.bones[0]?.id ?? null);
      setSelectedSlotId(null); setSelectedCurveKey(null); setSelectedColorCurveKey(null); }
    else if (e.code === 'Enter') { e.preventDefault(); togglePlay(); }
    // D plays or stops the animation while working in the Dopesheet or Graph (pointer over it, or focus inside it).
    else if ((e.key === 'd' || e.key === 'D') && !e.ctrlKey && !e.metaKey && !e.altKey
      && (dockHoverRef.current || (document.activeElement as HTMLElement | null)?.closest('.bottom-dock'))) { e.preventDefault(); togglePlay(); }
    else if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) setFitToken(t => t + 1);
    else if ((e.key === 'b' || e.key === 'B' || e.key === 'n' || e.key === 'N') && !e.ctrlKey && !e.metaKey && !e.altKey && doc && !animation) setTool('create');
    else if ((e.key === 'v' || e.key === 'V') && !e.ctrlKey && !e.metaKey && !e.altKey && doc) setTool('select');
    else if ((e.key === 'c' || e.key === 'C') && !e.ctrlKey && !e.metaKey && !e.altKey && doc) { setMeshEdit(false); setPathPaint(null); setTool('rotate'); }
    else if ((e.key === 'x' || e.key === 'X') && !e.ctrlKey && !e.metaKey && !e.altKey && doc) { setMeshEdit(false); setPathPaint(null); setTool('scale'); }
    else if ((e.key === 'z' || e.key === 'Z') && !e.ctrlKey && !e.metaKey && !e.altKey && doc) { setMeshEdit(false); setPathPaint(null); setTool('shear'); }
    else if ((e.key === 'k' || e.key === 'K') && !e.ctrlKey && !e.metaKey && !e.altKey && animation && selectedBoneId) { e.preventDefault(); keyBone(tool === 'rotate' ? 'rotate' : tool === 'scale' || tool === 'scaleX' || tool === 'scaleY' ? 'scale' : tool === 'shear' ? 'shear' : 'translate'); }
  };
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKeyRef.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // Read-only hooks for end-to-end tests and diagnostics.
  const latest = useRef({ loaded, error, skin, animation, playback });
  latest.current = { loaded, error, skin, animation, playback };
  useEffect(() => {
    window.__boneworkDebug = {
      state: () => {
        const s = latest.current;
        return {
          path: s.loaded?.path ?? null, skin: s.skin?.name ?? null, animation: s.animation?.name ?? null,
          time: s.playback.time, playing: s.playback.playing, warnings: s.loaded?.warnings ?? [], error: s.error,
        };
      },
      frameStats: () => ({ ...statsRef.current }),
    };
  }, []);

  // A draw error belongs to what was shown; choosing something else clears it (and redraws, which may report again).
  const selectAnimation = (id: Id | null) => {
    if (animation && id !== animation.id) lastAnimate.current = { id: animation.id, time: playback.time };
    setTimelineSelection([]);
    setTimelineGraphContext([]);
    setError(null);
    setDraftDoc(null);
    setAnimId(id);
    setSelectedCurveKey(null);
    setSelectedColorCurveKey(null);
    setMeshEdit(false); setPathPaint(null); setSelectedMeshVertex(null);
    setPlayback(p => ({ ...p, time: 0, playing: false }));
    setFrameExportOpen(false);
    if (id === null) { setMixPreviewOpen(false); setGhostingPanelOpen(false); }
    if (id !== null) setTool(t => t === 'create' ? 'select' : t);
  };

  /** The mode switch and the Tab key. Going back to Animate returns to the animation and the frame that were left. */
  const toggleMode = () => {
    if (!doc || (meshEdit && !animation)) return;
    if (animation) { selectAnimation(null); return; }
    if (!doc.animations.length) { createAnimation(); return; }
    const last = lastAnimate.current, target = doc.animations.find(item => item.id === last?.id) ?? doc.animations[0];
    selectAnimation(target.id);
    if (last && last.id === target.id) {
      let end = 0;
      try { end = animationDuration(target); } catch { /* A broken timeline is reported when it is drawn. */ }
      setPlayback(p => ({ ...p, time: Math.min(Math.max(last.time, 0), end) }));
    }
  };

  return (
    <div className="app" aria-busy={opening}>
      <HelpWindow />
      {opening && !skeletonChoice && <div role="status" className="document-loading">Opening project…</div>}
      {skeletonChoice && <SpineSkeletonPicker skeletons={skeletonChoice.skeletons} onChoose={choice => {
        skeletonChoice.resolve(choice); setSkeletonChoice(null);
      }} />}
      <div className="app-content" inert={opening} style={{
        ...(inspectorWidth !== null ? { '--inspector-w': `${inspectorWidth}px` } : {}),
        ...(sceneWidth !== null ? { '--scene-w': `${sceneWidth}px` } : {}),
      } as CSSProperties}>
      <header className="toolbar">
        <div className="toolbar-main">
        <div className="brand"><span className="brand-mark" aria-hidden="true"><UiIcon name="brand" /></span><span className="brand-name">Bonework</span></div>
        <HelpButton topic="bones" />
        <div className="toolbar-group file-actions" aria-label="Project actions">
        <IconButton icon="newFile" label="New" onClick={() => newProject('blank')} />
        <IconButton icon="open" label="Open…" onClick={() => void chooseAndOpen()} />
        <IconButton icon="save" label="Save" onClick={() => void save()} disabled={!doc} />
        <IconButton icon="saveAs" label="Save As…" title="Save As… (Ctrl/⌘+Shift+S)" onClick={() => void save(true)} disabled={!doc} />
        <details className="toolbar-dropdown"><summary className="icon-btn" title="Export"><UiIcon name="export" /><span className="sr-only">Export</span></summary><div className="dropdown-menu">
          <button onClick={e => { e.currentTarget.closest('details')?.removeAttribute('open'); openExport('json'); }} disabled={!doc}>Spine JSON + atlas + images…</button>
          {(['png', 'gif', 'mp4', 'mov'] as const).map(format => <button key={format} disabled={!doc?.animations.length}
            onClick={e => { e.currentTarget.closest('details')?.removeAttribute('open'); openExport(format); }}>
            {format === 'png' ? 'PNG frames…' : `${format.toUpperCase()}…`}</button>)}
        </div></details>
        </div>
        <div className="toolbar-group">
        <IconButton icon="addImage" label="Add PNGs…" onClick={() => void importPngs()} disabled={!doc} />
        <IconButton icon="undo" label="Undo" onClick={undoEdit} disabled={!undo.length} />
        <IconButton icon="redo" label="Redo" onClick={redoEdit} disabled={!redo.length} />
        </div>
        <span className="filename" title={loaded?.path || loaded?.name || 'No project'}>{loaded?.name ?? 'No project'}{dirty ? ' *' : ''}</span>
        {doc && <div className="toolbar-view" aria-label="View options">
          <select value={skin?.name ?? ''} onChange={e => { const selected = doc.skins.find(s => s.name === e.target.value);
            if (selected) selectSkin(selected.id); }} aria-label="Skin" title="Skin">
            {doc.skins.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
          </select>
          <IconButton icon="plus" label="+ Skin" title="New skin" onClick={createSkinVariant} />
          <IconButton icon="skinFolder" label="Skin images from folder…" onClick={() => void importSkinFolder()}
            title={skin && !isDefaultSkin(doc, skin) ? `Replace the images of skin "${skin.name}" with the PNGs of a folder, matched by file name`
              : 'Make a skin from a folder of PNGs, matched by file name'} />
          <details className="toolbar-dropdown"><summary className="icon-btn" title="View"><UiIcon name="view" /><span className="sr-only">View</span></summary><div className="dropdown-menu">
            <label><input type="checkbox" checked={showBones} onChange={e => setShowBones(e.target.checked)} /> Bones</label>
            <label><input type="checkbox" checked={showGrid} onChange={e => setShowGrid(e.target.checked)} /> Grid</label>
            <label><input type="checkbox" checked={showImages} onChange={e => setShowImages(e.target.checked)} /> Images</label>
            <label><input type="checkbox" checked={ghosting.enabled} onChange={e => setGhosting(g => ({ ...g, enabled: e.target.checked }))} /> Ghosting</label>
            <button onClick={e => { e.currentTarget.closest('details')?.removeAttribute('open'); setFitToken(t => t + 1); }}>Fit to content (F)</button>
          </div></details>
        </div>}
        <details className="toolbar-dropdown"><summary className="icon-btn" title="Window"><UiIcon name="window" /><span className="sr-only">Window</span></summary><div className="dropdown-menu">
          <label><input type="checkbox" checked={showTree} onChange={e => setShowTree(e.target.checked)} /> Tree</label>
          <label><input type="checkbox" checked={showTransform} onChange={e => setShowTransform(e.target.checked)} /> Transform</label>
          <label><input type="checkbox" checked={showDopesheet} onChange={e => { setShowDopesheet(e.target.checked); if (e.target.checked) setBottomTab('dopesheet'); else if (showGraph) setBottomTab('graph'); }} /> Dopesheet</label>
          <label><input type="checkbox" checked={showGraph} onChange={e => { setShowGraph(e.target.checked); if (e.target.checked) setBottomTab('graph'); else if (showDopesheet) setBottomTab('dopesheet'); }} /> Graph</label>
        </div></details>
        </div>
      </header>
      <main className="workspace">
        {doc && <nav className="tool-rail" aria-label="Bone tools">
          {([['select', 'translate', 'Translate (V)'], ['rotate', 'rotate', 'Rotate (C)'], ['scale', 'scale', 'Scale (X)'],
            ['shear', 'shear', 'Shear (Z)'], ['create', 'bone', 'Create bone (B)']] as const).map(([id, icon, label]) =>
            <button key={id} className={tool === id ? 'tool-active' : ''} title={label} aria-label={label}
              disabled={id === 'create' && animation !== null} onClick={() => { setMeshEdit(false); setPathPaint(null); setTool(id); }}><UiIcon name={icon} /></button>)}
          <div className="tool-rail-divider" />
          <button className={tool === 'scaleX' ? 'tool-active' : ''} title="Scale X" aria-label="Scale X" onClick={() => setTool('scaleX')}>X</button>
          <button className={tool === 'scaleY' ? 'tool-active' : ''} title="Scale Y" aria-label="Scale Y" onClick={() => setTool('scaleY')}>Y</button>
        </nav>}
        <section className={`stage ${doc && !animation ? 'setup-stage' : ''} ${meshTrace ? 'trace-preview' : ''}`}>
          {doc && skin ? (
            <ErrorBoundary resetKey={`${openCount}|${skin.id}|${animId ?? ''}`} onError={setError}>
              <Viewport
                doc={tracePreview?.doc ?? renderDoc!} images={loaded!.images} skin={viewportSkin!} animation={renderAnimation} time={playback.time} pose={!tracePreview ? pose : null}
                showBones={showBones} showGrid={showGrid} showImages={showImages} ghosting={ghosting} axes={axes} fitToken={fitToken}
                selectedBoneId={selectedBoneId} selectedBoneIds={selectedBoneIds} tool={tool} onSelectBone={selectBone} onToggleBone={toggleBoneSelection} onCreateBone={createBone}
                pick={bonePick ? { prompt: bonePick.prompt, exclude: bonePick.exclude, empty: !!bonePick.onEmpty, repeat: bonePick.repeat } : null} onPickBone={pickBone} onPickEmpty={pickEmpty}
                onDragBone={dragBone} onPreviewBone={(id, x, y) => dragBone(id, x, y, true)} onCancelBonePreview={() => setGestureDoc(null)}
                onRotateBone={rotateBone}
                onScaleBone={scaleBone}
                onShearBone={shearBone}
                selectedSlotId={selectedSlotId}
                selectedAttachmentKey={selectedAttachment && selectedAttachment.slotId === selectedSlotId ? selectedAttachment.key : null}
                onSelectSlot={id => { selectSlot(id); setShowTree(true); }}
                onDragAttachment={dragAttachment} onRotateAttachment={rotateAttachment} onScaleAttachment={scaleAttachment}
                meshEdit={meshEdit} selectedMeshVertex={selectedMeshVertex}
                meshMode={meshMode} meshView={meshView} meshOutline={meshOutline}
                onOutlinePoint={(x,y)=>setMeshOutline(p=>[...p,x,y])} onCloseOutline={closeMeshOutline}
                onDeleteVertex={vertex=>meshAction((d,s,slot,k)=>deleteMeshVertex(d,s,slot,k,vertex))}
                onConnectVertices={(a,b)=>meshAction((d,s,slot,k)=>connectMeshVertices(d,s,slot,k,a,b))}
                onSelectMeshVertex={setSelectedMeshVertex} onDragMeshVertex={dragMeshVertex} onDragPathVertex={dragPathVertex}
                pathPaint={!animation ? pathPaint : null} onPaintPath={paintPath} onAddMeshVertex={addVertexAt}
                onStats={s => { statsRef.current = s; }} onError={setError}
              />
            </ErrorBoundary>
          ) : !error && <WelcomeScreen
            version={pkg.version}
            recentProjects={recentProjects}
            opening={opening}
            onOpenDialog={() => void chooseAndOpen()}
            onOpenPath={path => void open(path)}
            onNewProject={template => newProject(template)}
            onRemoveRecent={path => setRecentProjects(curr => removeRecentProject(curr, path))}
            onClearRecents={() => setRecentProjects(clearRecentProjects())}
          />}
          {doc && (!meshEdit || animation) && <div className="axes-switch" role="group" aria-label="Axes and pivot">
            {([['local', '⌖', 'Local axes'], ['parent', '⊞', 'Parent axes'], ['world', '⊕', 'World axes']] as const).map(([id, icon, label]) =>
              <button key={id} aria-label={label} title={label} className={axes === id ? 'active' : ''} onClick={() => setAxes(id)}>{icon}</button>)}
            <span className="axes-switch-divider" aria-hidden="true" />
            <button aria-label="Individual origins pivot" title="Individual Origins: rotate each selected bone around its own pivot (Blender style)"
              className={pivotMode === 'individual' ? 'active' : ''} onClick={() => setPivotMode('individual')}>◎</button>
            <button aria-label="Group pivot" title="Group Pivot: rotate selected bone chain rigidly together"
              className={pivotMode === 'active' ? 'active' : ''} onClick={() => setPivotMode('active')}>⊙</button>
          </div>}
          {doc && (!meshEdit || animation) && <div className="stage-hud"><button className={`mode-switch ${animation ? 'animate' : ''}`}
            aria-label="Switch Setup / Animate mode" title="Switch Setup / Animate mode (Tab)" onClick={toggleMode}>{animation ? 'Animate' : 'Setup'}</button>
          </div>}
          {doc && !animation && <MeshToolbar name={meshKey ?? undefined} kind={meshTarget?.type==='region'||meshTarget?.type==='mesh'?meshTarget.type:undefined}
            editing={meshEdit && meshTarget?.type==='mesh'} mode={meshMode} view={meshView} onView={setMeshView}
            points={meshOutline.length/2} vertices={meshTarget?.type==='mesh'?meshTarget.uvs.length/2:0} selected={selectedMeshVertex}
            onStart={()=>{setTool('select');setPathPaint(null); if(meshTarget?.type==='region') convertMesh(meshSource!.id,meshKey!);else setMeshEdit(true);}}
            onFinish={()=>{if(meshMode==='new'&&!closeMeshOutline())return;setMeshEdit(false);setMeshOutline([]);}} onMode={mode=>{if(mode==='new'&&meshMode==='new'){closeMeshOutline();return;}setMeshMode(mode);setSelectedMeshVertex(null);setMeshOutline([]);}}
            onReset={()=>meshAction(replaceMeshHull)} onGenerate={()=>meshAction(generateMeshVertices)}
            onTrace={()=>{setSelectedMeshVertex(null);setMeshTrace({...DEFAULT_TRACE_OPTIONS});}}
            traceDisabled={meshTarget?.type==='mesh' && meshTarget.vertices.weighted}
            trace={meshTrace && tracePreview ? {options:meshTrace,count:tracePreview.count,note:tracePreview.note,error:tracePreview.error,
              onChange:setMeshTrace,onCancel:()=>setMeshTrace(null),onApply:()=>{if(tracePreview.doc){commitDoc(tracePreview.doc);setMeshTrace(null);setSelectedMeshVertex(null);setMeshMode('modify');}}} : undefined}
            onSplit={()=>{if(meshSource&&meshKey) insertVertex(meshSource.id,meshKey);}}
            onDelete={()=>{if(meshSource&&meshKey) deleteVertex(meshSource.id,meshKey);}}
            onCloseHull={closeMeshOutline} onCancelHull={()=>{setMeshMode('modify');setMeshOutline([]);}} onUndoPoint={()=>setMeshOutline(p=>p.slice(0,-2))}/>}
          {error && !frameExportOpen && <div className="error" role="alert">{error}</div>}
          {notice && !error && <div className="notice" role="status">{notice}
            {exportWarnings.length > 0 && <details className="export-warnings"><summary>Export warnings ({exportWarnings.length})</summary>
              <ul>{exportWarnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul></details>}
          </div>}
          {frameExportOpen && doc && <ExportDialog hasSkinMix={pins.length > 0} doc={doc} name={loaded!.name} format={frameFormat}
            render={{ animationId: exportAnimationId, skinId: exportSkinId, width: frameWidth, height: frameHeight,
              start: frameStart, end: frameEnd, fps: exportFps, transparent: exportTransparent, background: exportBackground }}
            atlas={atlasSettings} onAtlas={settings => { setAtlasSettings(settings); revisionRef.current++; setDirty(true); }} busy={frameExportBusy} progress={frameExportProgress} error={error}
            onFormat={setFrameFormat} onClose={() => setFrameExportOpen(false)}
            onExport={() => void (frameFormat === 'json' ? exportSpine() : exportFrames())}
            onRender={r => {
              const changed = r.animationId !== exportAnimationId || r.fps !== exportFps;
              const chosen = doc.animations.find(a => a.id === r.animationId);
              setExportAnimationId(r.animationId); setExportSkinId(r.skinId); setExportFps(r.fps);
              setFrameWidth(r.width); setFrameHeight(r.height); setFrameStart(changed ? 0 : r.start);
              setFrameEnd(changed && chosen ? Math.ceil(animationDuration(chosen) * r.fps) : r.end);
              setExportTransparent(r.transparent); setExportBackground(r.background);
            }} />}
        </section>
      </main>
        {doc && skin && <div className="right-dock">
          <nav className="panel-rail" aria-label="Right panels">
            <button aria-label="Toggle Tree" title="Tree" className={showTree ? 'active' : ''} onClick={() => setShowTree(v => !v)}>☷</button>
            <button aria-label="Toggle Transform" title="Transform" className={showTransform ? 'active' : ''} onClick={() => setShowTransform(v => !v)}>⤢</button>
          </nav>
          <Sidebar key={openCount} axes={axes} onChangeAxes={setAxes}
          onResizeInspector={(dx, startW) => { const next = Math.max(185, Math.min(540, Math.round((startW ?? 270) + dx))); setInspectorWidth(next); return next; }}
          onResetInspectorWidth={() => setInspectorWidth(null)}
          onResizeScene={(dx, startW) => { const next = Math.max(220, Math.min(540, Math.round((startW ?? 310) + dx))); setSceneWidth(next); return next; }}
          onResetSceneWidth={() => setSceneWidth(null)}
          onMoveConstraint={(kind,name,delta)=>{if(doc&&!animation)commitDoc(moveConstraint(doc,kind,name,delta));}} doc={renderDoc!} skin={renderDoc!.skins.find(candidate => candidate.id === skin.id) ?? skin} previewSkin={renderSkin!} images={loaded!.images} pinnedSkinIds={pins} onChangeSkinPins={changeSkinPins} animations={doc.animations} selected={animId} onSelect={selectAnimation}
          onSelectSkin={selectSkin} onRenameSkin={renameSelectedSkin} onDuplicateSkin={duplicateSelectedSkin} onDeleteSkin={deleteSelectedSkin}
          onDuplicateBone={duplicateBranch} onDeleteBone={deleteBranch} onRenameBone={renameBoneById}
          onRenameSlotById={renameSlotById} onDuplicateSlot={duplicateSelectedSlot} onDeleteSlot={deleteSelectedSlot}
          onRenameAttachmentById={renameAttachmentById} onDeleteAttachment={deleteSlotAttachment}
          renameToken={renameToken} onRequestRename={() => { setShowTree(true); setRenameToken(t => t + 1); }}
          selectedAttachmentKey={selectedAttachment && selectedAttachment.slotId === selectedSlotId ? selectedAttachment.key : null}
          onSelectAttachment={selectAttachment} onToggleAttachmentVisible={toggleAttachmentVisible}
          showTree={showTree} showTransform={showTransform} selectedBoneIds={selectedBoneIds} onToggleBone={toggleBoneSelection} autoKey={autoKey}
          selectedBoneId={selectedBoneId} onSelectBone={chooseBone} bonePicker={bonePicker} onAddIkAt={addIkAt} onChangeBone={editBone} onReparentBone={changeBoneParent}
          onReparentSlot={changeSlotBone} onMoveAttachment={moveAttachment}
          selectedSlotId={selectedSlotId} onSelectSlot={selectSlot} onChangeSlotSetup={editSlotSetup} onChangeRegion={editRegion}
          activeAttachmentKey={activeAttachmentKey} onKeySlotAttachment={keySlotAttachment} onDeleteSlotKey={deleteSlotKey}
          activeSlotColor={activeSlotColor} activeSlotDarkColor={activeSlotDarkColor}
          onChangeSlotColor={changeSlotColor} onToggleSlotDarkColor={toggleSlotDarkColor} onChangeSlotDarkColor={changeSlotDarkColor}
          onKeySlotColor={keySlotColor} onKeySlotTwoColor={keySlotTwoColor}
          onDeleteSlotColorKey={deleteColorKey} onDeleteSlotTwoColorKey={deleteTwoColorKey}
          drawOrder={currentDrawOrder} slotStates={pose?.slots} onMoveSlotOrder={moveSlotOrder} onMoveSlotOrderTo={moveSlotOrderTo} onKeyDrawOrder={keyDrawOrder} onDeleteDrawOrderKey={deleteOrderKey}
          onReplaceSkinImage={() => void replaceSkinImage()}
          meshEdit={meshEdit} selectedMeshVertex={selectedMeshVertex} onSelectMeshVertex={setSelectedMeshVertex} onToggleMeshEdit={() => { setTool('select'); setMeshEdit(v => !v); setPathPaint(null); setSelectedMeshVertex(null); setPlayback(p => ({ ...p, playing: false })); }}
          pathPaint={pathPaint} onPathPaintChange={options => { setPathPaint(options); if (options) setMeshEdit(false); }}
          onConvertMesh={convertMesh} onMoveMeshVertex={editMeshVertex} onMovePathVertex={editPathVertex} onInsertMeshVertex={insertVertex} onDeleteMeshVertex={deleteVertex}
          onAddIk={addIk} onChangeIk={changeIk} onRemoveIk={removeIk} onKeyIk={keyIk} onDeleteIkKey={deleteIkKey}
          onKeyDeform={keyDeform} onEditDeformVertex={editDeformVertex} onDeleteDeformKey={deleteDeformKey}
          onAddParticles={addParticles} onChangeParticles={changeParticles} onRemoveParticles={removeParticles}
          onAddEvent={addEventDef} onChangeEvent={changeEventDef} onRemoveEvent={removeEventDef}
          onKeyEvent={keyEvent} onDeleteEventKey={deleteEventKey}
          onCreateLinkedMesh={createLinkedMesh}
          onBindMesh={bindMesh} onAddInfluence={addInfluence} onChangeInfluence={changeInfluence} onRemoveInfluence={removeInfluence} onMeshWeights={meshWeights}
          onCreateSkin={createSkinVariant} onSetSkinImage={key => void replaceSkinImage(key)}
          onCopySkinAttachment={key => { if (doc && skin && selectedSlotId) editWeight(() => copyAttachmentToSkin(doc, doc.skins[0].id, skin.id, selectedSlotId, key)); }}
          onRemoveSkinAttachment={(skinId, key) => { if (doc && selectedSlotId) editWeight(() => removeAttachment(doc, skinId, selectedSlotId, key)); }}
          onAddTransform={addTransform} onChangeTransform={changeTransform} onRemoveTransform={removeTransform}
          onKeyTransform={keyTransform} onDeleteTransformKey={deleteTransformKey}
          onAddPolygon={createPolygon} onChangePolygonEnd={changePolygonEnd}
          onAddPathSlot={createPathSlot} onEditPath={editPathPoints} onAddPath={addPath} onChangePath={changePath} onRemovePath={removePath}
          onKeyPath={keyPath} onDeletePathKey={deletePathKey}
          selectedCurveKey={selectedCurveKey} onChangeCurve={changeCurve}
          selectedColorCurveKey={selectedColorCurveKey} onChangeColorCurve={changeColorCurve}
          animatedLocal={animatedLocal} time={playback.time} onCreateAnimation={createAnimation}
          onRenameAnimation={renameAnimationById} onDuplicateAnimation={duplicateAnimationById}
          onDeleteAnimation={deleteAnimationById}
          onChangeSkinMembership={commitDoc}
          onKeyBone={keyBone} onPreviewBone={previewBone}
          onSeekKey={time => setPlayback(p => ({ ...p, time, playing: false }))} />
        </div>}

      {doc && animation && (showDopesheet || showGraph) && <section className={`bottom-dock ${timelineCollapsed ? 'collapsed' : ''}`} aria-label="Animation editors" style={{ height: timelineCollapsed ? 32 : dockHeight }}
        onPointerEnter={() => { dockHoverRef.current = true; }} onPointerLeave={() => { dockHoverRef.current = false; }}>
        <div className="timeline-resize" role="separator" aria-label="Resize animation editors" aria-orientation="horizontal"
          aria-valuenow={dockHeight} aria-valuemin={240} aria-valuemax={Math.max(240, window.innerHeight - 220)} tabIndex={0}
          onKeyDown={e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault();
            setDockHeight(h => Math.max(240, Math.min(window.innerHeight - 220, h + (e.key === 'ArrowUp' ? 20 : -20)))); } }}
          onPointerDown={e => { if (e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); dockResize.current = { y: e.clientY, height: dockHeight }; }}
          onPointerMove={e => { const start = dockResize.current; if (start) setDockHeight(Math.max(240, Math.min(window.innerHeight - 220, start.height + start.y - e.clientY))); }}
          onPointerUp={e => { dockResize.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}
          onPointerCancel={() => { dockResize.current = null; }} />
        <button className="timeline-fold" aria-label={timelineCollapsed ? 'Expand animation editors' : 'Collapse animation editors'}
          aria-expanded={!timelineCollapsed} title={timelineCollapsed ? 'Expand Dopesheet / Graph' : 'Collapse Dopesheet / Graph'}
          onClick={() => setTimelineCollapsed(value => !value)}>{timelineCollapsed ? '▴' : '▾'}</button>
        <div className="selecting-panel"><span>Selecting</span>{selectingChips}</div>
        <div className="bottom-tabs" role="tablist" aria-label="Animation editors">
          {showDopesheet && <button role="tab" disabled={!animation} aria-selected={bottomTab === 'dopesheet' || !showGraph} className={bottomTab === 'dopesheet' || !showGraph ? 'active' : ''} onClick={() => setBottomTab('dopesheet')}>Dopesheet</button>}
          {showGraph && <button role="tab" disabled={!animation} aria-selected={bottomTab === 'graph' || !showDopesheet} className={bottomTab === 'graph' || !showDopesheet ? 'active' : ''} onClick={() => setBottomTab('graph')}>Graph</button>}
          <button
            ref={ghostingTriggerRef}
            type="button"
            className="ghosting-trigger"
            aria-pressed={ghosting.enabled}
            title="Toggle and configure onion-skinning ghosts for neighboring frames"
            onClick={() => {
              if (!ghostingPanelOpen) {
                if (!ghosting.enabled) setGhosting(g => ({ ...g, enabled: true }));
                setGhostingPanelOpen(true);
              } else {
                setGhostingPanelOpen(false);
              }
            }}
          >Ghosting</button>
          <span className="bottom-tabs-spacer" />
          {draftDoc && <span className="manual-pose-notice">Unkeyed pose · press K</span>}
          <button aria-label="Key selected bone" title="Key selected transform (K)" disabled={!animation || !selectedBoneId}
            onClick={() => keyBone(tool === 'rotate' ? 'rotate' : tool === 'scale' || tool === 'scaleX' || tool === 'scaleY' ? 'scale' : tool === 'shear' ? 'shear' : 'translate')}>◆ Key</button>
          <label title="Key changes made with viewport tools and transform fields"><input type="checkbox" checked={autoKey} onChange={e => setAutoKey(e.target.checked)} /> Auto Key</label>
        </div>
        {!animation ? <div className="timeline-setup-hint">Setup mode</div>
        : (bottomTab === 'dopesheet' || !showGraph) && showDopesheet ? <Dopesheet key={`${openCount}-${animation.id}`} doc={doc} animation={animation} selectedBoneId={selectedBoneId} selectedSlotId={selectedSlotId}
        time={playback.time} onSeek={time => setPlayback(p => ({ ...p, time, playing: false }))}
        onSelectBone={selectBone} onSelectSlot={selectSlot} selection={timelineSelection} onSelection={selectDopesheetKeys}
        onMoveKeys={moveSelectedTimelineKeys} onRetimeKeys={retimeSelectedTimelineKeys} onCopyKeys={copySelectedGraphKeys} onDeleteKeys={deleteSelectedGraphKeys} onPasteKeys={pasteSelectedGraphKeys}
        canPaste={!!graphClipboard} pasteMode={graphPasteMode} onPasteMode={setGraphPasteMode} />
        : <GraphPanel key={`${openCount}-${animation.id}`} tracks={allGraphTracks} canPaste={!!graphClipboard}
          selection={timelineSelection} onSelection={setTimelineSelection}
          pasteMode={graphPasteMode} onPasteMode={setGraphPasteMode}
          deformVertexCount={graphSkin ? graphDeformVertexCount(doc, graphSkin, selectedSlotId, activeAttachmentKey) : 0}
          deformVertex={graphVertex} onDeformVertex={setGraphVertex} fps={doc.fps} time={playback.time}
          onSeek={time => setPlayback(p => ({ ...p, time, playing: false }))} onChange={changeGraphKey} onCurve={changeGraphCurve} onCurves={changeGraphCurves} onEditKeys={editGraphKeys}
          onCopyKeys={copySelectedGraphKeys} onDeleteKeys={deleteSelectedGraphKeys} onPasteKeys={pasteSelectedGraphKeys}
          onPreviewCurve={edit => { if (edit) changeGraphCurve(edit.track, edit.time, edit.curve, true); else setGestureDoc(null); }}
          onPreviewKeys={changes => { if (changes) editGraphKeys(changes, true); else setGestureDoc(null); }} />}
      </section>}
      {doc && animation && (
        <PlaybackBar
          playback={playback} duration={duration} fps={doc.fps} enabled={animation !== null}
          mixPreviewOpen={mixPreviewOpen} mixTriggerRef={mixPreviewTriggerRef}
          onToggle={togglePlay}
          onReverse={playReverse} onStop={stop}
          onLoop={loop => setPlayback(p => ({ ...p, loop }))}
          onSpeed={speed => setPlayback(p => ({ ...p, speed }))}
          onFrame={frame => setPlayback(p => ({ ...p, time: Math.max(0, Math.round(frame)) / doc.fps, playing: false }))}
          onFps={changeFps}
          onToggleMixPreview={() => setMixPreviewOpen(open => !open)}
        />
      )}
      {mixPreviewOpen && doc && loaded && viewportSkin && renderAnimation && (
        <MixPreview
          key={`${openCount}-${renderAnimation.id}`}
          doc={renderDoc!}
          skin={viewportSkin}
          images={loaded.images}
          from={renderAnimation}
          sourceTime={playback.time}
          onClose={() => {
            setMixPreviewOpen(false);
            const trigger = mixPreviewTriggerRef.current;
            if (trigger?.isConnected) trigger.focus({ preventScroll: true });
          }}
        />
      )}
      {ghostingPanelOpen && doc && animation && (
        <GhostingPanel
          settings={ghosting}
          onChange={setGhosting}
          onClose={() => {
            setGhostingPanelOpen(false);
            const trigger = ghostingTriggerRef.current;
            if (trigger?.isConnected) trigger.focus({ preventScroll: true });
          }}
        />
      )}
      </div>
    </div>
  );
}
