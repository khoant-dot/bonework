import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { animationDuration } from '../core/animation';
import type { Id } from '../core/ids';
import { rendererFs } from './bridge-fs';
import { droppedDocumentPath } from './drop';
import { ErrorBoundary } from './ErrorBoundary';
import { isTextEntry } from './input';
import { loadDocument, type LoadedDocument } from './load-document';
import { PlaybackBar } from './PlaybackBar';
import { initialPlayback, seek, tick, type Playback } from './playback';
import { Sidebar } from './Sidebar';
import type { FrameStats } from '../shared/api';
import { Viewport } from './Viewport';

export function App() {
  const [loaded, setLoaded] = useState<LoadedDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [skinName, setSkinName] = useState('default');
  const [animId, setAnimId] = useState<Id | null>(null);
  const [playback, setPlayback] = useState<Playback>(initialPlayback);
  const [showBones, setShowBones] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [fitToken, setFitToken] = useState(0);
  const statsRef = useRef<FrameStats>({ frames: 0, avgMs: 0, maxMs: 0 });

  const doc = loaded?.doc ?? null;
  const skin = useMemo(() => doc?.skins.find(s => s.name === skinName) ?? doc?.skins[0] ?? null, [doc, skinName]);
  const animation = useMemo(() => doc?.animations.find(a => a.id === animId) ?? null, [doc, animId]);
  // A broken animation reports its error when drawn (Viewport); here it just has no length.
  const duration = useMemo(() => {
    try { return animation ? animationDuration(animation) : 0; } catch { return 0; }
  }, [animation]);
  const [openCount, setOpenCount] = useState(0);

  const open = useCallback(async (path: string) => {
    try {
      const next = await loadDocument(rendererFs(), path);
      setLoaded(next);
      setError(null);
      setSkinName(next.doc.skins[0]?.name ?? 'default');
      setAnimId(null);
      setPlayback(initialPlayback());
      setFitToken(t => t + 1);
      setOpenCount(n => n + 1);
      document.title = `${next.name} — Bonework`;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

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

  const togglePlay = useCallback(() => {
    if (!animation) return;
    setPlayback(p => (!p.playing && !p.loop && p.time >= duration ? { ...p, time: 0, playing: true } : { ...p, playing: !p.playing }));
  }, [animation, duration]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTextEntry(e.target as HTMLInputElement | null)) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      else if (e.key === 'f' || e.key === 'F') setFitToken(t => t + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay]);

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
    setError(null);
    setAnimId(id);
    setPlayback(p => ({ ...p, time: 0 }));
  };

  return (
    <div className="app">
      <header className="toolbar">
        <button onClick={() => void chooseAndOpen()}>Open…</button>
        <span className="filename">{loaded?.name ?? ''}</span>
        {doc && (
          <>
            <label>Skin{' '}
              <select value={skin?.name ?? ''} onChange={e => { setError(null); setSkinName(e.target.value); }} aria-label="Skin">
                {doc.skins.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
              </select>
            </label>
            <label><input type="checkbox" checked={showBones} onChange={e => setShowBones(e.target.checked)} /> Bones</label>
            <label><input type="checkbox" checked={showGrid} onChange={e => setShowGrid(e.target.checked)} /> Grid</label>
            <button onClick={() => setFitToken(t => t + 1)}>Fit</button>
          </>
        )}
      </header>
      <main className="workspace">
        <section className="stage">
          {doc && skin ? (
            <ErrorBoundary resetKey={`${openCount}|${skin.id}|${animId ?? ''}`} onError={setError}>
              <Viewport
                doc={doc} images={loaded!.images} skin={skin} animation={animation} time={playback.time}
                showBones={showBones} showGrid={showGrid} fitToken={fitToken}
                onStats={s => { statsRef.current = s; }} onError={setError}
              />
            </ErrorBoundary>
          ) : !error && <div className="empty">Open a Spine .json or a .bonework project</div>}
          {error && <div className="error" role="alert">{error}</div>}
        </section>
        {doc && <Sidebar animations={doc.animations} selected={animId} onSelect={selectAnimation} warnings={loaded!.warnings} />}
      </main>
      {doc && (
        <PlaybackBar
          playback={playback} duration={duration} fps={doc.fps} enabled={animation !== null}
          onToggle={togglePlay}
          onLoop={loop => setPlayback(p => ({ ...p, loop }))}
          onSpeed={speed => setPlayback(p => ({ ...p, speed }))}
          onSeek={time => setPlayback(p => seek(p, time, duration))}
        />
      )}
    </div>
  );
}
