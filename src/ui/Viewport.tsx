import { skinAttachmentSource } from '../core/skin-preview';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { poseAt } from '../core/animation';
import { setupBounds } from '../core/bounds';
import { ghostSamples, type GhostingSettings } from '../core/ghosting';
import type { Animation, SkeletonDoc, Skin } from '../core/model';
import type { RgbaImage } from '../io/image';
import { meshWorldVertices } from '../core/vertices';
import { pathEditorData, pathInfluences, type PathPaintOptions } from '../core/edit-path';
import { posedPaths } from '../core/path-constraint';
import { particleBoneIds } from '../core/particles';
import { editablePolygon, polygonEditorData } from '../core/polygon-attachment';
import { resolveDeformTarget } from '../core/deform-attachment';
import { ownSkinEntry } from '../core/lookup';
import { attachmentGizmoWorld } from '../core/edit-attachments';
import { deformAt } from '../core/deform';
import type { ScaleAxis } from '../core/scale-bone';
import { inverseTransformPoint, transformPoint, type Pose } from '../core/pose';
import { constrainMeshPoint } from '../core/mesh-authoring';
import { setupOf } from '../core/mesh-weight-math';
import { isSlotActive } from '../core/skin-activation';
import { clipTransform, fitBounds, panBy, screenToWorld, worldToScreen, zoomAt, type Camera, type Viewport as ViewSize } from '../render/camera';
import { buildDrawList, type DrawCommand } from '../render/draw-list';
import { attachmentAt } from '../render/attachment-picking';
import type { MeshMode, MeshView } from './MeshToolbar';
import { GlRenderer } from '../render/gl-renderer';
import { boneAt, drawMeshOverlay, drawOverlay, drawPathLines, drawPathOverlay, drawPolygonOverlay, pathAt, type GhostBoneLayer } from '../render/overlay';
import type { Id } from '../core/ids';
import type { FrameStats } from '../shared/api';
import { watchPixelRatio, wheelZoomFactor } from './input';
import { dragGizmo, translationGizmo, type TranslationGizmo } from '../render/gizmo';

const BACKGROUND = [0x3a / 255, 0x3a / 255, 0x3a / 255] as const;
const STATS_WINDOW = 120;
/** The weight brush paints at full strength inside this share of its radius, then fades out to the edge. */
const BRUSH_CORE = 0.5;
const brushFalloff = (distance: number, radius: number) =>
  distance <= radius * BRUSH_CORE ? 1 : Math.max(0, 1 - (distance - radius * BRUSH_CORE) / (radius * (1 - BRUSH_CORE)));

interface Props {
  doc: SkeletonDoc;
  images: ReadonlyMap<string, RgbaImage>;
  skin: Skin;
  animation: Animation | null;
  time: number;
  /** Optional pre-computed pose for (doc, animation, time, skin) to avoid evaluating poseAt twice per frame. */
  pose?: Pose | null;
  showBones: boolean;
  showGrid: boolean;
  showImages: boolean;
  ghosting?: GhostingSettings;
  axes: 'local' | 'parent' | 'world';
  /** Changes whenever the view should fit the skeleton again (new file, Fit button). */
  fitToken: number;
  selectedBoneId: Id | null;
  selectedBoneIds: readonly Id[];
  tool: 'select' | 'create' | 'rotate' | 'scale' | 'scaleX' | 'scaleY' | 'shear';
  onSelectBone(id: Id | null): void;
  /** A bone is being chosen for something else: a click picks it, and nothing is selected or dragged. */
  pick?: { prompt: string; exclude?: readonly Id[]; empty: boolean; repeat?: boolean } | null;
  onPickBone?(id: Id): void;
  onPickEmpty?(world: readonly [number, number]): void;
  onSelectSlot(id: Id): void;
  onToggleBone(id: Id): void;
  onCreateBone(start: readonly [number, number], end: readonly [number, number]): void;
  onDragBone(boneId: Id, wx: number, wy: number): void;
  onPreviewBone(boneId: Id, wx: number, wy: number): void;
  onCancelBonePreview(): void;
  onRotateBone(boneId: Id, start: readonly [number, number], end: readonly [number, number], preview?: boolean): void;
  onScaleBone(boneId: Id, start: readonly [number, number], end: readonly [number, number], axis: ScaleAxis, preview?: boolean): void;
  onShearBone(boneId: Id, start: readonly [number, number], end: readonly [number, number], origin: readonly [number, number]): void;
  selectedSlotId: Id | null;
  selectedAttachmentKey?: string | null;
  onDragAttachment?(skinId: Id, slotId: Id, key: string, wx: number, wy: number, fromWorld?: readonly [number, number], preview?: boolean): void;
  onRotateAttachment?(skinId: Id, slotId: Id, key: string, start: readonly [number, number], end: readonly [number, number], preview?: boolean): void;
  onScaleAttachment?(skinId: Id, slotId: Id, key: string, start: readonly [number, number], end: readonly [number, number], axis: ScaleAxis, preview?: boolean): void;
  meshEdit: boolean;
  meshMode: MeshMode; meshView: MeshView; meshOutline: number[];
  onOutlinePoint(x:number,y:number): void; onCloseOutline(): void;
  onDeleteVertex(vertex:number): void; onConnectVertices(a:number,b:number): void;
  selectedMeshVertex: number | null;
  onSelectMeshVertex(vertex: number | null): void;
  onDragMeshVertex(skinId: Id, key: string, vertex: number, wx: number, wy: number): void;
  onDragPathVertex(skinId: Id, key: string, vertex: number, wx: number, wy: number): void;
  pathPaint: PathPaintOptions | null;
  onPaintPath(skinId: Id, key: string, options: PathPaintOptions, changes: { vertex: number; amount: number }[]): void;
  /** Double-click inside the edited mesh: add an interior vertex at a world point. */
  onAddMeshVertex(skinId: Id, key: string, wx: number, wy: number): void;
  onStats(stats: FrameStats): void;
  onError(message: string): void;
}

export function Viewport({ doc, images, skin, animation, time, pose: precomputedPose, showBones, showGrid, showImages, ghosting, axes, fitToken, selectedBoneId, selectedBoneIds, tool, onSelectBone, onToggleBone, onCreateBone, onDragBone, onPreviewBone, onCancelBonePreview, onRotateBone, onScaleBone, onShearBone,
  selectedSlotId, selectedAttachmentKey = null, onSelectSlot, onDragAttachment, onRotateAttachment, onScaleAttachment, meshEdit, meshMode, meshView, meshOutline, onOutlinePoint, onCloseOutline, onDeleteVertex, onConnectVertices, selectedMeshVertex, onSelectMeshVertex, onDragMeshVertex, onDragPathVertex, pathPaint, onPaintPath, onAddMeshVertex, onStats, onError, pick = null, onPickBone, onPickEmpty }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  /** While a bone is being picked: the bone under the pointer, where its origin is on screen, and the pointer. */
  const [pickHover, setPickHover] = useState<{ id: Id; name: string; ox: number; oy: number; x: number; y: number } | null>(null);
  useEffect(() => { if (!pick) setPickHover(null); }, [pick]);
  const glRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<GlRenderer | null>(null);
  const panRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const gizmoDragRef = useRef<
    | { kind: 'bone'; pointerId: number; boneId: Id; axis: 'x' | 'y' | 'free'; x: number; y: number; gizmo: TranslationGizmo }
    | { kind: 'attachment'; pointerId: number; skinId: Id; slotId: Id; key: string; axis: 'x' | 'y' | 'free'; x: number; y: number; gizmo: TranslationGizmo }
    | null
  >(null);
  const [panning, setPanning] = useState(false);
  const samplesRef = useRef<number[]>([]);
  const drawStartRef = useRef<{ pointerId: number; world: [number, number] } | null>(null);
  const meshDragRef = useRef<{ pointerId: number; kind: 'mesh' | 'path'; skinId: Id; key: string; vertex: number; startX: number; startY: number } | null>(null);
  const boneDragRef = useRef<
    | {
        kind: 'bone'; pointerId: number; boneId: Id; startX: number; startY: number;
        startWorld: [number, number]; originWorld: [number, number]; moved: boolean;
        pendingClick: { boneId: Id | null; slotId: Id | null } | null;
      }
    | {
        kind: 'attachment'; pointerId: number; skinId: Id; slotId: Id; key: string;
        startX: number; startY: number; startWorld: [number, number]; moved: boolean;
        pendingClick: { boneId: Id | null; slotId: Id | null } | null;
      }
    | null
  >(null);
  const rotationDragRef = useRef<
    | {
        kind: 'bone'; pointerId: number; boneId: Id; start: [number, number]; origin: [number, number];
        mode: 'rotate' | 'scale' | 'scaleX' | 'scaleY' | 'shear';
        startX: number; startY: number; moved: boolean; scrubFromCenter: boolean;
        axisX: [number, number]; axisY: [number, number];
        pendingClick: { boneId: Id | null; slotId: Id | null } | null;
      }
    | {
        kind: 'attachment'; pointerId: number; skinId: Id; slotId: Id; key: string;
        start: [number, number]; origin: [number, number];
        mode: 'rotate' | 'scale' | 'scaleX' | 'scaleY';
        startX: number; startY: number; moved: boolean; scrubFromCenter: boolean;
        axisX: [number, number]; axisY: [number, number];
        pendingClick: { boneId: Id | null; slotId: Id | null } | null;
      }
    | null
  >(null);
  const paintRef = useRef<{ pointerId: number; skinId: Id; key: string; options: PathPaintOptions; points: Map<number, number> } | null>(null);
  const [meshPreview, setMeshPreview] = useState<{ vertex: number; wx: number; wy: number } | null>(null);
  const [bonePreview, setBonePreview] = useState<[number, number] | null>(null);
  const [rotationPreview, setRotationPreview] = useState<{ origin: [number, number]; point: [number, number] } | null>(null);
  const [paintCursor, setPaintCursor] = useState<[number, number] | null>(null);
  const [size, setSize] = useState<ViewSize & { dpr: number }>({ width: 1, height: 1, dpr: 1 });
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  useEffect(() => {
    const cancel = () => { if (!gizmoDragRef.current && !boneDragRef.current && !rotationDragRef.current) return;
      gizmoDragRef.current = null; boneDragRef.current = null; rotationDragRef.current = null; setRotationPreview(null); setBonePreview(null); onCancelBonePreview(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') cancel(); };
    window.addEventListener('keydown', key); window.addEventListener('blur', cancel);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('blur', cancel); };
  }, [onCancelBonePreview]);
  const currentPose = useMemo(() => {
    if (precomputedPose) return { pose: precomputedPose, error: null as string | null };
    try { return { pose: poseAt(doc, animation, time, skin), error: null as string | null }; }
    catch (e) { return { pose: null, error: e instanceof Error ? e.message : String(e) }; }
  }, [precomputedPose, doc, animation, time, skin]);
  // The bones of particles would bury the effect they carry: they are not drawn and not picked by a click.
  const quietBones = useMemo(() => {
    const ids = particleBoneIds(doc), quiet = new Set<number>();
    if (ids.size) doc.bones.forEach((bone, index) => { if (ids.has(bone.id)) quiet.add(index); });
    return quiet;
  }, [doc.bones, doc.extras.particles, doc.animations]);
  const selectedBoneIndexSet = useMemo(() => {
    const ids = new Set(selectedBoneIds);
    const indices: number[] = [];
    for (let i = 0; i < doc.bones.length; i++) if (ids.has(doc.bones[i].id)) indices.push(i);
    return indices;
  }, [doc.bones, selectedBoneIds]);
  const resolveAttachmentTarget = (slotId: Id | null, preferredKey: string | null) => {
    if (animation || meshEdit || pathPaint || !slotId || !currentPose.pose) return null;
    const candidateSlot = doc.slots.find(s => s.id === slotId);
    const targetKey = preferredKey ?? candidateSlot?.attachmentName ?? null;
    if (!candidateSlot || !targetKey) return null;
    const source = skinAttachmentSource(doc, skin, candidateSlot.id, targetKey);
    if (!source || (source.id !== skin.id && source.id !== doc.skins[0]?.id)) return null;
    const entry = ownSkinEntry(source, candidateSlot.id, targetKey);
    if (!entry || (entry.attachment.type !== 'region' && entry.attachment.type !== 'mesh')) return null;
    const placed = attachmentGizmoWorld(doc, currentPose.pose, candidateSlot.id, entry.attachment);
    if (!placed) return null;
    return { skinId: source.id, slotId: candidateSlot.id, key: targetKey, attachment: entry.attachment, ...placed };
  };
  const attachmentTarget = useMemo(
    () => resolveAttachmentTarget(selectedSlotId, selectedAttachmentKey),
    [doc, skin, animation, meshEdit, pathPaint, selectedSlotId, selectedAttachmentKey, currentPose.pose],
  );
  const gizmo = useMemo(() => {
    if (tool !== 'select' || meshEdit || pathPaint || !currentPose.pose) return null;
    if (attachmentTarget) {
      return {
        kind: 'attachment' as const,
        skinId: attachmentTarget.skinId,
        slotId: attachmentTarget.slotId,
        key: attachmentTarget.key,
        ...translationGizmo(attachmentTarget.world, attachmentTarget.parent, axes, camera, size),
      };
    }
    if (!selectedBoneId || !showBones) return null;
    const pose = currentPose.pose, index = doc.bones.findIndex(b => b.id === selectedBoneId);
    if (index < 0 || !pose.activeBones[index]) return null;
    const parent = pose.world[doc.bones.findIndex(b => b.id === doc.bones[index].parentId)];
    return { kind: 'bone' as const, ...translationGizmo(pose.world[index], parent, axes, camera, size) };
  }, [doc, currentPose.pose, attachmentTarget, selectedBoneId, tool, meshEdit, pathPaint, showBones, axes, camera, size]);
  const transformGizmo = useMemo(() => {
    if (meshEdit || pathPaint || !['rotate', 'scale', 'scaleX', 'scaleY'].includes(tool) || !currentPose.pose) return null;
    if (attachmentTarget) {
      return {
        kind: 'attachment' as const,
        skinId: attachmentTarget.skinId,
        slotId: attachmentTarget.slotId,
        key: attachmentTarget.key,
        ...translationGizmo(attachmentTarget.world, undefined, 'local', camera, size),
      };
    }
    if (!selectedBoneId) return null;
    const pose = currentPose.pose, index = doc.bones.findIndex(b => b.id === selectedBoneId);
    if (index < 0 || !pose.activeBones[index]) return null;
    return { kind: 'bone' as const, ...translationGizmo(pose.world[index], undefined, 'local', camera, size) };
  }, [doc, currentPose.pose, attachmentTarget, selectedBoneId, tool, meshEdit, pathPaint, camera, size]);
  const slot = doc.slots.find(s => s.id === selectedSlotId);
  const key = slot?.attachmentName;
  let meshInfo: { skinId: Id; key: string; attachment: Extract<Skin['entries'][number]['attachment'], { type: 'mesh' }>; deform?: number[]; weights?: number[] } | null = null;
  let pathInfo: { skinId: Id; key: string; xy: number[]; closed: boolean; polygon?: boolean; world?: boolean; weights?: number[] } | null = null;
  if ((meshEdit || pathPaint) && !animation && slot && key) {
    let setupPose = null;
    try { setupPose = poseAt(doc, null, 0, skin); } catch { /* The draw pass reports invalid poses. */ }
    const source = skinAttachmentSource(doc, skin, slot.id, key);
    if (setupPose && source && (source.id === skin.id || source.id === doc.skins[0]?.id)
      && isSlotActive(doc, setupPose, doc.slots.indexOf(slot))) {
      const entry = ownSkinEntry(source, slot.id, key);
      if (entry?.attachment.type === 'mesh' && (!pathPaint || entry.attachment.vertices.weighted)) {
        const influences = pathPaint && entry.attachment.vertices.weighted ? entry.attachment.vertices.influences : null;
        meshInfo = { skinId: source.id, key, attachment: entry.attachment, weights: influences?.map(item => {
          const sum = item.weights.reduce((total, weight) => total + weight, 0);
          return sum > 0 ? item.boneIds.reduce((total, boneId, i) => total + (boneId === pathPaint?.boneId ? item.weights[i] : 0), 0) / sum : 0;
        }) };
      }
      const path = pathEditorData(doc, slot.id, entry?.attachment, setupPose);
      const polygon = polygonEditorData(doc, slot.id, entry?.attachment, setupPose);
      if (polygon && !pathPaint) pathInfo = { skinId: source.id, key, xy: polygon.xy, closed: true, polygon: true };
      if (path) {
        const influences = pathPaint ? pathInfluences(doc, entry?.attachment) : null;
        const weights = influences?.map(item => {
          const sum = item.weights.reduce((total, weight) => total + weight, 0);
          return sum > 0 ? item.boneIds.reduce((total, boneId, i) => total + (boneId === pathPaint?.boneId ? item.weights[i] : 0), 0) / sum : 0;
        });
        pathInfo = { skinId: source.id, key, ...path, weights };
      }
    }
  }
  if (meshEdit && animation && slot && currentPose.pose) {
    try {
      const posed = currentPose.pose, slotIndex = doc.slots.findIndex(item => item.id === slot.id);
      const active = posed.slots[slotIndex]?.attachmentKey;
      const source = active && skinAttachmentSource(doc, skin, slot.id, active);
      if (active && source && (source.id === skin.id || source.id === doc.skins[0]?.id) && isSlotActive(doc, posed, slotIndex)) {
        const entry = ownSkinEntry(source, slot.id, active);
        const target = resolveDeformTarget(doc, skin, slot.id, active);
        if (entry && target) {
          const { mesh } = target;
          const deform = deformAt(animation, target.skin.name, slot.name, target.key, mesh, time);
          const address = { skinId: target.skin.id, key: target.key };
          if (entry.attachment.type === 'mesh' || entry.attachment.type === 'preserved' && entry.attachment.spineType === 'linkedmesh') {
            meshInfo = { ...address, attachment: mesh, deform };
          } else if (entry.attachment.type === 'preserved') {
            const xy = editablePolygon(entry.attachment);
            if (xy && !mesh.vertices.weighted) {
              pathInfo = { ...address, xy: xy.map((value, i) => value + deform[i]), closed: true, polygon: true };
            } else {
              const bone = posed.world[doc.bones.findIndex(item => item.id === slot.boneId)];
              if (bone) {
                const polygon = entry.attachment.spineType !== 'path';
                pathInfo = { ...address, xy: Array.from(meshWorldVertices(doc, posed, mesh, bone, deform)),
                  polygon, closed: polygon || entry.attachment.raw.closed === true, world: true };
              }
            }
          }
        }
      }
    } catch { /* The draw pass reports invalid poses. */ }
  }

  // One renderer per canvas.
  // The renderer and its textures are set up in layout effects declared before the one that draws, so they are
  // ready when it runs. With passive effects an edit that brought new images (Add PNGs, a skin's folder) was
  // drawn before its textures were uploaded, as "missing image" boxes that stayed until something else redrew.
  useLayoutEffect(() => {
    try {
      rendererRef.current = new GlRenderer(glRef.current!);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
    return () => { rendererRef.current?.dispose(); rendererRef.current = null; };
  }, []);

  // Textures follow the open document.
  useLayoutEffect(() => { rendererRef.current?.setTextures(images); }, [images]);

  // Track the element size and the screen's pixel ratio (which changes when the window moves to another screen).
  useEffect(() => {
    const host = hostRef.current!;
    const update = () => {
      const r = host.getBoundingClientRect();
      setSize({ width: Math.max(1, r.width), height: Math.max(1, r.height), dpr: window.devicePixelRatio || 1 });
    };
    const observer = new ResizeObserver(update);
    observer.observe(host);
    const stopWatching = watchPixelRatio(window, update);
    update();
    return () => { observer.disconnect(); stopWatching(); };
  }, []);

  // Fit when asked (and when the size becomes known for a new document).
  useEffect(() => {
    setCamera(fitBounds(setupBounds(doc, skin), size));
  }, [fitToken, size.width > 1 && size.height > 1]);

  // Draw synchronously before paint so WebGL + 2D overlay land in the same VSync frame as the playhead.
  useLayoutEffect(() => {
    const renderer = rendererRef.current;
    const overlay = overlayRef.current;
    if (!renderer || !overlay) return;
    const start = performance.now();
    try {
      if (currentPose.error || !currentPose.pose) throw new Error(currentPose.error ?? 'Invalid pose.');
      renderer.resize(size.width, size.height, size.dpr);
      const pose = currentPose.pose;
      const isolateSlot = meshEdit && meshView.isolate && selectedSlotId ? selectedSlotId : undefined;
      const ghostCommands: DrawCommand[] = [];
      const ghostBones: GhostBoneLayer[] = [];
      let ghostBoneIds: Set<string> | undefined;
      if (animation && ghosting?.enabled) {
        const samples = ghostSamples(doc, animation, time, ghosting);
        let ghostSlotIds: Set<string> | undefined;
        if (ghosting.selectedOnly && (selectedBoneIds.length > 0 || selectedBoneId || selectedSlotId)) {
          ghostBoneIds = new Set(selectedBoneIds);
          if (selectedBoneId) ghostBoneIds.add(selectedBoneId);
          ghostSlotIds = new Set<string>();
          if (selectedSlotId) {
            ghostSlotIds.add(selectedSlotId);
            const ownerBone = doc.slots.find(s => s.id === selectedSlotId)?.boneId;
            if (ownerBone) ghostBoneIds.add(ownerBone);
          }
          for (const s of doc.slots) if (ghostBoneIds.has(s.boneId)) ghostSlotIds.add(s.id);
        }
        for (const sample of samples) {
          const ghostPose = poseAt(doc, animation, sample.time, skin);
          if (showImages && ghosting.showImages) {
            ghostCommands.push(...buildDrawList(doc, ghostPose, skin, name => renderer.hasTexture(name), isolateSlot,
              { tint: sample.tint, onlySlotIds: ghostSlotIds }));
          }
          if (showBones && ghosting.showBones) {
            ghostBones.push({ pose: ghostPose, color: sample.boneColor, alpha: sample.alpha });
          }
        }
      }
      const commands = showImages ? buildDrawList(doc, pose, skin, name => renderer.hasTexture(name), isolateSlot) : [];
      renderer.render(ghostCommands.length ? [...ghostCommands, ...commands] : commands, clipTransform(camera, size), BACKGROUND);
      const targetOverlayW = Math.round(size.width * size.dpr);
      const targetOverlayH = Math.round(size.height * size.dpr);
      if (overlay.width !== targetOverlayW || overlay.height !== targetOverlayH) {
        overlay.width = targetOverlayW;
        overlay.height = targetOverlayH;
      }
      const ctx = overlay.getContext('2d')!;
      ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
      ctx.clearRect(0, 0, size.width, size.height);
      if(meshEdit && meshView.dim) {ctx.fillStyle='#0007';ctx.fillRect(0,0,size.width,size.height);}
      if (selectedSlotId && showImages && !meshEdit && !pathPaint) {
        const selected = buildDrawList(doc, pose, skin, name => renderer.hasTexture(name), selectedSlotId);
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const command of selected) for (let i = 0; i < command.vertices.length; i += 8) {
          const [x, y] = worldToScreen(camera, size, command.vertices[i], command.vertices[i + 1]);
          minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
        }
        if (Number.isFinite(minX)) {
          ctx.save(); ctx.strokeStyle = '#76caff'; ctx.lineWidth = 1.5;
          ctx.strokeRect(minX, minY, maxX - minX, maxY - minY); ctx.restore();
        }
      }
      drawOverlay(ctx, doc, pose, camera, size, { showBones: showBones && (!meshEdit || !!animation || (!!pathInfo && !pathInfo.polygon)), showGrid, selectedBone: doc.bones.findIndex(b => b.id === selectedBoneId),
        selectedBones: selectedBoneIndexSet, quietBones,
        ghosts: ghostBones, ghostBoneIds });
      // A path that is open for editing is drawn below, with its points.
      if (showBones && !meshEdit) drawPathLines(ctx, posedPaths(doc, pose, skin).filter(path => !pathInfo || path.slotId !== selectedSlotId), camera, size, selectedSlotId);
      if (meshInfo && slot) {
        const bone = pose.world[doc.bones.findIndex(b => b.id === slot.boneId)];
        if (bone) {
          const world = meshWorldVertices(doc, pose, meshInfo.attachment, bone, meshInfo.deform);
          if (meshPreview && meshPreview.vertex * 2 + 1 < world.length) {
            world[meshPreview.vertex * 2] = meshPreview.wx;
            world[meshPreview.vertex * 2 + 1] = meshPreview.wy;
          }
          if(meshMode!=='new'||animation) drawMeshOverlay(ctx, world, meshView.triangles ? meshInfo.attachment.triangles : [], camera, size, selectedMeshVertex, meshInfo.weights, meshInfo.attachment.hull);
          if(!animation && meshMode==='new') {
            ctx.strokeStyle='#72d9ec'; ctx.fillStyle='#72d9ec'; ctx.lineWidth=2; ctx.beginPath();
            for(let i=0;i<meshOutline.length;i+=2) {const p=worldToScreen(camera,size,meshOutline[i],meshOutline[i+1]); if(i===0)ctx.moveTo(...p);else ctx.lineTo(...p);}
            if(meshOutline.length>=6) {ctx.save();ctx.setLineDash([5,4]);const first=worldToScreen(camera,size,meshOutline[0],meshOutline[1]);ctx.lineTo(...first);ctx.stroke();ctx.restore();} else ctx.stroke();
            for(let i=0;i<meshOutline.length;i+=2) {const p=worldToScreen(camera,size,meshOutline[i],meshOutline[i+1]);ctx.beginPath();ctx.arc(...p,i===0?6:4,0,Math.PI*2);ctx.fill();}
          }
          if(meshInfo.attachment.edges && meshMode!=='new') {
            ctx.strokeStyle='#ff944d';ctx.lineWidth=2;
            const edges=meshInfo.attachment.edges;
            for(let i=0;i<edges.length;i+=2) {const a=edges[i],b=edges[i+1];if(a>=world.length||b>=world.length)continue;ctx.beginPath();ctx.moveTo(...worldToScreen(camera,size,world[a],world[a+1]));ctx.lineTo(...worldToScreen(camera,size,world[b],world[b+1]));ctx.stroke();}
          }
        }
      }
      if (pathInfo && slot) {
        const bone = pose.world[doc.bones.findIndex(b => b.id === slot.boneId)];
        if (bone) {
          const world = Float64Array.from(pathInfo.xy);
          for (let i = 0; !pathInfo.world && i + 1 < world.length; i += 2) {
            const [x, y] = transformPoint(bone, world[i], world[i + 1]); world[i] = x; world[i + 1] = y;
          }
          if (meshPreview && meshPreview.vertex * 2 + 1 < world.length) {
            world[meshPreview.vertex * 2] = meshPreview.wx; world[meshPreview.vertex * 2 + 1] = meshPreview.wy;
          }
          if (pathInfo.polygon) drawPolygonOverlay(ctx, world, camera, size, selectedMeshVertex);
          else drawPathOverlay(ctx, world, pathInfo.closed, camera, size, selectedMeshVertex, pathInfo.weights);
        }
      }
      if (bonePreview) {
        const [sx, sy] = worldToScreen(camera, size, bonePreview[0], bonePreview[1]);
        ctx.beginPath(); ctx.arc(sx, sy, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#4fc3f7'; ctx.fill();
      }
      if (rotationPreview) {
        const a = worldToScreen(camera, size, ...rotationPreview.origin), b = worldToScreen(camera, size, ...rotationPreview.point);
        ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.strokeStyle = '#f7c560'; ctx.lineWidth = 2; ctx.stroke();
      }
      if (pathPaint && (pathInfo || meshInfo) && paintCursor) {
        ctx.beginPath(); ctx.arc(paintCursor[0], paintCursor[1], pathPaint.radius, 0, Math.PI * 2);
        ctx.strokeStyle = pathPaint.mode === 'add' ? '#ffce69' : '#ff7c8d'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.beginPath(); ctx.arc(paintCursor[0], paintCursor[1], pathPaint.radius * BRUSH_CORE, 0, Math.PI * 2);
        ctx.setLineDash([3, 3]); ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
      }
    } catch (e) {
      // Data the loader accepted but that cannot be posed or drawn: say so and keep the app usable.
      onError(`Cannot draw ${animation ? `'${animation.name}'` : 'the setup pose'}: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    const samples = samplesRef.current;
    samples.push(performance.now() - start);
    if (samples.length > STATS_WINDOW) samples.shift();
    onStats({
      frames: samples.length,
      avgMs: samples.reduce((a, b) => a + b, 0) / samples.length,
      maxMs: Math.max(...samples),
    });
  }, [doc, images, skin, animation, time, currentPose, camera, size, showBones, showGrid, showImages, ghosting, axes, selectedBoneId, selectedBoneIds, selectedBoneIndexSet,
    selectedSlotId, meshEdit, meshMode, meshView, meshOutline, selectedMeshVertex, meshPreview, bonePreview, rotationPreview, pathPaint, paintCursor]);

  // Wheel or trackpad pinch zooms around the cursor; middle drag, right drag or Alt+left drag pans.
  const onWheel = (e: React.WheelEvent) => {
    const r = hostRef.current!.getBoundingClientRect();
    setCamera(c => zoomAt(c, size, e.clientX - r.left, e.clientY - r.top, wheelZoomFactor(e)));
  };
  const paintAt = (x: number, y: number) => {
    const stroke = paintRef.current;
    if (!stroke || !slot) return;
    const pose = poseAt(doc, null, 0, skin), bone = pose.world[doc.bones.findIndex(item => item.id === slot.boneId)];
    if (!bone) return;
    const brush = (i: number, wx: number, wy: number) => {
      const [sx, sy] = worldToScreen(camera, size, wx, wy), distance = Math.hypot(sx - x, sy - y);
      if (distance >= stroke.options.radius) return;
      stroke.points.set(i, Math.max(stroke.points.get(i) ?? 0, stroke.options.strength * brushFalloff(distance, stroke.options.radius)));
    };
    if (meshInfo) {
      const world = meshWorldVertices(doc, pose, meshInfo.attachment, bone);
      for (let i = 0; i + 1 < world.length; i += 2) brush(i / 2, world[i], world[i + 1]);
      return;
    }
    if (!pathInfo) return;
    const count = pathInfo.xy.length / 2;
    for (let i = pathInfo.closed ? 0 : 1; i < (pathInfo.closed ? count : count - 1); i++) {
      const [wx, wy] = transformPoint(bone, pathInfo.xy[i * 2], pathInfo.xy[i * 2 + 1]);
      const [sx, sy] = worldToScreen(camera, size, wx, wy), distance = Math.hypot(sx - x, sy - y);
      if (distance >= stroke.options.radius) continue;
      const amount = stroke.options.strength * brushFalloff(distance, stroke.options.radius);
      stroke.points.set(i, Math.max(stroke.points.get(i) ?? 0, amount));
    }
  };
  /** The bone under a pointer position, also when bones are drawn small or under images. */
  const pickAt = (clientX: number, clientY: number) => {
    const r = hostRef.current!.getBoundingClientRect(), x = clientX - r.left, y = clientY - r.top;
    try {
      const pose = poseAt(doc, animation, time, skin), index = boneAt(doc, pose, camera, size, x, y, undefined, quietBones);
      if (index === null) return { x, y, hit: null };
      const [ox, oy] = worldToScreen(camera, size, pose.world[index].worldX, pose.world[index].worldY);
      return { x, y, hit: { id: doc.bones[index].id, name: doc.bones[index].name, ox, oy } };
    } catch { return { x, y, hit: null }; }
  };
  /** The slot under a point: a path line first, because it is thin, then the frontmost image. */
  const slotAt = (pose: Pose, x: number, y: number): Id | null => (showBones ? pathAt(posedPaths(doc, pose, skin), camera, size, x, y) : null)
    ?? (showImages ? attachmentAt(doc, pose, skin, images, ...screenToWorld(camera, size, x, y)) : null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey)) {
      e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
      panRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY }; setPanning(true); return;
    }
    if (pick) {
      if (e.button !== 0) return;
      e.preventDefault();
      const { x, y, hit } = pickAt(e.clientX, e.clientY);
      if (hit) { if (!pick.exclude?.includes(hit.id)) onPickBone?.(hit.id); }
      else if (pick.empty) onPickEmpty?.(screenToWorld(camera, size, x, y));
      return;
    }
    if (e.button === 0 && !e.altKey) {
      const r = hostRef.current!.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if(meshEdit && !animation && meshInfo && meshMode==='new') {
        if(meshOutline.length>=6) {const p=worldToScreen(camera,size,meshOutline[0],meshOutline[1]);if(Math.hypot(x-p[0],y-p[1])<=16){onCloseOutline();return;}}
        onOutlinePoint(...screenToWorld(camera,size,x,y)); return;
      }
      if (tool === 'rotate' || tool === 'scale' || tool === 'scaleX' || tool === 'scaleY' || tool === 'shear') {
        try {
          const pose = poseAt(doc, animation, time, skin);
          const worldPt = screenToWorld(camera, size, x, y);
          const hitBoneIdx = showBones ? boneAt(doc, pose, camera, size, x, y, undefined, quietBones) : null;
          if (e.ctrlKey || e.metaKey || e.shiftKey) {
            e.preventDefault();
            if (hitBoneIdx !== null) onToggleBone(doc.bones[hitBoneIdx].id);
            return;
          }
          const hitSlotId = slotAt(pose, x, y);
          const pendingClick = { boneId: hitBoneIdx !== null ? doc.bones[hitBoneIdx].id : null, slotId: hitSlotId };
          const unitAxis = (ax: number, ay: number, fb: [number, number]): [number, number] => {
            const len = Math.hypot(ax, ay);
            return len > 1e-8 ? [ax / len, ay / len] : fb;
          };
          const needsCenterScrub = (wx: number, wy: number, sx: number, sy: number, axisX: [number, number], axisY: [number, number]) => {
            if (Math.hypot(x - sx, y - sy) < 12) return true;
            if (tool === 'scaleX') {
              const proj = Math.abs((worldPt[0] - wx) * axisX[0] + (worldPt[1] - wy) * axisX[1]) * camera.zoom;
              return proj < 12;
            }
            if (tool === 'scaleY') {
              const proj = Math.abs((worldPt[0] - wx) * axisY[0] + (worldPt[1] - wy) * axisY[1]) * camera.zoom;
              return proj < 12;
            }
            return false;
          };
          if (attachmentTarget && tool !== 'shear') {
            const [sx, sy] = worldToScreen(camera, size, attachmentTarget.world.worldX, attachmentTarget.world.worldY);
            const worldOrigin: [number, number] = [attachmentTarget.world.worldX, attachmentTarget.world.worldY];
            const axisX = unitAxis(attachmentTarget.world.a, attachmentTarget.world.c, [1, 0]);
            const axisY = unitAxis(attachmentTarget.world.b, attachmentTarget.world.d, [0, 1]);
            const scrubFromCenter = needsCenterScrub(worldOrigin[0], worldOrigin[1], sx, sy, axisX, axisY);
            e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
            rotationDragRef.current = {
              kind: 'attachment', pointerId: e.pointerId,
              skinId: attachmentTarget.skinId, slotId: attachmentTarget.slotId, key: attachmentTarget.key,
              start: worldPt, origin: worldOrigin, mode: tool,
              startX: x, startY: y, moved: false, scrubFromCenter, axisX, axisY, pendingClick,
            };
            return;
          }
          const index = doc.bones.findIndex(b => b.id === selectedBoneId);
          if (index < 0) {
            if (pendingClick.boneId) onSelectBone(pendingClick.boneId);
            else if (pendingClick.slotId) onSelectSlot(pendingClick.slotId);
            else onError('Select a bone first.');
            return;
          }
          const origin = pose.world[index];
          if (!pose.activeBones[index]) { onError('This bone is inactive in the selected skin.'); return; }
          const [sx, sy] = worldToScreen(camera, size, origin.worldX, origin.worldY);
          const worldOrigin: [number, number] = [origin.worldX, origin.worldY];
          const axisX = unitAxis(origin.a, origin.c, [1, 0]);
          const axisY = unitAxis(origin.b, origin.d, [0, 1]);
          const scrubFromCenter = needsCenterScrub(worldOrigin[0], worldOrigin[1], sx, sy, axisX, axisY);
          e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
          rotationDragRef.current = {
            kind: 'bone', pointerId: e.pointerId, boneId: doc.bones[index].id,
            start: worldPt, origin: worldOrigin, mode: tool,
            startX: x, startY: y, moved: false, scrubFromCenter, axisX, axisY, pendingClick,
          };
        } catch (err) { onError(err instanceof Error ? err.message : String(err)); }
        return;
      }
      const paintTarget = meshInfo ?? pathInfo;
      if (pathPaint && paintTarget && slot) {
        e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
        paintRef.current = { pointerId: e.pointerId, skinId: paintTarget.skinId, key: paintTarget.key,
          options: { ...pathPaint }, points: new Map() };
        setPaintCursor([x, y]);
        try {
          paintAt(x, y);
          const nearest = [...paintRef.current.points].sort((a, b) => b[1] - a[1])[0];
          if (nearest) onSelectMeshVertex(nearest[0]);
        } catch (err) { paintRef.current = null; onError(err instanceof Error ? err.message : String(err)); }
        return;
      }
      if (pathInfo && slot) {
        const pose = poseAt(doc, animation, time, skin);
        const bone = pose.world[doc.bones.findIndex(b => b.id === slot.boneId)];
        if (bone) {
          let hit: number | null = null, closest = 9;
          const count = pathInfo.xy.length / 2;
          for (let i = pathInfo.closed ? 0 : 1; i < (pathInfo.closed ? count : count - 1); i++) {
            const [wx, wy] = pathInfo.world ? [pathInfo.xy[i * 2], pathInfo.xy[i * 2 + 1]]
              : transformPoint(bone, pathInfo.xy[i * 2], pathInfo.xy[i * 2 + 1]);
            const [sx, sy] = worldToScreen(camera, size, wx, wy);
            const distance = Math.hypot(sx - x, sy - y);
            if (distance <= closest) { closest = distance; hit = i; }
          }
          onSelectMeshVertex(hit);
          if (hit !== null) {
            e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
            meshDragRef.current = { pointerId: e.pointerId, kind: 'path', skinId: pathInfo.skinId, key: pathInfo.key,
              vertex: hit, startX: x, startY: y };
          }
          return;
        }
      }
      if (meshInfo && slot) {
        const pose = poseAt(doc, animation, time, skin);
        const bone = pose.world[doc.bones.findIndex(b => b.id === slot.boneId)];
        if (bone) {
          const world = meshWorldVertices(doc, pose, meshInfo.attachment, bone, meshInfo.deform);
          let hit: number | null = null;
          for (let i = 0; i < world.length; i += 2) {
            const [sx, sy] = worldToScreen(camera, size, world[i], world[i + 1]);
            if (Math.hypot(sx - x, sy - y) <= 9) hit = i / 2;
          }
          if(!animation && meshMode==='delete') {if(hit!==null)onDeleteVertex(hit);return;}
          if(!animation && meshMode==='create') {
            if(hit!==null) { onSelectMeshVertex(hit); return; }
            // Screen-space snapping makes thin edges clickable at any zoom, including from just outside the hull.
            let nearest=8, point=screenToWorld(camera,size,x,y);
            const triangles=meshInfo.attachment.triangles;
            for(let t=0;t<triangles.length;t+=3) for(let edge=0;edge<3;edge++) {
              const a=triangles[t+edge]*2,b=triangles[t+(edge+1)%3]*2;
              const [ax,ay]=worldToScreen(camera,size,world[a],world[a+1]);
              const [bx,by]=worldToScreen(camera,size,world[b],world[b+1]);
              const dx=bx-ax,dy=by-ay,length=dx*dx+dy*dy;
              if(length<1e-8) continue;
              const u=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/length));
              const distance=Math.hypot(x-ax-u*dx,y-ay-u*dy);
              if(distance<nearest) {nearest=distance;point=[world[a]+u*(world[b]-world[a]),world[a+1]+u*(world[b+1]-world[a+1])];}
            }
            onAddMeshVertex(meshInfo.skinId,meshInfo.key,...point);return;
          }
          if(!animation && meshMode==='connect') {if(hit!==null&&selectedMeshVertex!==null&&hit!==selectedMeshVertex)onConnectVertices(selectedMeshVertex,hit);else onSelectMeshVertex(hit);return;}
          onSelectMeshVertex(hit);
          if (hit !== null) {
            e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
            meshDragRef.current = { pointerId: e.pointerId, kind: 'mesh', skinId: meshInfo.skinId, key: meshInfo.key,
              vertex: hit, startX: x, startY: y };
          }
          return;
        }
      }
      if (tool === 'create' && !animation) {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drawStartRef.current = { pointerId: e.pointerId, world: screenToWorld(camera, size, x, y) };
      } else {
        try {
          const pose = poseAt(doc, animation, time, skin);
          const worldPt = screenToWorld(camera, size, x, y);
          const hit = slotAt(pose, x, y);
          const index = showBones ? boneAt(doc, pose, camera, size, x, y, undefined, quietBones) : null;
          if (e.ctrlKey || e.metaKey || e.shiftKey) {
            if (index !== null) onToggleBone(doc.bones[index].id);
            return;
          }
          const pendingClick = { boneId: index !== null ? doc.bones[index].id : null, slotId: hit };
          // Spine-style free drag: when a Setup image/slot is selected, dragging from anywhere on the canvas moves it;
          // clicking without dragging selects whatever bone/image (or empty space) is under the cursor.
          if (!animation && attachmentTarget) {
            e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
            boneDragRef.current = {
              kind: 'attachment', pointerId: e.pointerId,
              skinId: attachmentTarget.skinId, slotId: attachmentTarget.slotId, key: attachmentTarget.key,
              startX: x, startY: y, startWorld: worldPt, moved: false, pendingClick,
            };
            return;
          }
          // When a bone is selected, dragging from anywhere on the canvas translates it by the drag delta.
          const selIndex = selectedBoneId ? doc.bones.findIndex(b => b.id === selectedBoneId) : -1;
          if (selIndex >= 0 && pose.activeBones[selIndex]) {
            // Grabbing another bone's joint origin directly switches selection & drags that bone immediately.
            if (index !== null && index !== selIndex) {
              const hitOrigin = pose.world[index];
              const [hsx, hsy] = worldToScreen(camera, size, hitOrigin.worldX, hitOrigin.worldY);
              if (Math.hypot(hsx - x, hsy - y) <= 9) {
                onSelectBone(doc.bones[index].id);
                e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
                boneDragRef.current = {
                  kind: 'bone', pointerId: e.pointerId, boneId: doc.bones[index].id,
                  startX: x, startY: y, startWorld: worldPt,
                  originWorld: [hitOrigin.worldX, hitOrigin.worldY], moved: false, pendingClick: null,
                };
                return;
              }
            }
            const selOrigin = pose.world[selIndex];
            e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
            boneDragRef.current = {
              kind: 'bone', pointerId: e.pointerId, boneId: doc.bones[selIndex].id,
              startX: x, startY: y, startWorld: worldPt,
              originWorld: [selOrigin.worldX, selOrigin.worldY], moved: false, pendingClick,
            };
            return;
          }
          // Nothing currently selected: select the clicked bone or slot (and allow immediate drag).
          if (index === null && hit !== null) {
            onSelectSlot(hit);
            if (!animation) {
              const target = resolveAttachmentTarget(hit, null);
              if (target) {
                e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
                boneDragRef.current = {
                  kind: 'attachment', pointerId: e.pointerId,
                  skinId: target.skinId, slotId: target.slotId, key: target.key,
                  startX: x, startY: y, startWorld: worldPt, moved: false, pendingClick: null,
                };
              }
            }
            return;
          }
          onSelectBone(index === null ? null : doc.bones[index].id);
          if (index !== null) {
            const origin = pose.world[index];
            e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
            boneDragRef.current = {
              kind: 'bone', pointerId: e.pointerId, boneId: doc.bones[index].id,
              startX: x, startY: y, startWorld: worldPt,
              originWorld: [origin.worldX, origin.worldY], moved: false, pendingClick: null,
            };
          }
        } catch (err) { onError(err instanceof Error ? err.message : String(err)); }
      }
      return;
    }

  };

  const resolveTransformDragPoints = (
    rotation: NonNullable<typeof rotationDragRef.current>,
    x: number, y: number,
  ): { start: [number, number]; end: [number, number] } => {
    if (!rotation.scrubFromCenter) {
      return { start: rotation.start, end: screenToWorld(camera, size, x, y) };
    }
    const dx = x - rotation.startX, dy = y - rotation.startY;
    const [ox, oy] = rotation.origin;
    if (rotation.mode === 'rotate' || rotation.mode === 'shear') {
      const rad = -dx * 0.015;
      return { start: [ox + 100, oy], end: [ox + 100 * Math.cos(rad), oy + 100 * Math.sin(rad)] };
    }
    if (rotation.mode === 'scaleX') {
      const factor = 1 + dx / 120;
      const [ax, ay] = rotation.axisX;
      return { start: [ox + ax * 100, oy + ay * 100], end: [ox + ax * 100 * factor, oy + ay * 100 * factor] };
    }
    if (rotation.mode === 'scaleY') {
      const factor = 1 - dy / 120;
      const [bx, by] = rotation.axisY;
      return { start: [ox + bx * 100, oy + by * 100], end: [ox + bx * 100 * factor, oy + by * 100 * factor] };
    }
    const factor = Math.max(0.05, 1 + (dx - dy) / 140);
    return { start: [ox + 100, oy], end: [ox + 100 * factor, oy] };
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (panRef.current?.pointerId === e.pointerId) {
      panRef.current = null; setPanning(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      return;
    }
    const gizmoDrag = gizmoDragRef.current;
    if (gizmoDrag?.pointerId === e.pointerId) {
      gizmoDragRef.current = null; setBonePreview(null); onCancelBonePreview();
      const dx = e.clientX - gizmoDrag.x, dy = e.clientY - gizmoDrag.y;
      if (Math.hypot(dx, dy) > 1) {
        const point = dragGizmo(gizmoDrag.gizmo, gizmoDrag.axis, dx, dy, camera.zoom);
        if (gizmoDrag.kind === 'attachment') {
          onDragAttachment?.(gizmoDrag.skinId, gizmoDrag.slotId, gizmoDrag.key, point[0], point[1], gizmoDrag.gizmo.origin, false);
        } else {
          onDragBone(gizmoDrag.boneId, ...point);
        }
      }
      return;
    }
    const rotation = rotationDragRef.current;
    if (rotation?.pointerId === e.pointerId) {
      rotationDragRef.current = null; setRotationPreview(null); onCancelBonePreview();
      const r = hostRef.current!.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (rotation.moved || Math.hypot(x - rotation.startX, y - rotation.startY) > 3) {
        const { start, end } = resolveTransformDragPoints(rotation, x, y);
        if (rotation.kind === 'attachment') {
          if (rotation.mode === 'rotate') onRotateAttachment?.(rotation.skinId, rotation.slotId, rotation.key, start, end, false);
          else onScaleAttachment?.(rotation.skinId, rotation.slotId, rotation.key, start, end, rotation.mode === 'scaleX' ? 'x' : rotation.mode === 'scaleY' ? 'y' : 'uniform', false);
        } else {
          if (rotation.mode === 'rotate') onRotateBone(rotation.boneId, start, end);
          else if (rotation.mode === 'shear') onShearBone(rotation.boneId, start, end, rotation.origin);
          else onScaleBone(rotation.boneId, start, end, rotation.mode === 'scaleX' ? 'x' : rotation.mode === 'scaleY' ? 'y' : 'uniform');
        }
      } else if (rotation.pendingClick) {
        if (rotation.pendingClick.boneId) onSelectBone(rotation.pendingClick.boneId);
        else if (rotation.pendingClick.slotId) onSelectSlot(rotation.pendingClick.slotId);
      }
      return;
    }
    const stroke = paintRef.current;
    if (stroke && stroke.pointerId === e.pointerId) {
      const r = hostRef.current!.getBoundingClientRect();
      try {
        paintAt(e.clientX - r.left, e.clientY - r.top);
        const changes = [...stroke.points].map(([vertex, amount]) => ({ vertex, amount }));
        if (changes.length) onPaintPath(stroke.skinId, stroke.key, stroke.options, changes);
      } catch (err) { onError(err instanceof Error ? err.message : String(err)); }
      paintRef.current = null;
      return;
    }
    const drag = meshDragRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      meshDragRef.current = null;
      setMeshPreview(null);
      const r = hostRef.current!.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (Math.hypot(x - drag.startX, y - drag.startY) > 1) {
        const [wx, wy] = screenToWorld(camera, size, x, y);
        if (drag.kind === 'path') onDragPathVertex(drag.skinId, drag.key, drag.vertex, wx, wy);
        else onDragMeshVertex(drag.skinId, drag.key, drag.vertex, wx, wy);
      }
      return;
    }
    const boneDrag = boneDragRef.current;
    if (boneDrag && boneDrag.pointerId === e.pointerId) {
      boneDragRef.current = null;
      setBonePreview(null); onCancelBonePreview();
      const r = hostRef.current!.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (boneDrag.moved || Math.hypot(x - boneDrag.startX, y - boneDrag.startY) > 3) {
        const [wx, wy] = screenToWorld(camera, size, x, y);
        if (boneDrag.kind === 'attachment') {
          onDragAttachment?.(boneDrag.skinId, boneDrag.slotId, boneDrag.key, wx, wy, boneDrag.startWorld, false);
        } else {
          const tx = boneDrag.originWorld[0] + (wx - boneDrag.startWorld[0]);
          const ty = boneDrag.originWorld[1] + (wy - boneDrag.startWorld[1]);
          onDragBone(boneDrag.boneId, tx, ty);
        }
      } else if (boneDrag.pendingClick) {
        if (boneDrag.pendingClick.boneId) onSelectBone(boneDrag.pendingClick.boneId);
        else if (boneDrag.pendingClick.slotId) onSelectSlot(boneDrag.pendingClick.slotId);
        else onSelectBone(null);
      }
      return;
    }
    const start = drawStartRef.current;
    if (!start || start.pointerId !== e.pointerId) return;
    drawStartRef.current = null;
    const r = hostRef.current!.getBoundingClientRect();
    onCreateBone(start.world, screenToWorld(camera, size, e.clientX - r.left, e.clientY - r.top));
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const pan = panRef.current;
    if (pan?.pointerId === e.pointerId) {
      setCamera(current => panBy(current, e.clientX - pan.x, e.clientY - pan.y));
      panRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY }; return;
    }
    if (pick) {
      const { x, y, hit } = pickAt(e.clientX, e.clientY);
      setPickHover(current => hit ? { ...hit, x, y } : current === null ? current : null);
      return;
    }
    const gizmoDrag = gizmoDragRef.current;
    if (gizmoDrag?.pointerId === e.pointerId) {
      const point = dragGizmo(gizmoDrag.gizmo, gizmoDrag.axis, e.clientX - gizmoDrag.x, e.clientY - gizmoDrag.y, camera.zoom);
      setBonePreview(point);
      if (gizmoDrag.kind === 'attachment') {
        onDragAttachment?.(gizmoDrag.skinId, gizmoDrag.slotId, gizmoDrag.key, point[0], point[1], gizmoDrag.gizmo.origin, true);
      } else {
        onPreviewBone(gizmoDrag.boneId, ...point);
      }
      return;
    }
    const rotation = rotationDragRef.current;
    if (rotation?.pointerId === e.pointerId) {
      const r = hostRef.current!.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (!rotation.moved && Math.hypot(x - rotation.startX, y - rotation.startY) <= 3) return;
      rotation.moved = true;
      const { start, end } = resolveTransformDragPoints(rotation, x, y);
      setRotationPreview({ origin: rotation.origin, point: end });
      if (rotation.kind === 'attachment') {
        if (rotation.mode === 'rotate') onRotateAttachment?.(rotation.skinId, rotation.slotId, rotation.key, start, end, true);
        else onScaleAttachment?.(rotation.skinId, rotation.slotId, rotation.key, start, end, rotation.mode === 'scaleX' ? 'x' : rotation.mode === 'scaleY' ? 'y' : 'uniform', true);
      } else {
        if (rotation.mode === 'rotate') onRotateBone(rotation.boneId, start, end, true);
        else if (rotation.mode !== 'shear') onScaleBone(rotation.boneId, start, end, rotation.mode === 'scaleX' ? 'x' : rotation.mode === 'scaleY' ? 'y' : 'uniform', true);
      }
      return;
    }
    if (pathPaint && (pathInfo || meshInfo)) {
      const r = hostRef.current!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      setPaintCursor([x, y]);
      if (paintRef.current?.pointerId === e.pointerId) {
        try { paintAt(x, y); } catch (err) { paintRef.current = null; onError(err instanceof Error ? err.message : String(err)); }
        return;
      }
    }
    const boneDrag = boneDragRef.current;
    if (boneDrag && boneDrag.pointerId === e.pointerId) {
      const r = hostRef.current!.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (!boneDrag.moved && Math.hypot(x - boneDrag.startX, y - boneDrag.startY) <= 3) return;
      boneDrag.moved = true;
      const point = screenToWorld(camera, size, x, y);
      if (boneDrag.kind === 'attachment') {
        onDragAttachment?.(boneDrag.skinId, boneDrag.slotId, boneDrag.key, point[0], point[1], boneDrag.startWorld, true);
      } else {
        const target: [number, number] = [
          boneDrag.originWorld[0] + (point[0] - boneDrag.startWorld[0]),
          boneDrag.originWorld[1] + (point[1] - boneDrag.startWorld[1]),
        ];
        setBonePreview(target); onPreviewBone(boneDrag.boneId, ...target);
      }
      return;
    }
    const drag = meshDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const r = hostRef.current!.getBoundingClientRect();
    let [wx, wy] = screenToWorld(camera, size, e.clientX - r.left, e.clientY - r.top);
    if (drag.kind === 'mesh' && !animation && slot && meshInfo && !meshInfo.attachment.vertices.weighted) {
      try {
        const {slotBone}=setupOf(doc,slot.id,skin);
        const local=inverseTransformPoint(slotBone,wx,wy);
        const {xy}=constrainMeshPoint(doc,drag.skinId,slot.id,drag.key,local[0],local[1]);
        [wx,wy]=transformPoint(slotBone,xy[0],xy[1]);
      } catch { return; } // Keep the last valid preview if the source mapping is degenerate.
    }
    setMeshPreview({ vertex: drag.vertex, wx, wy });
  };

  return (
    <div className={`viewport ${panning ? 'panning' : ''}${pick ? ' picking' : ''}`} ref={hostRef} onWheel={onWheel} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={onPointerUp} onPointerLeave={() => { if (!paintRef.current) setPaintCursor(null); setPickHover(null); }}
      onAuxClick={e => e.preventDefault()}
      onDoubleClick={e => { if (!meshEdit || pathPaint || animation || !meshInfo || meshMode!=='modify') return;
        const r = hostRef.current!.getBoundingClientRect();
        onAddMeshVertex(meshInfo.skinId, meshInfo.key, ...screenToWorld(camera, size, e.clientX - r.left, e.clientY - r.top)); }}
      onPointerCancel={() => { onCancelBonePreview(); panRef.current = null; gizmoDragRef.current = null; setPanning(false); drawStartRef.current = null; meshDragRef.current = null; boneDragRef.current = null; rotationDragRef.current = null; setRotationPreview(null); paintRef.current = null;
        setMeshPreview(null); setBonePreview(null); setPaintCursor(null); }} onContextMenu={e => e.preventDefault()}>
      <canvas ref={glRef} className="layer" />
      <canvas ref={overlayRef} className="layer" />
      {pick && <div className="pick-banner" role="status"><span className="pick-banner-dot" /><span>{pick.prompt}</span><span className="pick-banner-esc"><kbd>Esc</kbd> to {pick.repeat ? 'finish' : 'cancel'}</span></div>}
      {pick && pickHover && <>
        <span className={`pick-ring${pick.exclude?.includes(pickHover.id) ? ' blocked' : ''}`} style={{ left: pickHover.ox, top: pickHover.oy }} />
        <span className={`pick-label${pick.exclude?.includes(pickHover.id) ? ' blocked' : ''}`} style={{ left: pickHover.x + 16, top: pickHover.y + 14 }}>
          {pickHover.name}{pick.exclude?.includes(pickHover.id) ? ' · cannot be used here' : ''}</span>
      </>}
      {transformGizmo && <svg className="translate-gizmo transform-gizmo" width={size.width} height={size.height}
        aria-label={transformGizmo.kind === 'attachment' ? (tool === 'rotate' ? 'Image rotation gizmo' : 'Image scale gizmo') : (tool === 'rotate' ? 'Bone rotation gizmo' : 'Bone scale gizmo')}>
        {(tool==='rotate' ? ['rotate'] as const : ['x','y','uniform'] as const).map(axis=> {
          const [cx,cy]=transformGizmo.screen;
          const end=axis==='x'||axis==='y' ? [cx+transformGizmo[axis][0]*68,cy-transformGizmo[axis][1]*68] : [cx+34,cy-34];
          const noun = transformGizmo.kind === 'attachment' ? 'image' : 'bone';
          return <g key={axis} className={`gizmo-axis gizmo-${axis}`} role="button"
            aria-label={axis==='rotate'?`Rotate ${noun} ring`:axis==='uniform'?`Scale ${noun} uniformly`:`Scale ${noun} on ${axis.toUpperCase()} axis`}
            onPointerDown={e=>{
              if(e.button!==0)return;
              e.preventDefault();e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);
              const r=hostRef.current!.getBoundingClientRect();
              const lx = e.clientX - r.left, ly = e.clientY - r.top;
              const start=screenToWorld(camera,size,lx,ly);
              const mode = axis==='rotate'?'rotate':axis==='x'?'scaleX':axis==='y'?'scaleY':'scale';
              const scrubFromCenter = Math.hypot(lx - cx, ly - cy) < 12;
              if (transformGizmo.kind === 'attachment') {
                rotationDragRef.current = {
                  kind: 'attachment', pointerId: e.pointerId,
                  skinId: transformGizmo.skinId, slotId: transformGizmo.slotId, key: transformGizmo.key,
                  start, origin: transformGizmo.origin, mode,
                  startX: lx, startY: ly, moved: false, scrubFromCenter,
                  axisX: transformGizmo.x, axisY: transformGizmo.y, pendingClick: null,
                };
              } else if (selectedBoneId) {
                rotationDragRef.current = {
                  kind: 'bone', pointerId: e.pointerId, boneId: selectedBoneId,
                  start, origin: transformGizmo.origin, mode,
                  startX: lx, startY: ly, moved: false, scrubFromCenter,
                  axisX: transformGizmo.x, axisY: transformGizmo.y, pendingClick: null,
                };
              }
            }}>
            {axis==='rotate' ? <><circle className="rotation-ring" cx={cx} cy={cy} r="62" />
              <circle className="gizmo-hit" fill="none" cx={cx} cy={cy} r="62" /><text x={cx+68} y={cy-6}>R</text></> : <>
              <line className="gizmo-visible" x1={cx} y1={cy} x2={end[0]} y2={end[1]} />
              <line className="gizmo-hit" x1={(cx+end[0])/2} y1={(cy+end[1])/2} x2={end[0]} y2={end[1]} />
              <rect className="scale-handle" x={end[0]-6} y={end[1]-6} width="12" height="12" />
              <text x={end[0]+10} y={end[1]-8}>{axis==='uniform'?'XY':axis.toUpperCase()}</text>
            </>}
          </g>;
        })}
        <circle cx={transformGizmo.screen[0]} cy={transformGizmo.screen[1]} r="4" fill="#fff" stroke="#333" />
      </svg>}
      {gizmo && <svg className="translate-gizmo" width={size.width} height={size.height} aria-label={gizmo.kind === 'attachment' ? 'Image translation pivot' : 'Bone translation pivot'}>
        <defs>{(['x', 'y'] as const).map(axis => <marker key={axis} id={`gizmo-${axis}-arrow`} markerWidth="9" markerHeight="9"
          refX="8" refY="4.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L9,4.5 L0,9 Z" fill={axis === 'x' ? '#f47d7d' : '#7cdda1'} /></marker>)}</defs>
        {(['x', 'y', 'free'] as const).map(axis => {
          const origin = gizmoDragRef.current && bonePreview ? worldToScreen(camera, size, ...bonePreview) : gizmo.screen;
          const end = axis === 'free' ? origin : [origin[0] + gizmo[axis][0] * 58, origin[1] - gizmo[axis][1] * 58];
          const noun = gizmo.kind === 'attachment' ? 'image' : 'bone';
          return <g key={axis} className={`gizmo-axis gizmo-${axis}`} role="button"
            aria-label={axis === 'free' ? `Move ${noun} freely` : `Move ${noun} on ${axis.toUpperCase()} axis`}
            onPointerDown={e => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              if (gizmo.kind === 'attachment') {
                gizmoDragRef.current = { kind: 'attachment', pointerId: e.pointerId, skinId: gizmo.skinId, slotId: gizmo.slotId, key: gizmo.key, axis, x: e.clientX, y: e.clientY, gizmo };
              } else if (selectedBoneId) {
                gizmoDragRef.current = { kind: 'bone', pointerId: e.pointerId, boneId: selectedBoneId, axis, x: e.clientX, y: e.clientY, gizmo };
              } }}>
            {axis === 'free' ? <rect x={origin[0] - 5} y={origin[1] - 5} width={10} height={10} rx={2} /> : <>
              <line className="gizmo-visible" x1={origin[0]} y1={origin[1]} x2={end[0]} y2={end[1]} markerEnd={`url(#gizmo-${axis}-arrow)`} />
              <line className="gizmo-hit" x1={origin[0] + gizmo[axis][0] * 12} y1={origin[1] - gizmo[axis][1] * 12} x2={end[0]} y2={end[1]} />
              <text x={end[0] + 8} y={end[1] - 6}>{axis.toUpperCase()}</text>
            </>}
          </g>;
        })}
      </svg>}
    </div>
  );
}
