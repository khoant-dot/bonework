import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { animationDuration } from '../core/animation';
import { setupBounds, type Bounds } from '../core/bounds';
import {
  mixedPoseAt,
  mixPreviewSample,
  playbackTimeInDuration,
  type MixMode,
  type MixTrackLayer,
  type TrackBlend,
} from '../core/mix';
import type { Id } from '../core/ids';
import type { Animation, SkeletonDoc, Skin } from '../core/model';
import type { RgbaImage } from '../io/image';
import { clipTransform, fitBounds } from '../render/camera';
import { buildDrawList, FLOATS_PER_VERTEX } from '../render/draw-list';
import { GlRenderer } from '../render/gl-renderer';
import { UiIcon } from './icons';
import { frameOf } from './playback';
import './mix-preview.css';

interface Props {
  doc: SkeletonDoc;
  skin: Skin;
  images: ReadonlyMap<string, RgbaImage>;
  from: Animation;
  sourceTime: number;
  onClose(): void;
}

interface Point { x: number; y: number }

interface ExtraTrackState {
  key: number;
  animationId: Id;
  blend: TrackBlend;
  influence: number;
  muted: boolean;
}

const MAX_EXTRA_TRACKS = 4;
const BACKGROUND: readonly [number, number, number] = [0.22, 0.22, 0.23];

function resolveExtraLayers(
  doc: SkeletonDoc,
  extraTracks: readonly ExtraTrackState[],
  previewTime: number,
  fallback: Animation,
): MixTrackLayer[] {
  const layers: MixTrackLayer[] = [];
  for (const track of extraTracks) {
    if (track.muted || track.influence <= 0) continue;
    const animation = doc.animations.find(a => a.id === track.animationId) ?? fallback;
    layers.push({
      animation,
      time: playbackTimeInDuration(previewTime, animationDuration(animation)),
      alpha: Math.max(0, Math.min(1, track.influence / 100)),
      blend: track.blend,
    });
  }
  return layers;
}

function computePreviewBounds(
  doc: SkeletonDoc,
  skin: Skin,
  hasTexture: (name: string) => boolean,
  mode: MixMode,
  from: Animation,
  sourceTime: number,
  to: Animation,
  mixDuration: number,
  extraTracks: readonly ExtraTrackState[],
): Bounds {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const include = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  let extraDur = 0;
  if (mode !== 'crossfade') {
    for (const track of extraTracks) {
      if (track.muted) continue;
      const anim = doc.animations.find(a => a.id === track.animationId);
      if (anim) extraDur = Math.max(extraDur, animationDuration(anim));
    }
  }
  const maxDur = Math.max(animationDuration(from), animationDuration(to), extraDur, mode === 'crossfade' ? mixDuration : 0);
  const sampleFractions = maxDur > 0 ? [0, 0.25, 0.5, 0.75, 1] : [0];
  const sampleAlphas = mode !== 'crossfade' ? [0, 1] : [null];
  for (const frac of sampleFractions) {
    const t = frac * maxDur;
    const extraLayers = mode !== 'crossfade' ? resolveExtraLayers(doc, extraTracks, t, to) : undefined;
    for (const forcedAlpha of sampleAlphas) {
      const sample = mixPreviewSample(mode, from, sourceTime, to, t, mixDuration, forcedAlpha ?? 1);
      const pose = mixedPoseAt(doc, { mode, from, to, ...sample, extraLayers }, skin);
      for (const cmd of buildDrawList(doc, pose, skin, hasTexture)) {
        for (let i = 0; i < cmd.vertices.length; i += FLOATS_PER_VERTEX) {
          include(cmd.vertices[i], cmd.vertices[i + 1]);
        }
      }
    }
  }
  if (minX <= maxX && minY <= maxY) {
    return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
  }
  const fallback = setupBounds(doc, skin);
  return fallback.width > 0 || fallback.height > 0 ? fallback : { x: -50, y: -50, width: 100, height: 100 };
}

/** Nonmodal floating window for previewing crossfades, replace/additive layers, and multi-track stacks. */
export function MixPreview({ doc, skin, images, from, sourceTime, onClose }: Props) {
  const defaultToId = useMemo(
    () => doc.animations.find(a => a.id !== from.id)?.id ?? from.id,
    [doc.animations, from.id],
  );
  const [mode, setMode] = useState<MixMode>('crossfade');
  const [toId, setToId] = useState<Id>(defaultToId);
  const [mixFrames, setMixFrames] = useState(10);
  const [mixFramesText, setMixFramesText] = useState('10');
  const [influence, setInfluence] = useState(100);
  const [extraTracks, setExtraTracks] = useState<ExtraTrackState[]>([]);
  const nextTrackKeyRef = useRef(1);
  const [previewTime, setPreviewTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState<Point>({ x: 56, y: 48 });

  const panelRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<GlRenderer | null>(null);
  const dragRef = useRef<{ pointerId: number; dx: number; dy: number } | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 340, height: 210 });
  const [glError, setGlError] = useState<string | null>(null);

  const to = useMemo(
    () => doc.animations.find(a => a.id === toId) ?? doc.animations.find(a => a.id !== from.id) ?? from,
    [doc.animations, toId, from],
  );

  // Reset destination and extra track animation refs if an animation was removed from the document.
  useEffect(() => {
    if (!doc.animations.some(a => a.id === toId)) setToId(defaultToId);
    setExtraTracks(prev => prev.map(track => (
      doc.animations.some(a => a.id === track.animationId) ? track : { ...track, animationId: defaultToId }
    )));
  }, [doc.animations, toId, defaultToId]);

  const fps = Math.max(1, doc.fps || 30);
  const mixDuration = Math.max(0, mixFrames) / fps;
  const maxFrame = useMemo(() => {
    const fromFrames = Math.ceil(animationDuration(from) * fps);
    const toFrames = Math.ceil(animationDuration(to) * fps);
    let extraFrames = 0;
    if (mode !== 'crossfade') {
      for (const track of extraTracks) {
        if (track.muted) continue;
        const anim = doc.animations.find(a => a.id === track.animationId);
        if (anim) extraFrames = Math.max(extraFrames, Math.ceil(animationDuration(anim) * fps));
      }
    }
    return Math.max(1, mode === 'crossfade' ? mixFrames : 0, fromFrames, toFrames, extraFrames);
  }, [doc.animations, from, to, extraTracks, fps, mode, mixFrames]);
  const maxDuration = maxFrame / fps;

  useEffect(() => {
    setPreviewTime(t => Math.min(t, maxDuration));
  }, [maxDuration]);

  // Clamp dialog within viewport bounds, including compact 1024×600 layouts.
  const clampPosition = (next: Point): Point => {
    const rect = panelRef.current?.getBoundingClientRect();
    const width = rect?.width ?? Math.min(368, window.innerWidth - 16);
    const height = rect?.height ?? Math.min(410, window.innerHeight - 16);
    return {
      x: Math.max(8, Math.min(next.x, Math.max(8, window.innerWidth - width - 8))),
      y: Math.max(8, Math.min(next.y, Math.max(8, window.innerHeight - height - 8))),
    };
  };

  useLayoutEffect(() => {
    setPosition(current => clampPosition(current));
    panelRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const fit = () => setPosition(current => {
      const next = clampPosition(current);
      return current.x === next.x && current.y === next.y ? current : next;
    });
    const observer = new ResizeObserver(fit);
    if (panelRef.current) observer.observe(panelRef.current);
    window.addEventListener('resize', fit);
    return () => { observer.disconnect(); window.removeEventListener('resize', fit); };
  }, []);

  // Preview playback loop (completely independent of main editor playback).
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let raf = requestAnimationFrame(function step(now) {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      setPreviewTime(prev => {
        const next = prev + dt;
        return maxDuration > 0 ? next % maxDuration : 0;
      });
      raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [playing, maxDuration]);

  // WebGL2 renderer lifecycle and canvas size observation.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const renderer = new GlRenderer(canvas, false);
      rendererRef.current = renderer;
      renderer.setTextures(images);
      setGlError(null);
      const observer = new ResizeObserver(entries => {
        const box = entries[0]?.contentRect;
        if (box && box.width > 0 && box.height > 0) {
          setCanvasSize({ width: Math.round(box.width), height: Math.round(box.height) });
        }
      });
      observer.observe(canvas);
      return () => {
        observer.disconnect();
        renderer.dispose();
        rendererRef.current = null;
      };
    } catch (err) {
      setGlError(err instanceof Error ? err.message : String(err));
      return;
    }
  }, []);

  useEffect(() => {
    rendererRef.current?.setTextures(images);
  }, [images]);

  const bounds = useMemo(
    () => computePreviewBounds(doc, skin, name => images.has(name), mode, from, sourceTime, to, mixDuration, extraTracks),
    [doc, skin, images, mode, from, sourceTime, to, mixDuration, extraTracks],
  );

  const sample = useMemo(
    () => mixPreviewSample(mode, from, sourceTime, to, previewTime, mixDuration, influence / 100),
    [mode, from, sourceTime, to, previewTime, mixDuration, influence],
  );

  const extraLayers = useMemo(
    () => (mode === 'crossfade' ? undefined : resolveExtraLayers(doc, extraTracks, previewTime, to)),
    [doc, extraTracks, mode, previewTime, to],
  );

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const dpr = window.devicePixelRatio || 1;
    renderer.resize(canvasSize.width, canvasSize.height, dpr);
    const camera = fitBounds(bounds, canvasSize, 0.14);
    const clip = clipTransform(camera, canvasSize);
    const pose = mixedPoseAt(doc, { mode, from, to, ...sample, extraLayers }, skin);
    const drawList = buildDrawList(doc, pose, skin, name => renderer.hasTexture(name));
    renderer.render(drawList, clip, BACKGROUND, 1);
  }, [doc, skin, images, mode, from, to, sample, extraLayers, bounds, canvasSize]);

  const currentFrame = Math.min(maxFrame, Math.max(0, frameOf(previewTime, fps)));

  const addExtraTrack = () => {
    if (extraTracks.length >= MAX_EXTRA_TRACKS) return;
    const usedIds = new Set([from.id, to.id, ...extraTracks.map(t => t.animationId)]);
    const nextAnim = doc.animations.find(a => !usedIds.has(a.id)) ?? to;
    const key = nextTrackKeyRef.current++;
    setExtraTracks(prev => [
      ...prev,
      { key, animationId: nextAnim.id, blend: mode === 'additive' ? 'add' : 'replace', influence: 100, muted: false },
    ]);
    setPlaying(false);
  };

  const updateExtraTrack = (key: number, patch: Partial<Omit<ExtraTrackState, 'key'>>) => {
    setExtraTracks(prev => prev.map(track => (track.key === key ? { ...track, ...patch } : track)));
  };

  const removeExtraTrack = (key: number) => {
    setExtraTracks(prev => prev.filter(track => track.key !== key));
  };

  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return createPortal(
    <div
      ref={panelRef}
      className="mix-preview-window"
      role="dialog"
      aria-modal="false"
      aria-label="Mix preview"
      tabIndex={-1}
      style={{ left: position.x, top: position.y }}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
      onKeyUp={event => event.stopPropagation()}
    >
      <header className="mix-preview-header">
        <button
          type="button"
          className="mix-preview-handle"
          aria-label="Move mix preview"
          title="Drag to move preview window"
          onPointerDown={event => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.currentTarget.focus({ preventScroll: true });
            const rect = panelRef.current!.getBoundingClientRect();
            dragRef.current = { pointerId: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event => {
            const active = dragRef.current;
            if (active?.pointerId === event.pointerId) {
              setPosition(clampPosition({ x: event.clientX - active.dx, y: event.clientY - active.dy }));
            }
          }}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={() => { dragRef.current = null; }}
        >
          <svg viewBox="0 0 12 20" aria-hidden="true" fill="currentColor">
            <path d="M2 4h2v2H2zm6 0h2v2H8zM2 9h2v2H2zm6 0h2v2H8zM2 14h2v2H2zm6 0h2v2H8z" />
          </svg>
          <strong>Mix preview</strong>
          <span className="mix-preview-source" title={`Track 0 base animation: ${from.name}`}>{from.name}</span>
        </button>
        <button
          type="button"
          className="mix-preview-close"
          aria-label="Close mix preview"
          title="Close (Esc)"
          onClick={onClose}
        >×</button>
      </header>

      <div className="mix-preview-stage">
        <canvas ref={canvasRef} className="mix-preview-canvas" aria-label="Mixed animation preview" />
        {glError && <div className="mix-preview-error" role="alert">{glError}</div>}
      </div>

      <div className="mix-preview-controls">
        <div className="mix-preview-row">
          <label className="mix-preview-field">
            <span>Mode</span>
            <select
              aria-label="Preview mode"
              value={mode}
              onChange={event => {
                setMode(event.target.value as MixMode);
                setPlaying(false);
              }}
            >
              <option value="crossfade">Crossfade</option>
              <option value="layer">Layer</option>
              <option value="additive">Additive</option>
            </select>
          </label>
          <label className="mix-preview-field">
            <span>To</span>
            <select
              aria-label="To animation"
              value={to.id}
              onChange={event => {
                setToId(event.target.value);
                setPlaying(false);
              }}
            >
              {doc.animations.map(anim => (
                <option key={anim.id} value={anim.id}>{anim.name}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="mix-preview-row">
          {mode === 'crossfade' ? (
            <label className="mix-preview-field mix-preview-duration">
              <span>Mix frames</span>
              <input
                type="number"
                aria-label="Mix duration in frames"
                min={0}
                max={600}
                step={1}
                value={mixFramesText}
                onChange={event => {
                  const text = event.target.value;
                  setMixFramesText(text);
                  const parsed = Number(text);
                  if (text.trim() !== '' && Number.isFinite(parsed)) {
                    setMixFrames(Math.max(0, Math.min(600, Math.round(parsed))));
                  }
                }}
                onBlur={() => setMixFramesText(String(mixFrames))}
              />
            </label>
          ) : (
            <label className="mix-preview-field mix-preview-slider-field">
              <span>Influence</span>
              <input
                type="range"
                aria-label="Layer influence"
                min={0}
                max={100}
                step={1}
                value={influence}
                onChange={event => setInfluence(Math.max(0, Math.min(100, Number(event.target.value))))}
              />
              <span className="mix-preview-readout">{influence}%</span>
            </label>
          )}
          {mode === 'crossfade' ? (
            <span className="mix-preview-meta">{`Mix ${Math.round(sample.alpha * 100)}%`}</span>
          ) : (
            <button
              type="button"
              className="mix-preview-add-track"
              aria-label="Add track"
              title="Stack an additional animation track (Track 2+)"
              disabled={extraTracks.length >= MAX_EXTRA_TRACKS}
              onClick={addExtraTrack}
            >+ Track</button>
          )}
        </div>

        {mode !== 'crossfade' && extraTracks.length > 0 && (
          <div className="mix-preview-tracks" aria-label="Additional mix tracks">
            {extraTracks.map((track, index) => {
              const trackNumber = index + 2;
              return (
                <div key={track.key} className={`mix-preview-track${track.muted ? ' is-muted' : ''}`}>
                  <div className="mix-preview-track-head">
                    <span className="mix-preview-track-tag">{`T${trackNumber}`}</span>
                    <select
                      className="mix-preview-track-anim"
                      aria-label={`Track ${trackNumber} animation`}
                      value={track.animationId}
                      onChange={event => {
                        updateExtraTrack(track.key, { animationId: event.target.value });
                        setPlaying(false);
                      }}
                    >
                      {doc.animations.map(anim => (
                        <option key={anim.id} value={anim.id}>{anim.name}</option>
                      ))}
                    </select>
                    <select
                      className="mix-preview-track-blend"
                      aria-label={`Track ${trackNumber} blend`}
                      value={track.blend}
                      onChange={event => updateExtraTrack(track.key, { blend: event.target.value as TrackBlend })}
                    >
                      <option value="replace">Replace</option>
                      <option value="add">Additive</option>
                    </select>
                    <button
                      type="button"
                      className="mix-preview-track-mute"
                      aria-label={`Mute track ${trackNumber}`}
                      aria-pressed={track.muted}
                      title={track.muted ? `Unmute track ${trackNumber}` : `Mute track ${trackNumber}`}
                      onClick={() => updateExtraTrack(track.key, { muted: !track.muted })}
                    >M</button>
                    <button
                      type="button"
                      className="mix-preview-track-remove"
                      aria-label={`Remove track ${trackNumber}`}
                      title={`Remove track ${trackNumber}`}
                      onClick={() => removeExtraTrack(track.key)}
                    >×</button>
                  </div>
                  <div className="mix-preview-track-slider">
                    <input
                      type="range"
                      aria-label={`Track ${trackNumber} influence`}
                      min={0}
                      max={100}
                      step={1}
                      disabled={track.muted}
                      value={track.influence}
                      onChange={event => updateExtraTrack(track.key, {
                        influence: Math.max(0, Math.min(100, Number(event.target.value))),
                      })}
                    />
                    <span className="mix-preview-readout">{track.muted ? 'Muted' : `${track.influence}%`}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="mix-preview-scrub">
          <button
            type="button"
            className="icon-btn mix-preview-play"
            aria-label={playing ? 'Pause preview' : 'Play preview'}
            title={playing ? 'Pause preview' : 'Play preview'}
            onClick={() => setPlaying(p => !p)}
          >
            <UiIcon name={playing ? 'pause' : 'play'} />
          </button>
          <input
            type="range"
            className="mix-preview-range"
            aria-label="Preview frame"
            min={0}
            max={maxFrame}
            step={1}
            value={currentFrame}
            onChange={event => {
              const frame = Math.max(0, Math.min(maxFrame, Math.round(Number(event.target.value))));
              setPlaying(false);
              setPreviewTime(frame / fps);
            }}
          />
          <span className="mix-preview-readout">{currentFrame} / {maxFrame}f</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
