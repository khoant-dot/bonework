import { useEffect, useRef, useState } from 'react';
import { poseAt } from '../core/animation';
import { setupBounds } from '../core/bounds';
import type { Animation, SkeletonDoc, Skin } from '../core/model';
import type { RgbaImage } from '../io/image';
import { clipTransform, fitBounds, panBy, zoomAt, type Camera, type Viewport as ViewSize } from '../render/camera';
import { buildDrawList } from '../render/draw-list';
import { GlRenderer } from '../render/gl-renderer';
import { drawOverlay } from '../render/overlay';
import type { FrameStats } from '../shared/api';
import { watchPixelRatio, wheelZoomFactor } from './input';

const BACKGROUND = [0x1e / 255, 0x1e / 255, 0x1e / 255] as const;
const STATS_WINDOW = 120;

interface Props {
  doc: SkeletonDoc;
  images: ReadonlyMap<string, RgbaImage>;
  skin: Skin;
  animation: Animation | null;
  time: number;
  showBones: boolean;
  showGrid: boolean;
  /** Changes whenever the view should fit the skeleton again (new file, Fit button). */
  fitToken: number;
  onStats(stats: FrameStats): void;
  onError(message: string): void;
}

export function Viewport({ doc, images, skin, animation, time, showBones, showGrid, fitToken, onStats, onError }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const glRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<GlRenderer | null>(null);
  const samplesRef = useRef<number[]>([]);
  const [size, setSize] = useState<ViewSize & { dpr: number }>({ width: 1, height: 1, dpr: 1 });
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });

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
    setCamera(fitBounds(setupBounds(doc), size));
  }, [fitToken, doc, size.width > 1 && size.height > 1]);

  // Draw.
  useEffect(() => {
    const renderer = rendererRef.current;
    const overlay = overlayRef.current;
    if (!renderer || !overlay) return;
    const start = performance.now();
    try {
      renderer.resize(size.width, size.height, size.dpr);
      const pose = poseAt(doc, animation, time);
      const commands = buildDrawList(doc, pose, skin, name => renderer.hasTexture(name));
      renderer.render(commands, clipTransform(camera, size), BACKGROUND);
      overlay.width = Math.round(size.width * size.dpr);
      overlay.height = Math.round(size.height * size.dpr);
      const ctx = overlay.getContext('2d')!;
      ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
      drawOverlay(ctx, doc, pose, camera, size, { showBones, showGrid, selectedBone: null });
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
  }, [doc, images, skin, animation, time, camera, size, showBones, showGrid]);

  // Wheel or trackpad pinch zooms around the cursor; middle drag, right drag or Alt+left drag pans.
  const onWheel = (e: React.WheelEvent) => {
    const r = hostRef.current!.getBoundingClientRect();
    setCamera(c => zoomAt(c, size, e.clientX - r.left, e.clientY - r.top, wheelZoomFactor(e)));
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 1 && e.button !== 2 && !(e.button === 0 && e.altKey)) return;
    e.preventDefault();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    let lastX = e.clientX, lastY = e.clientY;
    const move = (m: PointerEvent) => {
      setCamera(c => panBy(c, m.clientX - lastX, m.clientY - lastY));
      lastX = m.clientX; lastY = m.clientY;
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
  };

  return (
    <div className="viewport" ref={hostRef} onWheel={onWheel} onPointerDown={onPointerDown} onContextMenu={e => e.preventDefault()}>
      <canvas ref={glRef} className="layer" />
      <canvas ref={overlayRef} className="layer" />
    </div>
  );
}
