import { useEffect, useMemo, useRef, useState } from 'react';
import { poseAt } from '../core/animation';
import { setupBounds } from '../core/bounds';
import type { Animation, SkeletonDoc, Skin } from '../core/model';
import type { RgbaImage } from '../io/image';
import { meshWorldVertices } from '../core/vertices';
import { pathEditorData, pathInfluences, type PathPaintOptions } from '../core/edit-path';
import { editablePolygon, polygonEditorData } from '../core/polygon-attachment';
import { deformAttachment } from '../core/deform-attachment';
import { deformAt } from '../core/deform';
import type { ScaleAxis } from '../core/scale-bone';
import { transformPoint } from '../core/pose';
import { isSlotActive } from '../core/skin-activation';
import { clipTransform, fitBounds, panBy, screenToWorld, worldToScreen, zoomAt, type Camera, type Viewport as ViewSize } from '../render/camera';
import { buildDrawList } from '../render/draw-list';
import { GlRenderer } from '../render/gl-renderer';
import { boneAt, drawMeshOverlay, drawOverlay, drawPathOverlay, drawPolygonOverlay } from '../render/overlay';
import type { Id } from '../core/ids';
import type { FrameStats } from '../shared/api';
import { watchPixelRatio, wheelZoomFactor } from './input';
import { dragGizmo, translationGizmo, type TranslationGizmo } from '../render/gizmo';

const BACKGROUND = [0x1e / 255, 0x1e / 255, 0x1e / 255] as const;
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
  showBones: boolean;
  showGrid: boolean;
  showImages: boolean;
  axes: 'local' | 'parent' | 'world';
  /** Changes whenever the view should fit the skeleton again (new file, Fit button). */
  fitToken: number;
  selectedBoneId: Id | null;
  selectedBoneIds: readonly Id[];
  tool: 'select' | 'create' | 'rotate' | 'scale' | 'scaleX' | 'scaleY' | 'shear';
  onSelectBone(id: Id | null): void;
  onToggleBone(id: Id): void;
  onCreateBone(start: readonly [number, number], end: readonly [number, number]): void;
  onDragBone(boneId: Id, wx: number, wy: number): void;
  onPreviewBone(boneId: Id, wx: number, wy: number): void;
  onCancelBonePreview(): void;
  onRotateBone(boneId: Id, start: readonly [number, number], end: readonly [number, number]): void;
  onScaleBone(boneId: Id, start: readonly [number, number], end: readonly [number, number], axis: ScaleAxis): void;
  onShearBone(boneId: Id, start: readonly [number, number], end: readonly [number, number], origin: readonly [number, number]): void;
  selectedSlotId: Id | null;
  meshEdit: boolean;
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

export function Viewport({ doc, images, skin, animation, time, showBones, showGrid, showImages, axes, fitToken, selectedBoneId, selectedBoneIds, tool, onSelectBone, onToggleBone, onCreateBone, onDragBone, onPreviewBone, onCancelBonePreview, onRotateBone, onScaleBone, onShearBone,
  selectedSlotId, meshEdit, selectedMeshVertex, onSelectMeshVertex, onDragMeshVertex, onDragPathVertex, pathPaint, onPaintPath, onAddMeshVertex, onStats, onError }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const glRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<GlRenderer | null>(null);
  const panRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const gizmoDragRef = useRef<{ pointerId: number; boneId: Id; axis: 'x' | 'y' | 'free'; x: number; y: number; gizmo: TranslationGizmo } | null>(null);
  const [panning, setPanning] = useState(false);
  const samplesRef = useRef<number[]>([]);
  const drawStartRef = useRef<{ pointerId: number; world: [number, number] } | null>(null);
  const meshDragRef = useRef<{ pointerId: number; kind: 'mesh' | 'path'; skinId: Id; key: string; vertex: number; startX: number; startY: number } | null>(null);
  const boneDragRef = useRef<{ pointerId: number; boneId: Id; startX: number; startY: number } | null>(null);
  const rotationDragRef = useRef<{ pointerId: number; boneId: Id; start: [number, number]; origin: [number, number]; mode: 'rotate' | 'scale' | 'scaleX' | 'scaleY' | 'shear' } | null>(null);
  const paintRef = useRef<{ pointerId: number; skinId: Id; key: string; options: PathPaintOptions; points: Map<number, number> } | null>(null);
  const [meshPreview, setMeshPreview] = useState<{ vertex: number; wx: number; wy: number } | null>(null);
  const [bonePreview, setBonePreview] = useState<[number, number] | null>(null);
  const [rotationPreview, setRotationPreview] = useState<{ origin: [number, number]; point: [number, number] } | null>(null);
  const [paintCursor, setPaintCursor] = useState<[number, number] | null>(null);
  const [size, setSize] = useState<ViewSize & { dpr: number }>({ width: 1, height: 1, dpr: 1 });
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  useEffect(() => {
    const cancel = () => { if (!gizmoDragRef.current && !boneDragRef.current) return;
      gizmoDragRef.current = null; boneDragRef.current = null; setBonePreview(null); onCancelBonePreview(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') cancel(); };
    window.addEventListener('keydown', key); window.addEventListener('blur', cancel);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('blur', cancel); };
  }, [onCancelBonePreview]);
  const gizmo = useMemo(() => {
    if (!selectedBoneId || tool !== 'select' || meshEdit || pathPaint || !showBones) return null;
    try {
      const pose = poseAt(doc, animation, time, skin), index = doc.bones.findIndex(b => b.id === selectedBoneId);
      if (index < 0 || !pose.activeBones[index]) return null;
      const parent = pose.world[doc.bones.findIndex(b => b.id === doc.bones[index].parentId)];
      return translationGizmo(pose.world[index], parent, axes, camera, size);
    } catch { return null; }
  }, [doc, animation, time, skin, selectedBoneId, tool, meshEdit, pathPaint, showBones, axes, camera, size]);
  const slot = doc.slots.find(s => s.id === selectedSlotId);
  const key = slot?.attachmentName;
  let meshInfo: { skinId: Id; key: string; attachment: Extract<Skin['entries'][number]['attachment'], { type: 'mesh' }>; deform?: number[]; weights?: number[] } | null = null;
  let pathInfo: { skinId: Id; key: string; xy: number[]; closed: boolean; polygon?: boolean; world?: boolean; weights?: number[] } | null = null;
  if ((meshEdit || pathPaint) && !animation && slot && key) {
    let setupPose = null;
    try { setupPose = poseAt(doc, null, 0, skin); } catch { /* The draw pass reports invalid poses. */ }
    for (const source of [doc.skins[0], skin]) {
      if (!setupPose || !isSlotActive(doc, setupPose, doc.slots.findIndex(item => item.id === slot.id))) break;
      const entry = source?.entries.find(e => e.slotId === slot.id && e.key === key);
      if (entry) { meshInfo = null; pathInfo = null; }
      if (entry?.attachment.type === 'mesh' && (!pathPaint || entry.attachment.vertices.weighted)) {
        const influences = pathPaint && entry.attachment.vertices.weighted ? entry.attachment.vertices.influences : null;
        meshInfo = { skinId: source.id, key, attachment: entry.attachment, weights: influences?.map(item => {
          const sum = item.weights.reduce((total, weight) => total + weight, 0);
          return sum > 0 ? item.boneIds.reduce((total, boneId, i) => total + (boneId === pathPaint?.boneId ? item.weights[i] : 0), 0) / sum : 0;
        }) };
      }
      const path = setupPose ? pathEditorData(doc, slot.id, entry?.attachment, setupPose) : null;
      const polygon = setupPose ? polygonEditorData(doc, slot.id, entry?.attachment, setupPose) : null;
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
  if (meshEdit && animation && slot) {
    try {
      const posed = poseAt(doc, animation, time, skin), slotIndex = doc.slots.findIndex(item => item.id === slot.id);
      const active = posed.slots[slotIndex]?.attachmentKey;
      if (active && isSlotActive(doc, posed, slotIndex)) for (const source of [doc.skins[0], skin]) {
        const entry = source?.entries.find(item => item.slotId === slot.id && item.key === active);
        if (!entry) continue;
        pathInfo = null; meshInfo = null;
        const xy = editablePolygon(entry.attachment), mesh = deformAttachment(doc, entry.attachment);
        if (entry.attachment.type === 'mesh') {
          meshInfo = { skinId: source.id, key: active, attachment: entry.attachment,
            deform: deformAt(animation, source.name, slot.name, active, entry.attachment, time) };
        }
        if (xy && mesh && !mesh.vertices.weighted) {
          const offsets = deformAt(animation, source.name, slot.name, active, mesh, time);
          pathInfo = { skinId: source.id, key: active, xy: xy.map((value, i) => value + offsets[i]), closed: true, polygon: true };
        }
        if (entry.attachment.type === 'preserved' && ['clipping', 'boundingbox'].includes(entry.attachment.spineType)
          && mesh?.vertices.weighted) {
          const bone = posed.world[doc.bones.findIndex(item => item.id === slot.boneId)];
          if (bone) {
            const offsets = deformAt(animation, source.name, slot.name, active, mesh, time);
            const world = meshWorldVertices(doc, posed, mesh, bone, offsets);
            pathInfo = { skinId: source.id, key: active, xy: Array.from(world), closed: true, polygon: true, world: true };
          }
        }
        if (entry.attachment.type === 'preserved' && entry.attachment.spineType === 'path' && mesh) {
          const bone = posed.world[doc.bones.findIndex(item => item.id === slot.boneId)];
          if (bone) {
            const offsets = deformAt(animation, source.name, slot.name, active, mesh, time);
            const world = meshWorldVertices(doc, posed, mesh, bone, offsets);
            pathInfo = { skinId: source.id, key: active, xy: Array.from(world),
              closed: entry.attachment.raw.closed === true, world: true };
          }
        }
      }
    } catch { /* The draw pass reports invalid poses. */ }
  }

  // One renderer per canvas.
  useEffect(() => {
    try {
      rendererRef.current = new GlRenderer(glRef.current!);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
    return () => { rendererRef.current?.dispose(); rendererRef.current = null; };
  }, []);

  // Textures follow the open document.
  useEffect(() => { rendererRef.current?.setTextures(images); }, [images]);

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

  // Draw.
  useEffect(() => {
    const renderer = rendererRef.current;
    const overlay = overlayRef.current;
    if (!renderer || !overlay) return;
    const start = performance.now();
    try {
      renderer.resize(size.width, size.height, size.dpr);
      const pose = poseAt(doc, animation, time, skin);
      const commands = showImages ? buildDrawList(doc, pose, skin, name => renderer.hasTexture(name)) : [];
      renderer.render(commands, clipTransform(camera, size), BACKGROUND);
      overlay.width = Math.round(size.width * size.dpr);
      overlay.height = Math.round(size.height * size.dpr);
      const ctx = overlay.getContext('2d')!;
      ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
      drawOverlay(ctx, doc, pose, camera, size, { showBones, showGrid, selectedBone: doc.bones.findIndex(b => b.id === selectedBoneId),
        selectedBones: doc.bones.flatMap((bone, index) => selectedBoneIds.includes(bone.id) ? [index] : []) });
      if (meshInfo && slot) {
        const bone = pose.world[doc.bones.findIndex(b => b.id === slot.boneId)];
        if (bone) {
          const world = meshWorldVertices(doc, pose, meshInfo.attachment, bone, meshInfo.deform);
          if (meshPreview && meshPreview.vertex * 2 + 1 < world.length) {
            world[meshPreview.vertex * 2] = meshPreview.wx;
            world[meshPreview.vertex * 2 + 1] = meshPreview.wy;
          }
          drawMeshOverlay(ctx, world, meshInfo.attachment.triangles, camera, size, selectedMeshVertex, meshInfo.weights, meshInfo.attachment.hull);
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
  }, [doc, images, skin, animation, time, camera, size, showBones, showGrid, showImages, axes, selectedBoneId, selectedBoneIds,
    selectedSlotId, meshEdit, selectedMeshVertex, meshPreview, bonePreview, rotationPreview, pathPaint, paintCursor]);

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
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey)) {
      e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
      panRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY }; setPanning(true); return;
    }
    if (e.button === 0 && !e.altKey) {
      const r = hostRef.current!.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (tool === 'rotate' || tool === 'scale' || tool === 'scaleX' || tool === 'scaleY' || tool === 'shear') {
        try {
          const index = doc.bones.findIndex(b => b.id === selectedBoneId);
          if (index < 0) { onError('Select a bone first.'); return; }
          const pose = poseAt(doc, animation, time, skin), origin = pose.world[index];
          if (!pose.activeBones[index]) { onError('This bone is inactive in the selected skin.'); return; }
          const [sx, sy] = worldToScreen(camera, size, origin.worldX, origin.worldY);
          if (Math.hypot(x - sx, y - sy) < 6) { onError(`Drag away from the bone origin to ${tool}.`); return; }
          const point = screenToWorld(camera, size, x, y), worldOrigin: [number, number] = [origin.worldX, origin.worldY];
          e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
          rotationDragRef.current = { pointerId: e.pointerId, boneId: doc.bones[index].id, start: point, origin: worldOrigin, mode: tool };
          setRotationPreview({ origin: worldOrigin, point });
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
          const index = boneAt(doc, pose, camera, size, x, y);
          if (index !== null && (e.ctrlKey || e.metaKey || e.shiftKey)) onToggleBone(doc.bones[index].id);
          else onSelectBone(index === null ? null : doc.bones[index].id);
          if (index !== null && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
            const origin = pose.world[index];
            const [sx, sy] = worldToScreen(camera, size, origin.worldX, origin.worldY);
            if (Math.hypot(sx - x, sy - y) <= 9) {
              e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
              boneDragRef.current = { pointerId: e.pointerId, boneId: doc.bones[index].id, startX: x, startY: y };
            }
          }
        } catch (err) { onError(err instanceof Error ? err.message : String(err)); }
      }
      return;
    }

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
      if (Math.hypot(dx, dy) > 1) onDragBone(gizmoDrag.boneId,
        ...dragGizmo(gizmoDrag.gizmo, gizmoDrag.axis, dx, dy, camera.zoom));
      return;
    }
    const rotation = rotationDragRef.current;
    if (rotation?.pointerId === e.pointerId) {
      rotationDragRef.current = null; setRotationPreview(null);
      const r = hostRef.current!.getBoundingClientRect();
      const end = screenToWorld(camera, size, e.clientX - r.left, e.clientY - r.top);
      if (Math.hypot(end[0] - rotation.start[0], end[1] - rotation.start[1]) * camera.zoom > 1) {
        if (rotation.mode === 'rotate') onRotateBone(rotation.boneId, rotation.start, end);
        else if (rotation.mode === 'shear') onShearBone(rotation.boneId, rotation.start, end, rotation.origin);
        else onScaleBone(rotation.boneId, rotation.start, end, rotation.mode === 'scaleX' ? 'x' : rotation.mode === 'scaleY' ? 'y' : 'uniform');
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
      if (Math.hypot(x - boneDrag.startX, y - boneDrag.startY) > 1) {
        const [wx, wy] = screenToWorld(camera, size, x, y);
        onDragBone(boneDrag.boneId, wx, wy);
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
    const gizmoDrag = gizmoDragRef.current;
    if (gizmoDrag?.pointerId === e.pointerId) {
      const point = dragGizmo(gizmoDrag.gizmo, gizmoDrag.axis, e.clientX - gizmoDrag.x, e.clientY - gizmoDrag.y, camera.zoom);
      setBonePreview(point); onPreviewBone(gizmoDrag.boneId, ...point); return;
    }
    const rotation = rotationDragRef.current;
    if (rotation?.pointerId === e.pointerId) {
      const r = hostRef.current!.getBoundingClientRect();
      setRotationPreview({ origin: rotation.origin, point: screenToWorld(camera, size, e.clientX - r.left, e.clientY - r.top) });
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
      const point = screenToWorld(camera, size, e.clientX - r.left, e.clientY - r.top);
      setBonePreview(point); onPreviewBone(boneDrag.boneId, ...point);
      return;
    }
    const drag = meshDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const r = hostRef.current!.getBoundingClientRect();
    const [wx, wy] = screenToWorld(camera, size, e.clientX - r.left, e.clientY - r.top);
    setMeshPreview({ vertex: drag.vertex, wx, wy });
  };

  return (
    <div className={`viewport ${panning ? 'panning' : ''}`} ref={hostRef} onWheel={onWheel} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={onPointerUp} onPointerLeave={() => { if (!paintRef.current) setPaintCursor(null); }}
      onAuxClick={e => e.preventDefault()}
      onDoubleClick={e => { if (!meshEdit || pathPaint || animation || !meshInfo) return;
        const r = hostRef.current!.getBoundingClientRect();
        onAddMeshVertex(meshInfo.skinId, meshInfo.key, ...screenToWorld(camera, size, e.clientX - r.left, e.clientY - r.top)); }}
      onPointerCancel={() => { onCancelBonePreview(); panRef.current = null; gizmoDragRef.current = null; setPanning(false); drawStartRef.current = null; meshDragRef.current = null; boneDragRef.current = null; rotationDragRef.current = null; setRotationPreview(null); paintRef.current = null;
        setMeshPreview(null); setBonePreview(null); setPaintCursor(null); }} onContextMenu={e => e.preventDefault()}>
      <canvas ref={glRef} className="layer" />
      <canvas ref={overlayRef} className="layer" />
      {gizmo && <svg className="translate-gizmo" width={size.width} height={size.height} aria-label="Bone translation pivot">
        <defs>{(['x', 'y'] as const).map(axis => <marker key={axis} id={`gizmo-${axis}-arrow`} markerWidth="9" markerHeight="9"
          refX="8" refY="4.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L9,4.5 L0,9 Z" fill={axis === 'x' ? '#f47d7d' : '#7cdda1'} /></marker>)}</defs>
        {(['x', 'y', 'free'] as const).map(axis => {
          const origin = gizmoDragRef.current && bonePreview ? worldToScreen(camera, size, ...bonePreview) : gizmo.screen;
          const end = axis === 'free' ? origin : [origin[0] + gizmo[axis][0] * 58, origin[1] - gizmo[axis][1] * 58];
          return <g key={axis} className={`gizmo-axis gizmo-${axis}`} role="button"
            aria-label={axis === 'free' ? 'Move bone freely' : `Move bone on ${axis.toUpperCase()} axis`}
            onPointerDown={e => { if (e.button !== 0 || !selectedBoneId) return; e.preventDefault(); e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId); gizmoDragRef.current = { pointerId: e.pointerId,
                boneId: selectedBoneId, axis, x: e.clientX, y: e.clientY, gizmo }; }}>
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
