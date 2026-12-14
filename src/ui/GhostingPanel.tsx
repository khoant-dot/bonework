import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { GHOST_AFTER_HEX, GHOST_BEFORE_HEX, normalizeGhosting, type GhostingSettings } from '../core/ghosting';
import './ghosting.css';

interface Props {
  settings: GhostingSettings;
  onChange(next: GhostingSettings): void;
  onClose(): void;
}

interface Point { x: number; y: number }

/** Nonmodal floating panel for configuring onion-skinning (Ghosting) in Animate mode. */
export function GhostingPanel({ settings, onChange, onClose }: Props) {
  const [position, setPosition] = useState<Point>(() => ({
    x: 48,
    y: Math.max(48, window.innerHeight - 310),
  }));
  const panelRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pointerId: number; dx: number; dy: number } | null>(null);

  const update = (patch: Partial<GhostingSettings>) => onChange(normalizeGhosting({ ...settings, ...patch }));

  const clampPosition = (next: Point): Point => {
    const rect = panelRef.current?.getBoundingClientRect();
    const width = rect?.width ?? Math.min(276, window.innerWidth - 16);
    const height = rect?.height ?? Math.min(260, window.innerHeight - 16);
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

  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const opacityPct = Math.round(settings.opacity * 100);

  return createPortal(
    <div
      ref={panelRef}
      className="ghosting-window"
      role="dialog"
      aria-modal="false"
      aria-label="Ghosting"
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
      <header className="ghosting-header">
        <button
          type="button"
          className="ghosting-handle"
          aria-label="Move ghosting"
          title="Drag to move ghosting panel"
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
          <strong>Ghosting</strong>
          <span className="ghosting-legend" aria-hidden="true">
            <i style={{ background: GHOST_BEFORE_HEX }} />
            <i style={{ background: GHOST_AFTER_HEX }} />
          </span>
        </button>
        <button
          type="button"
          className="ghosting-close"
          aria-label="Close ghosting"
          title="Close (Esc) — active ghosts remain visible"
          onClick={onClose}
        >×</button>
      </header>

      <div className="ghosting-body">
        <label className="ghosting-toggle">
          <input
            type="checkbox"
            aria-label="Enable ghosting"
            checked={settings.enabled}
            onChange={e => update({ enabled: e.target.checked })}
          />
          <span>Enable ghosting</span>
        </label>

        <div className="ghosting-grid">
          <label className="ghosting-num">
            <span><i className="ghosting-dot" style={{ background: GHOST_BEFORE_HEX }} />Before</span>
            <input
              type="number"
              aria-label="Ghosts before"
              min={0}
              max={10}
              step={1}
              value={settings.before}
              onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) update({ before: v }); }}
            />
          </label>
          <label className="ghosting-num">
            <span><i className="ghosting-dot" style={{ background: GHOST_AFTER_HEX }} />After</span>
            <input
              type="number"
              aria-label="Ghosts after"
              min={0}
              max={10}
              step={1}
              value={settings.after}
              onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) update({ after: v }); }}
            />
          </label>
          <label className="ghosting-num">
            <span>Step (f)</span>
            <input
              type="number"
              aria-label="Ghost frame step"
              min={1}
              max={30}
              step={1}
              disabled={settings.keyframesOnly}
              value={settings.step}
              onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) update({ step: v }); }}
            />
          </label>
        </div>

        <label className="ghosting-opacity">
          <span>Opacity</span>
          <input
            type="range"
            aria-label="Ghost opacity"
            min={10}
            max={85}
            step={5}
            value={opacityPct}
            onChange={e => update({ opacity: Number(e.target.value) / 100 })}
          />
          <span>{opacityPct}%</span>
        </label>

        <div className="ghosting-checks">
          <label><input type="checkbox" checked={settings.keyframesOnly} onChange={e => update({ keyframesOnly: e.target.checked })} /> Keyframes only</label>
          <label><input type="checkbox" checked={settings.loopWrap} onChange={e => update({ loopWrap: e.target.checked })} /> Loop wrap</label>
          <label><input type="checkbox" checked={settings.showImages} onChange={e => update({ showImages: e.target.checked })} /> Images</label>
          <label><input type="checkbox" checked={settings.showBones} onChange={e => update({ showBones: e.target.checked })} /> Bones</label>
          <label><input type="checkbox" checked={settings.selectedOnly} onChange={e => update({ selectedOnly: e.target.checked })} /> Selected only</label>
        </div>
      </div>
    </div>,
    document.body,
  );
}
