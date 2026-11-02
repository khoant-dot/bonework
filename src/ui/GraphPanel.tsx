import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { Curve } from '../core/model';
import type { GraphTrack } from '../core/graph-tracks';
import type { GraphKeySelection, GraphPasteMode } from '../core/graph-clipboard';
import { fitGraph, graphTicks, groupGraphTracks, zoomGraph, type GraphView } from './graph-view';
import { CurvePanel } from './CurvePanel';

export interface GraphKeyEdit { track: GraphTrack; fromTime: number; toTime: number; value: number }
interface KeyRef { trackId: string; time: number }
const sameKey = (a: KeyRef, b: KeyRef) => a.trackId === b.trackId && Math.abs(a.time - b.time) < 1e-8;
const timelineId = (track: GraphTrack) => { const { field, coordinate, ...rest } = track.target as Record<string, unknown>; return JSON.stringify(rest); };
interface Props {
  tracks: GraphTrack[]; fps: number; time: number; canPaste: boolean;
  pasteMode: GraphPasteMode; onPasteMode(mode: GraphPasteMode): void;
  deformVertexCount?: number; deformVertex?: number; onDeformVertex?(vertex: number): void;
  onSeek(time: number): void;
  onChange(track: GraphTrack, keyTime: number, value: number): void;
  onCurve(track: GraphTrack, keyTime: number, curve: Curve): void;
  onPreviewCurve(edit: { track: GraphTrack; time: number; curve: Curve } | null): void;
  onEditKeys(changes: GraphKeyEdit[]): boolean;
  onPreviewKeys(changes: GraphKeyEdit[] | null): void;
  onCopyKeys(selection: GraphKeySelection[]): number;
  onDeleteKeys(selection: GraphKeySelection[]): boolean;
  onPasteKeys(time: number, mode: GraphPasteMode): GraphKeySelection[] | null;
}
type Bezier = Extract<Curve, { type: 'bezier' }>;
const BEZIER: Bezier = { type: 'bezier', cx1: 1 / 3, cy1: 1 / 3, cx2: 2 / 3, cy2: 2 / 3 };
const PAD = 32;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export function GraphPanel({ tracks, fps, time, canPaste, pasteMode, onPasteMode, deformVertexCount = 0, deformVertex = 0,
  onDeformVertex, onSeek, onChange, onCurve, onPreviewCurve, onEditKeys, onPreviewKeys,
  onCopyKeys, onDeleteKeys, onPasteKeys }: Props) {
  const [chosenId, setChosenId] = useState('');
  const [selectedTime, setSelectedTime] = useState<number | null>(null);
  const [preview, setPreview] = useState<GraphKeyEdit[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<KeyRef[]>([]);
  const [moveAxes, setMoveAxes] = useState<'both' | 'time' | 'value'>('both');
  const [selectionBox, setSelectionBox] = useState<{ x: number; y: number; endX: number; endY: number; additive: boolean } | null>(null);
  const [curvePreview, setCurvePreview] = useState<{ time: number; curve: Bezier } | null>(null);
  const [size, setSize] = useState({ width: 1000, height: 220 });
  const [view, setView] = useState<GraphView | null>(null);
  // Ids of the curves drawn; null means every keyed channel of the selection (the state after selecting bones).
  const [shown, setShown] = useState<string[] | null>(null);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [easing, setEasing] = useState(false);
  const [curveSide, setCurveSide] = useState<'in' | 'out'>('out');
  const [boxZoom, setBoxZoom] = useState<{ x: number; y: number; endX: number; endY: number } | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const navigation = useRef<{ x: number; y: number; view: GraphView; zoom: boolean } | null>(null);
  const scrub = useRef<{ pointerId: number; bounds: GraphView } | null>(null);
  const wheelHandler = useRef<(e: WheelEvent) => void>(() => {});
  const drag = useRef<{ pointerId: number; x: number; y: number; bounds: GraphView;
    original: GraphKeyEdit[]; changes: GraphKeyEdit[]; moved: boolean } | null>(null);
  const tangentDrag = useRef<{ time: number; curve: Bezier; handle: 1 | 2; track: GraphTrack;
    a: GraphTrack['keys'][number]; b: GraphTrack['keys'][number]; moved: boolean } | null>(null);
  const clearPreview = useRef(onPreviewCurve); clearPreview.current = onPreviewCurve;
  useEffect(() => () => { clearPreview.current(null); }, []);
  const keyedTracks = tracks.filter(item => item.keys.length > 0);
  const track = tracks.find(item => item.id === chosenId) ?? keyedTracks[0] ?? tracks[0];
  const selectionSignature = tracks.map(t => t.id).join('|');
  useEffect(() => { setView(null); setSelectedTime(null); setSelectedKeys([]); setShown(null); }, [selectionSignature]);
  useEffect(() => { setSelectedKeys(current => { const valid = current.filter(ref => tracks.some(t => t.id === ref.trackId && t.keys.some(k => Math.abs(k.time - ref.time) < 1e-8))); return valid.length === current.length ? current : valid; }); }, [tracks]);
  useEffect(() => {
    const host = area.current; if (!host) return;
    const update = () => { const box = host.getBoundingClientRect();
      setSize({ width: Math.max(100, box.width), height: Math.max(90, box.height) }); };
    const observer = new ResizeObserver(update); observer.observe(host); update();
    const wheel = (e: WheelEvent) => { e.preventDefault(); wheelHandler.current(e); };
    host.addEventListener('wheel', wheel, { passive: false });
    return () => { observer.disconnect(); host.removeEventListener('wheel', wheel); };
  }, [!!track]);
  if (!track) return <div className="graph-panel graph-empty">Select a bone to see its curves. Space selects all bones.</div>;
  const isShown = (id: string) => shown === null || shown.includes(id);
  const visibleTracks = keyedTracks.filter(item => isShown(item.id));
  const groups = groupGraphTracks(keyedTracks);
  const setVisibility = (ids: readonly string[], on: boolean) => {
    const base = shown ?? keyedTracks.map(item => item.id);
    setShown(on ? [...base, ...ids.filter(id => !base.includes(id))] : base.filter(id => !ids.includes(id)));
  };
  /** Click shows only this channel (and frames it); Ctrl/Shift-click adds it to, or removes it from, what is drawn. */
  const chooseChannel = (item: GraphTrack, additive: boolean) => {
    if (additive) {
      const on = isShown(item.id); setVisibility([item.id], !on);
      if (!on) selectTrack(item.id);
    } else { setShown([item.id]); selectTrack(item.id); setView(null); }
  };
  /** Click on a group shows all of its curves; Ctrl/Shift-click adds the group to what is drawn. */
  const chooseGroup = (ids: readonly string[], additive: boolean) => {
    if (additive) setVisibility(ids, true); else { setShown([...ids]); setView(null); }
    selectTrack(ids[0]);
  };
  const selectedTargets = (): GraphKeySelection[] => selectedKeys.flatMap(ref => {
    const item = tracks.find(candidate => candidate.id === ref.trackId);
    return item ? [{ target: item.target, time: ref.time }] : [];
  });
  const copySelection = () => drag.current || tangentDrag.current || scrub.current ? 0 : onCopyKeys(selectedTargets());
  const deleteSelection = () => {
    if (drag.current || tangentDrag.current || scrub.current) return;
    if (onDeleteKeys(selectedTargets())) { setSelectedKeys([]); setSelectedTime(null); setCurvePreview(null); }
  };
  const pasteSelection = () => {
    if (drag.current || tangentDrag.current || scrub.current) return;
    const pasted = onPasteKeys(time, pasteMode); if (!pasted?.length) return;
    setSelectedKeys(pasted.map(item => ({ trackId: JSON.stringify(item.target), time: item.time })));
    setChosenId(JSON.stringify(pasted[0].target)); setSelectedTime(pasted[0].time);
    const first = Math.min(...pasted.map(item => item.time)), last = Math.max(...pasted.map(item => item.time));
    const margin = Math.max(2 / fps, (last - first) * .1);
    setView({ ...bounds, left: Math.min(bounds.left, first - margin), right: Math.max(bounds.right, last + margin) });
  };
  const W = size.width, H = size.height, keys = track.keys;
  const colorFor = (item: GraphTrack) => `hsl(${(keyedTracks.findIndex(t => t.id === item.id) * 47 + 38) % 360} 80% 66%)`;
  const bounds = view ?? fitGraph(visibleTracks, fps);
  const { left, right, low, high } = bounds;
  const ticks = graphTicks(left * fps, right * fps, Math.max(2, (W - PAD * 2) / 80));
  const valueTicks = graphTicks(low, high, Math.max(2, (H - PAD * 2) / 35));
  const sx = (t: number) => PAD + (t - left) / (right - left) * (W - PAD * 2);
  const sy = (v: number) => H - PAD - (v - low) / (high - low) * (H - PAD * 2);
  const valueAtY = (y: number) => low + (H - PAD - y) / (H - PAD * 2) * (high - low);
  const timeAtX = (x: number) => left + (x - PAD) / (W - PAD * 2) * (right - left);
  const scrubAt = (clientX: number, svg: SVGSVGElement, range: GraphView) => {
    const box = svg.getBoundingClientRect();
    const x = (clientX - box.left) * W / box.width;
    onSeek(Math.max(0, Math.round((range.left + (x - PAD) / (W - 2 * PAD) * (range.right - range.left)) * fps) / fps));
  };
  const beginScrub = (e: PointerEvent<SVGGElement | SVGLineElement>) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const svg = e.currentTarget.ownerSVGElement!;
    svg.closest<HTMLElement>('.maya-graph')?.focus(); svg.setPointerCapture(e.pointerId);
    scrub.current = { pointerId: e.pointerId, bounds }; setView(bounds); scrubAt(e.clientX, svg, bounds);
  };
  const focusKey = () => {
    if (selectedKeys.length > 1) {
      const points = selectedKeys.flatMap(ref => { const t = visibleTracks.find(t => t.id === ref.trackId), k = t?.keys.find(k => Math.abs(k.time - ref.time) < 1e-8); return k ? [k] : []; });
      if (points.length > 1) { const minT = Math.min(...points.map(k => k.time)), maxT = Math.max(...points.map(k => k.time));
        const minV = Math.min(...points.map(k => k.value)), maxV = Math.max(...points.map(k => k.value));
        const dt = Math.max(2 / fps, (maxT - minT) * .15), dv = Math.max(.5, (maxV - minV) * .15);
        setView({ left: minT - dt, right: maxT + dt, low: minV - dv, high: maxV + dv }); return; }
    }
    const key = keys.find(k => k.time === selectedTime); if (!key) { setView(fitGraph([track], fps)); return; }
    const index = keys.indexOf(key), neighbor = keys[index + 1] ?? keys[index - 1];
    const dt = Math.max(2 / fps, neighbor ? Math.abs(neighbor.time - key.time) * .3 : .2);
    const dv = Math.max(.5, neighbor ? Math.abs(neighbor.value - key.value) * .3 : 1);
    setView({ left: key.time - dt, right: key.time + dt, low: key.value - dv, high: key.value + dv });
  };
  wheelHandler.current = e => {
    if (drag.current || tangentDrag.current || scrub.current) return;
    const box = area.current!.getBoundingClientRect();
    const x = clamp((e.clientX - box.left - PAD) / (W - PAD * 2), 0, 1), y = clamp((e.clientY - box.top - PAD) / (H - PAD * 2), 0, 1);
    const factor = Math.exp(clamp(e.deltaY * .0015, -.8, .8));
    setView(zoomGraph(bounds, x, y, e.altKey ? 1 : factor, e.shiftKey ? 1 : factor));
  };
  const shownKeys = (item: GraphTrack) => item.keys.map(key => {
    const changed = preview.find(edit => edit.track.id === item.id && Math.abs(edit.fromTime - key.time) < 1e-8);
    const moved = changed ?? preview.find(edit => timelineId(edit.track) === timelineId(item) && Math.abs(edit.fromTime - key.time) < 1e-8);
    return { ...key, originalTime: key.time, time: moved?.toTime ?? key.time, value: changed?.value ?? key.value,
      curve: timelineId(item) === timelineId(track) && curvePreview?.time === key.time ? curvePreview.curve : key.curve };
  }).sort((a, b) => a.time - b.time);
  const cancelKeyDrag = () => { drag.current = null; setPreview([]); onPreviewKeys(null); };
  const beginKeyDrag = (e: PointerEvent<SVGCircleElement>, item: GraphTrack, keyTime: number) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    e.currentTarget.closest<HTMLElement>('.maya-graph')?.focus();
    const ref = { trackId: item.id, time: keyTime }, existing = selectedKeys.some(k => sameKey(k, ref));
    const refs = e.ctrlKey || e.metaKey || e.shiftKey ? existing ? selectedKeys.filter(k => !sameKey(k, ref)) : [...selectedKeys, ref]
      : existing ? selectedKeys : [ref];
    setSelectedKeys(refs); setChosenId(item.id); setSelectedTime(keyTime); onSeek(keyTime); setView(bounds);
    if (!refs.some(k => sameKey(k, ref))) return;
    const original: GraphKeyEdit[] = refs.flatMap(ref => {
      const t = visibleTracks.find(t => t.id === ref.trackId), k = t?.keys.find(k => Math.abs(k.time - ref.time) < 1e-8);
      return t && k ? [{ track: t, fromTime: k.time, toTime: k.time, value: k.value }] : [];
    });
    e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId);
    drag.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, bounds, original, changes: original, moved: false };
  };
  const moveKeyDrag = (e: PointerEvent<SVGSVGElement>) => {
    const active = drag.current; if (!active || active.pointerId !== e.pointerId) return false;
    const box = e.currentTarget.getBoundingClientRect(), dx = (e.clientX - active.x) * W / box.width, dy = (e.clientY - active.y) * H / box.height;
    if (!active.moved && Math.hypot(dx, dy) < 3) return true;
    active.moved = true;
    const dt = moveAxes === 'value' ? 0 : Math.max(-Math.min(...active.original.map(k => k.fromTime)), Math.round(dx / (W - PAD * 2) * (active.bounds.right - active.bounds.left) * fps) / fps);
    const dv = moveAxes === 'time' ? 0 : -dy / (H - PAD * 2) * (active.bounds.high - active.bounds.low);
    active.changes = active.original.map(k => ({ ...k, toTime: Math.max(0, k.fromTime + dt), value: Math.round(clamp(k.value + dv, k.track.min ?? -Infinity, k.track.max ?? Infinity) * 1000) / 1000 }));
    setPreview(active.changes); onPreviewKeys(active.changes); return true;
  };
  const finishKeyDrag = () => {
    const active = drag.current; if (!active) return;
    drag.current = null; setPreview([]); onPreviewKeys(null);
    if (active.moved && onEditKeys(active.changes)) {
      setSelectedKeys(active.changes.map(k => ({ trackId: k.track.id, time: k.toTime })));
      const primary = active.changes.find(k => k.track.id === track.id && k.fromTime === selectedTime);
      if (primary) setSelectedTime(primary.toTime);
    }
  };
  const pathFor = (item: GraphTrack) => {
    const points = shownKeys(item), path: string[] = [];
    points.forEach((a, index) => {
      const b = points[index + 1]; if (!b) return;
      const c = a.curve; path.push(`M${sx(a.time)},${sy(a.value)}`);
      if (c.type === 'stepped') path.push(`L${sx(b.time)},${sy(a.value)} L${sx(b.time)},${sy(b.value)}`);
      else if (c.type === 'linear') path.push(`L${sx(b.time)},${sy(b.value)}`);
      else for (let sample = 1; sample <= 10; sample++) {
        // Match the runtime's ten-segment easing approximation, including overshoot.
        const t = sample / 10, u = 1 - t;
        const x = 3 * u * u * t * c.cx1 + 3 * u * t * t * c.cx2 + t * t * t;
        const y = 3 * u * u * t * c.cy1 + 3 * u * t * t * c.cy2 + t * t * t;
        path.push('L' + sx(a.time + (b.time - a.time) * x) + ',' + sy(a.value + (b.value - a.value) * y));
      }
    }); return path.join(' ');
  };
  const selectTrack = (id: string) => { setChosenId(id); setSelectedTime(null); setSelectedKeys([]); setPreview([]); setCurvePreview(null); };
  const selectedIndex = keys.findIndex(key => key.time === selectedTime), selected = keys[selectedIndex];
  const side = selectedIndex === 0 ? 'out' : selectedIndex === keys.length - 1 ? 'in' : curveSide;
  const segmentIndex = selectedIndex < 0 ? -1 : side === 'in' ? selectedIndex - 1 : selectedIndex;
  const a = segmentIndex >= 0 ? keys[segmentIndex] : undefined, b = segmentIndex >= 0 ? keys[segmentIndex + 1] : undefined;
  const shownCurve = a && curvePreview?.time === a.time ? curvePreview.curve : a?.curve;
  const applyCurve = (curve: Curve) => { if (a && b) { setView(bounds); onCurve(track, a.time, curve); } };
  const handles = ([2, 1] as const).flatMap(handle => {
    const start = handle === 1 ? selectedIndex : selectedIndex - 1;
    const left = keys[start], right = keys[start + 1];
    if (!selected || !left || !right) return [];
    const curve = curvePreview?.time === left.time ? curvePreview.curve : left.curve;
    return curve.type === 'stepped' ? [] : [{ handle, a: left, b: right, curve: curve.type === 'bezier' ? curve : BEZIER }];
  });
  const cancelTangent = () => { tangentDrag.current = null; setCurvePreview(null); onPreviewCurve(null); };
  const moveHandle = (e: PointerEvent<SVGCircleElement>) => {
    const active = tangentDrag.current; if (!active) return;
    const { a, b } = active;
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const x = (e.clientX - box.left) * W / box.width, y = (e.clientY - box.top) * H / box.height;
    const cx = clamp((x - sx(a.time)) / (sx(b.time) - sx(a.time)), 0, 1);
    const cy = Math.abs(b.value - a.value) < 1e-10 ? (active.handle === 1 ? active.curve.cy1 : active.curve.cy2)
      : (valueAtY(y) - a.value) / (b.value - a.value);
    active.curve = active.handle === 1 ? { ...active.curve, cx1: Math.min(cx, active.curve.cx2), cy1: cy }
      : { ...active.curve, cx2: Math.max(cx, active.curve.cx1), cy2: cy };
    active.moved = true;
    setCurvePreview({ time: active.time, curve: active.curve });
    onPreviewCurve({ track: active.track, time: active.time, curve: active.curve });
  };
  return <div className="graph-panel maya-graph" tabIndex={0} onKeyDown={e => {
    if ((e.target as HTMLElement).matches('input,select,textarea')) return;
    if ((e.ctrlKey || e.metaKey) && ['c', 'x', 'v'].includes(e.key.toLowerCase())) {
      e.preventDefault(); e.stopPropagation();
      if (e.key.toLowerCase() === 'v') pasteSelection();
      else if (e.key.toLowerCase() === 'c') copySelection();
      else if (copySelection()) deleteSelection();
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); deleteSelection(); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelTangent(); cancelKeyDrag(); setSelectionBox(null); setBoxZoom(null); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && tangentDrag.current) {
      e.preventDefault(); e.stopPropagation(); cancelTangent(); return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); e.stopPropagation();
      setSelectedKeys(visibleTracks.flatMap(t => t.keys.map(k => ({ trackId: t.id, time: k.time })))); return; }
    if (e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); focusKey(); }
    if (e.key.toLowerCase() === 'a') { e.preventDefault(); e.stopPropagation(); setView(null); }
  }}>
    <div className="graph-navigation" aria-label="Graph view controls">
      <button title="Frame all visible curves (A)" onClick={() => setView(null)}>Frame all</button>
      <button title="Frame active channel" onClick={() => setView(fitGraph([track], fps))}>Frame curve</button>
      <button title="Focus selected key (F)" disabled={selectedTime === null} onClick={focusKey}>Focus key</button>
      <button aria-label="Zoom graph in" onClick={() => setView(zoomGraph(bounds, .5, .5, .75, .75))}>+</button>
      <button aria-label="Zoom graph out" onClick={() => setView(zoomGraph(bounds, .5, .5, 1.333, 1.333))}>−</button>
      <button aria-pressed={easing} onClick={() => setEasing(v => !v)}>Easing handles</button>
      <span>Drag: select keys | Shift: add | Alt+Shift-drag: box zoom</span>
    </div>
    <div className="graph-toolbar">
      <label>Move<select aria-label="Graph move axes" value={moveAxes} onChange={e => setMoveAxes(e.target.value as typeof moveAxes)}>
        <option value="both">Time + value</option><option value="time">Time only</option><option value="value">Value only</option></select></label>
      <span className="graph-selection-count" role="status">{selectedKeys.length} keys selected</span>
      <button className="graph-icon-button" aria-label="Copy" disabled={!selectedKeys.length} title="Copy selected timeline keys (Ctrl+C)" onClick={copySelection}>⧉</button>
      <button className="graph-icon-button" aria-label="Paste" disabled={!canPaste} title="Paste copied keys at current frame (Ctrl+V)" onClick={pasteSelection}>▣</button>
      <label><select aria-label="Graph paste mode" title="Paste mode" value={pasteMode} onChange={e => onPasteMode(e.target.value as GraphPasteMode)}>
        <option value="merge">Empty frames</option><option value="replace">Replace matching</option><option value="insert">Insert time</option>
      </select></label>
      <button className="graph-icon-button" aria-label="Delete" disabled={!selectedKeys.length} title="Delete selected timeline keys (Delete)" onClick={deleteSelection}>×</button>
      {deformVertexCount > 0 && <label>Vertex<input aria-label="Graph deform vertex" type="number" min={1}
        max={deformVertexCount} value={Math.min(deformVertex, deformVertexCount - 1) + 1} onChange={e => {
          const next = Number(e.target.value); if (Number.isInteger(next) && next >= 1 && next <= deformVertexCount) {
            onDeformVertex?.(next - 1); selectTrack(''); } }} /></label>}
      <label>Channel<select aria-label="Graph property" value={track.id} onChange={e => selectTrack(e.target.value)}>
        {tracks.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      <label>Curve<select aria-label="Graph curve type" value={shownCurve?.type ?? 'linear'} disabled={!a || !b}
        onChange={e => applyCurve(e.target.value === 'bezier' ? BEZIER : { type: e.target.value as 'linear' | 'stepped' })}>
        <option value="linear">Linear</option><option value="stepped">Stepped</option><option value="bezier">Bézier</option>
      </select></label>
      <select aria-label="Graph curve side" title="Edit the segment before or after the selected key" value={side} disabled={selectedIndex <= 0 || selectedIndex === keys.length - 1}
        onChange={e => setCurveSide(e.target.value as 'in' | 'out')}><option value="in">Incoming</option><option value="out">Outgoing</option></select>
      <select aria-label="Graph easing preset" title="Easing for the chosen segment" disabled={!a || !b} value="" onChange={e => {
        const presets: Record<string, Bezier> = { smooth: { type: 'bezier', cx1: 1 / 3, cy1: 0, cx2: 2 / 3, cy2: 1 },
          in: { type: 'bezier', cx1: .42, cy1: 0, cx2: 1, cy2: 1 }, out: { type: 'bezier', cx1: 0, cy1: 0, cx2: .58, cy2: 1 } };
        if (presets[e.target.value]) applyCurve(presets[e.target.value]);
      }}><option value="" disabled>Easing…</option><option value="smooth">Smooth</option><option value="in">Ease in</option><option value="out">Ease out</option></select>
      {selected && <label>Value<input aria-label="Graph key value" type="number" step="any"
        key={`${track.id}-${selected.time}-${selected.value}`} defaultValue={selected.value}
        onBlur={e => { const value = Number(e.target.value); if (e.target.value && value !== selected.value) onChange(track, selected.time, value); }}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>}
    </div>
    <div className="graph-body">
      <div className="graph-channel-list" aria-label="Graph channels">
        <div className="graph-channel-tools">
          <button aria-label="Show all curves" title="Draw every curve of the selection" aria-pressed={shown === null}
            onClick={() => { setShown(null); setView(null); }}>All</button>
          <button aria-label="Fold all channel groups" title="Fold all" onClick={() => setCollapsed(groups.map(group => group.name))}>⊟</button>
          <button aria-label="Unfold all channel groups" title="Unfold all" onClick={() => setCollapsed([])}>⊞</button>
        </div>
        {groups.map(group => {
          const ids = group.items.map(({ track: item }) => item.id), open = !collapsed.includes(group.name);
          const drawn = ids.filter(isShown).length, holdsActive = ids.includes(track.id);
          return <div className="graph-channel-group" key={group.name} role="group" aria-label={`${group.name} channels`}>
            <div className={`graph-channel-group-header${holdsActive ? ' has-active' : ''}`}>
              <button className="graph-channel-disclosure" aria-label={`${open ? 'Fold' : 'Unfold'} ${group.name}`} aria-expanded={open}
                onClick={() => setCollapsed(names => names.includes(group.name) ? names.filter(name => name !== group.name) : [...names, group.name])}>{open ? '▾' : '▸'}</button>
              <input type="checkbox" aria-label={`Show ${group.name} curves`} checked={drawn === ids.length}
                ref={el => { if (el) el.indeterminate = drawn > 0 && drawn < ids.length; }}
                onChange={e => setVisibility(ids, e.target.checked)} />
              <button className="graph-channel-group-name" title={`Show only the ${group.name} curves (Ctrl/Shift-click adds them)`}
                onClick={e => chooseGroup(ids, e.ctrlKey || e.metaKey || e.shiftKey)}>
                <span>{group.name}</span><small>{drawn === ids.length ? ids.length : `${drawn}/${ids.length}`}</small></button>
            </div>
            {open && group.items.map(({ track: item, label }) => <div className="graph-channel-row" key={item.id}>
              <input type="checkbox" aria-label={`Show ${item.label} curve`} checked={isShown(item.id)} onChange={e => setVisibility([item.id], e.target.checked)} />
              <button className={item.id === track.id ? 'active' : ''} aria-pressed={item.id === track.id} title={`${item.label} — click to show only this curve (Ctrl/Shift-click adds it)`}
                onClick={e => chooseChannel(item, e.ctrlKey || e.metaKey || e.shiftKey)}>
                <i style={{ background: colorFor(item) }} />{label}</button></div>)}
          </div>;
        })}
      </div>
      <div className="graph-canvas-area" ref={area}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Selected bone value curves" data-view={JSON.stringify(bounds)}
          onContextMenu={e => e.preventDefault()} onPointerDown={e => {
            e.preventDefault(); e.currentTarget.closest<HTMLElement>('.maya-graph')?.focus();
            if (e.button === 1 || e.button === 2) { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
              navigation.current = { x: e.clientX, y: e.clientY, view: bounds, zoom: e.altKey }; return; }
            if (e.target !== e.currentTarget && (e.target as Element).tagName !== 'rect') return;
            const box = e.currentTarget.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
            e.currentTarget.setPointerCapture(e.pointerId);
            if (e.altKey && e.shiftKey) setBoxZoom({ x, y, endX: x, endY: y });
            else setSelectionBox({ x, y, endX: x, endY: y, additive: e.shiftKey || e.ctrlKey || e.metaKey });
          }} onPointerMove={e => {
            if (moveKeyDrag(e)) return;
            if (scrub.current?.pointerId === e.pointerId) { scrubAt(e.clientX, e.currentTarget, scrub.current.bounds); return; }
            const nav = navigation.current;
            if (nav) { const dx = e.clientX - nav.x, dy = e.clientY - nav.y;
              if (nav.zoom) setView(zoomGraph(nav.view, .5, .5, Math.exp(-dx * .01), Math.exp(dy * .01)));
              else { const dt = dx / (W - PAD * 2) * (nav.view.right - nav.view.left), dv = dy / (H - PAD * 2) * (nav.view.high - nav.view.low);
                setView({ left: nav.view.left - dt, right: nav.view.right - dt, low: nav.view.low + dv, high: nav.view.high + dv }); } }
            if (selectionBox) { const box = e.currentTarget.getBoundingClientRect(); setSelectionBox({ ...selectionBox, endX: (e.clientX - box.left) * W / box.width, endY: (e.clientY - box.top) * H / box.height }); }
            if (boxZoom) { const box = e.currentTarget.getBoundingClientRect(); setBoxZoom({ ...boxZoom, endX: e.clientX - box.left, endY: e.clientY - box.top }); }
          }} onPointerUp={e => { finishKeyDrag();
            if (selectionBox) {
              const x0 = Math.min(selectionBox.x, selectionBox.endX), x1 = Math.max(selectionBox.x, selectionBox.endX);
              const y0 = Math.min(selectionBox.y, selectionBox.endY), y1 = Math.max(selectionBox.y, selectionBox.endY);
              const found = visibleTracks.flatMap(t => t.keys.filter(k => sx(k.time) >= x0 && sx(k.time) <= x1 && sy(k.value) >= y0 && sy(k.value) <= y1).map(k => ({ trackId: t.id, time: k.time })));
              const next = selectionBox.additive ? [...selectedKeys, ...found.filter(k => !selectedKeys.some(old => sameKey(k, old)))] : found;
              setSelectedKeys(next); if (next.length) { setChosenId(next[0].trackId); setSelectedTime(next[0].time); }
              else setSelectedTime(null); setSelectionBox(null);
            }
            if (scrub.current?.pointerId === e.pointerId) { scrubAt(e.clientX, e.currentTarget, scrub.current.bounds); scrub.current = null; } navigation.current = null;
            if (boxZoom && Math.abs(boxZoom.endX - boxZoom.x) > 6 && Math.abs(boxZoom.endY - boxZoom.y) > 6) {
              setView({ left: timeAtX(Math.min(boxZoom.x, boxZoom.endX)), right: timeAtX(Math.max(boxZoom.x, boxZoom.endX)),
                low: valueAtY(Math.max(boxZoom.y, boxZoom.endY)), high: valueAtY(Math.min(boxZoom.y, boxZoom.endY)) }); }
            setBoxZoom(null); if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
          }} onPointerCancel={() => { cancelKeyDrag(); setSelectionBox(null); scrub.current = null; navigation.current = null; setBoxZoom(null); }} onLostPointerCapture={() => { scrub.current = null; }}>
          <g className="graph-ruler" aria-label="Graph frame ruler" onPointerDown={beginScrub}>
            <rect className="graph-ruler-background" x={PAD} y={0} width={W - PAD * 2} height={27} />
            {ticks.map(frame => <g key={frame}><line x1={sx(frame / fps)} x2={sx(frame / fps)} y1={22} y2={27} />
              <text x={sx(frame / fps) + 3} y={16}>{Number(frame.toPrecision(4))}</text></g>)}
            {sx(time) >= PAD && sx(time) <= W - PAD && <g aria-label="Current frame handle">
              <rect className="graph-time-label" x={sx(time) - 19} y={1} width={38} height={24} rx={3} />
              <text className="graph-current-frame" x={sx(time)} y={17}>{Math.round(time * fps)}</text>
            </g>}
          </g>
          <defs><clipPath id="graph-plot-clip"><rect x={PAD - 8} y={PAD - 8} width={W - PAD * 2 + 16} height={H - PAD * 2 + 16} /></clipPath></defs>
          <rect x={PAD} y={PAD} width={W - PAD * 2} height={H - PAD * 2} />
          <g className="graph-grid" aria-hidden="true" style={{ pointerEvents: 'none' }}>
            {ticks.map(frame => <g key={frame}><line x1={sx(frame / fps)} x2={sx(frame / fps)} y1={PAD} y2={H - PAD} />
              <text x={sx(frame / fps) + 3} y={H - 8}>{Number(frame.toPrecision(4))}</text></g>)}
            {valueTicks.map(value => <g key={value}><line x1={PAD} x2={W - PAD} y1={sy(value)} y2={sy(value)} />
              <text x={2} y={sy(value) + 4}>{Number(value.toPrecision(4))}</text></g>)}
          </g>
          <g clipPath="url(#graph-plot-clip)">
          {[...visibleTracks.filter(item => item.id !== track.id), ...visibleTracks.filter(item => item.id === track.id)].map(item => <path key={item.id} d={pathFor(item)}
            className={item.id === track.id ? 'selected-curve' : 'other-curve'}
            style={{ stroke: colorFor(item) }} onClick={() => selectTrack(item.id)} />)}
          <line className="graph-playhead-hit" aria-label="Drag current frame" x1={sx(time)} x2={sx(time)} y1={PAD} y2={H - PAD} onPointerDown={beginScrub} />
          <line className="graph-playhead" x1={sx(time)} x2={sx(time)} y1={PAD} y2={H - PAD} />
          {!preview.length && isShown(track.id) && handles.map(({ handle, a, b, curve }) => {
            const cx = handle === 1 ? curve.cx1 : curve.cx2, cy = handle === 1 ? curve.cy1 : curve.cy2;
            const key = handle === 1 ? a : b, hx = sx(a.time + (b.time - a.time) * cx), hy = sy(a.value + (b.value - a.value) * cy);
            return <g key={handle} className="graph-tangent"><line x1={sx(key.time)} y1={sy(key.value)} x2={hx} y2={hy} />
              <circle cx={hx} cy={hy} r={6} aria-label={handle === 1 ? 'Outgoing Bézier handle' : 'Incoming Bézier handle'}
                onPointerDown={e => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); setView(bounds);
                  setCurveSide(handle === 1 ? 'out' : 'in');
                  e.currentTarget.closest<HTMLElement>('.maya-graph')?.focus(); e.currentTarget.setPointerCapture(e.pointerId);
                  tangentDrag.current = { time: a.time, curve, handle, track, a, b, moved: false }; }} onPointerMove={moveHandle}
                onPointerUp={e => { const active = tangentDrag.current; cancelTangent();
                  if (active?.moved) onCurve(active.track, active.time, active.curve);
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}
                onPointerCancel={cancelTangent} onLostPointerCapture={() => { if (tangentDrag.current) cancelTangent(); }}>
                <title>{Math.abs(b.value - a.value) < 1e-10 ? 'Equal values: Spine easing stays flat. Move a key value to create an arc.' : `${handle === 1 ? 'Outgoing' : 'Incoming'} tangent · drag to shape · Esc to cancel`}</title>
              </circle></g>;
          })}
          {[...visibleTracks.filter(item => item.id !== track.id), ...visibleTracks.filter(item => item.id === track.id)].flatMap(item => shownKeys(item).map(key => <circle key={`${item.id}-${key.originalTime}`}
            className={(item.id === track.id ? 'graph-key' : 'other-key') + (selectedKeys.some(k => sameKey(k, { trackId: item.id, time: key.originalTime })) ? ' selected-key' : '')} cx={sx(key.time)} cy={sy(key.value)}
            r={selectedKeys.some(k => sameKey(k, { trackId: item.id, time: key.originalTime })) ? 5 : 3.5}
            aria-label={item.label + ' key at frame ' + Math.round(key.originalTime * fps)}
            onPointerDown={e => beginKeyDrag(e, item, key.originalTime)} />))}
          </g>
          {selectionBox && <rect className="graph-selection-box" x={Math.min(selectionBox.x, selectionBox.endX)} y={Math.min(selectionBox.y, selectionBox.endY)} width={Math.abs(selectionBox.endX - selectionBox.x)} height={Math.abs(selectionBox.endY - selectionBox.y)} />}
          {boxZoom && <rect className="graph-box-zoom" x={Math.min(boxZoom.x, boxZoom.endX)} y={Math.min(boxZoom.y, boxZoom.endY)} width={Math.abs(boxZoom.endX - boxZoom.x)} height={Math.abs(boxZoom.endY - boxZoom.y)} />}
        </svg>
      </div>
      {easing && <div className="graph-easing-inspector">{a && b ? <CurvePanel curve={shownCurve ?? BEZIER} frame={Math.round(a.time * fps)} nextFrame={Math.round(b.time * fps)} onChange={applyCurve} /> : <p>Select a key to edit its easing.</p>}</div>}
    </div>
    <p className="panel-help">Ruler / blue marker: scrub | Drag empty graph: select | Ctrl/Shift-click: toggle key | Ctrl+C/X/V: copy/cut/paste | Delete: remove | Esc: cancel drag</p>
  </div>;
}
