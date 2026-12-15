import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactElement } from 'react';
import type { Curve } from '../core/model';
import { HelpButton } from './HelpWindow';
import type { GraphTrack } from '../core/graph-tracks';
import { timelineIdentity, type GraphKeySelection, type GraphPasteMode } from '../core/graph-clipboard';
import { fitGraph, graphTicks, groupGraphTracks, zoomGraph, type GraphView } from './graph-view';
import { displayKeyFrame } from './playback';
import { CurvePanel } from './CurvePanel';
import { tangentCurves, type TangentMode } from '../core/graph-tangents';
import { GraphIcon, type GraphIconName } from './icons';

export interface GraphKeyEdit { track: GraphTrack; fromTime: number; toTime: number; value: number }
interface KeyRef { trackId: string; time: number }
const sameKey = (a: KeyRef, b: KeyRef) => a.trackId === b.trackId && Math.abs(a.time - b.time) < 1e-8;
const timelineId = (track: GraphTrack) => { const { field, coordinate, ...rest } = track.target as Record<string, unknown>; return JSON.stringify(rest); };
interface Props {
  selection: GraphKeySelection[]; onSelection(selection: GraphKeySelection[]): void;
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
  /** Several curve changes committed as one Undo step (tangent buttons acting on every selected key). */
  onCurves(edits: { track: GraphTrack; time: number; curve: Curve }[]): void;
}
type Bezier = Extract<Curve, { type: 'bezier' }>;
const BEZIER: Bezier = { type: 'bezier', cx1: 1 / 3, cy1: 1 / 3, cx2: 2 / 3, cy2: 2 / 3 };
const PAD = 32;
const CANVAS_KEY_THRESHOLD = 300;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

const TANGENTS: { mode: TangentMode; icon: GraphIconName; label: string; hint: string }[] = [
  { mode: 'auto', icon: 'tangentAuto', label: 'Auto tangents', hint: 'Auto: smooth through each selected key, level at peaks and valleys' },
  { mode: 'flat', icon: 'tangentFlat', label: 'Flat tangents', hint: 'Flat: level tangents at the selected keys (eases in and out)' },
  { mode: 'linear', icon: 'tangentLinear', label: 'Linear tangents', hint: 'Linear: straight lines into and out of the selected keys' },
  { mode: 'step', icon: 'tangentStep', label: 'Stepped tangents', hint: 'Step: hold each selected key until the next one' },
];
const MOVE_AXES: { value: 'both' | 'time' | 'value'; icon: GraphIconName; label: string }[] = [
  { value: 'both', icon: 'moveBoth', label: 'Move time and value' },
  { value: 'time', icon: 'moveTime', label: 'Move time only' },
  { value: 'value', icon: 'moveValue', label: 'Move value only' },
];
const PASTE_MODES: { value: GraphPasteMode; icon: GraphIconName; label: string }[] = [
  { value: 'merge', icon: 'pasteMerge', label: 'Paste into empty frames' },
  { value: 'replace', icon: 'pasteReplace', label: 'Paste replacing matching keys' },
  { value: 'insert', icon: 'pasteInsert', label: 'Paste inserting time' },
];
const EASE_PRESETS: { icon: GraphIconName; label: string; curve: Curve }[] = [
  { icon: 'easeSmooth', label: 'Ease smooth', curve: { type: 'bezier', cx1: 1 / 3, cy1: 0, cx2: 2 / 3, cy2: 1 } },
  { icon: 'easeIn', label: 'Ease in', curve: { type: 'bezier', cx1: .42, cy1: 0, cx2: 1, cy2: 1 } },
  { icon: 'easeOut', label: 'Ease out', curve: { type: 'bezier', cx1: 0, cy1: 0, cx2: .58, cy2: 1 } },
  { icon: 'tangentLinear', label: 'Linear segment', curve: { type: 'linear' } },
  { icon: 'tangentStep', label: 'Stepped segment', curve: { type: 'stepped' } },
];
const HELP = ['Drag empty graph: select keys · Shift/Ctrl: add or toggle', 'Alt+Shift-drag: box zoom · Middle-drag: pan · Wheel: zoom (Shift/Alt: one axis)',
  'Ruler or blue marker: scrub · A: frame all · F: focus key', 'Ctrl+C / X / V: copy, cut, paste · Delete: remove · Esc: cancel drag'].join('\n');

/** An icon-only toolbar button; the label is its accessible name, the hint its tooltip. */
function ToolButton({ icon, label, hint, onClick, disabled, pressed }: { icon: GraphIconName; label: string; hint: string;
  onClick(): void; disabled?: boolean; pressed?: boolean }) {
  return <button type="button" className="graph-tool" aria-label={label} title={hint} disabled={disabled} aria-pressed={pressed}
    onClick={onClick}><GraphIcon name={icon} /></button>;
}

export function GraphPanel({ selection, onSelection, tracks, fps, time, canPaste, pasteMode, onPasteMode, deformVertexCount = 0, deformVertex = 0,
  onDeformVertex, onSeek, onChange, onCurve, onPreviewCurve, onEditKeys, onPreviewKeys,
  onCopyKeys, onDeleteKeys, onPasteKeys, onCurves }: Props) {
  const [chosenId, setChosenId] = useState('');
  const [selectedTime, setSelectedTime] = useState<number | null>(null);
  const [preview, setPreview] = useState<GraphKeyEdit[]>([]);
  const trackById = useMemo(() => new Map(tracks.map(t => [t.id, t])), [tracks]);
  const selectionRefs = () => {
    if (!selection.length) return [];
    const wholeByIdentity = new Map<string, number[]>();
    const exactByTrackId = new Map<string, number[]>();
    for (const item of selection) {
      if (item.whole) {
        const id = timelineIdentity(item.target);
        const list = wholeByIdentity.get(id);
        if (list) list.push(item.time); else wholeByIdentity.set(id, [item.time]);
      } else {
        const id = JSON.stringify(item.target);
        const list = exactByTrackId.get(id);
        if (list) list.push(item.time); else exactByTrackId.set(id, [item.time]);
      }
    }
    const result: KeyRef[] = [];
    for (const item of tracks) {
      const wholeTimes = wholeByIdentity.get(timelineIdentity(item.target));
      const exactTimes = exactByTrackId.get(item.id);
      if (!wholeTimes && !exactTimes) continue;
      for (const key of item.keys) {
        if (wholeTimes?.some(t => Math.abs(t - key.time) < 1e-8) || exactTimes?.some(t => Math.abs(t - key.time) < 1e-8)) {
          result.push({ trackId: item.id, time: key.time });
        }
      }
    }
    return result;
  };
  const [selectedKeys, setSelectedKeysState] = useState<KeyRef[]>(selectionRefs);
  const setSelectedKeys = (refs: KeyRef[]) => {
    setSelectedKeysState(refs);
    onSelection(refs.flatMap(ref => { const item = trackById.get(ref.trackId); return item ? [{ target: item.target, time: ref.time }] : []; }));
  };
  const [moveAxes, setMoveAxes] = useState<'both' | 'time' | 'value'>('both');
  const [selectionBox, setSelectionBox] = useState<{ x: number; y: number; endX: number; endY: number; additive: boolean } | null>(null);
  const [curvePreview, setCurvePreview] = useState<{ time: number; curve: Bezier } | null>(null);
  const [size, setSize] = useState({ width: 1000, height: 220 });
  const [view, setView] = useState<GraphView | null>(null);
  // Ids of the curves drawn; null means every keyed channel of the selection (the state after selecting bones).
  const [shown, setShown] = useState<string[] | null>(null);
  const [collapsed, setCollapsed] = useState<string[]>(() => {
    const initialGroups = groupGraphTracks(tracks.filter(item => item.keys.length > 0));
    return initialGroups.length > 20 ? initialGroups.map(g => g.name) : [];
  });
  const [easing, setEasing] = useState(false);
  const [curveSide, setCurveSide] = useState<'in' | 'out'>('out');
  const [boxZoom, setBoxZoom] = useState<{ x: number; y: number; endX: number; endY: number } | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const navigation = useRef<{ x: number; y: number; view: GraphView; zoom: boolean } | null>(null);
  const scrub = useRef<{ pointerId: number; bounds: GraphView } | null>(null);
  const wheelHandler = useRef<(e: WheelEvent) => void>(() => {});
  const drag = useRef<{ pointerId: number; x: number; y: number; bounds: GraphView;
    original: GraphKeyEdit[]; changes: GraphKeyEdit[]; moved: boolean } | null>(null);
  const tangentDrag = useRef<{ time: number; curve: Bezier; handle: 1 | 2; track: GraphTrack;
    a: GraphTrack['keys'][number]; b: GraphTrack['keys'][number]; moved: boolean } | null>(null);
  const clearPreview = useRef(onPreviewCurve); clearPreview.current = onPreviewCurve;
  useEffect(() => () => { clearPreview.current(null); }, []);
  const keyedTracks = useMemo(() => tracks.filter(item => item.keys.length > 0), [tracks]);
  const colorById = useMemo(
    () => new Map(keyedTracks.map((item, index) => [item.id, `hsl(${(index * 47 + 38) % 360} 80% 66%)`])),
    [keyedTracks],
  );
  const track = trackById.get(chosenId) ?? keyedTracks[0] ?? tracks[0];
  const groups = useMemo(() => groupGraphTracks(keyedTracks), [keyedTracks]);
  const selectionSignature = useMemo(() => tracks.map(t => t.id).join('|'), [tracks]);
  useEffect(() => {
    setView(null); setSelectedTime(null); setShown(null);
    setCollapsed(groups.length > 20 ? groups.map(g => g.name) : []);
  }, [selectionSignature]);
  const sharedSignature = useMemo(() => JSON.stringify(selection), [selection]);
  useEffect(() => { setSelectedKeysState(selectionRefs()); }, [sharedSignature, selectionSignature]);
  useEffect(() => { setSelectedKeysState(current => { const valid = current.filter(ref => { const t = trackById.get(ref.trackId); return !!t && t.keys.some(k => Math.abs(k.time - ref.time) < 1e-8); }); return valid.length === current.length ? current : valid; }); }, [trackById]);
  useEffect(() => {
    const host = area.current; if (!host) return;
    const update = () => { const box = host.getBoundingClientRect();
      setSize({ width: Math.max(100, box.width), height: Math.max(90, box.height) }); };
    const observer = new ResizeObserver(update); observer.observe(host); update();
    const wheel = (e: WheelEvent) => { e.preventDefault(); wheelHandler.current(e); };
    host.addEventListener('wheel', wheel, { passive: false });
    return () => { observer.disconnect(); host.removeEventListener('wheel', wheel); };
  }, [!!track]);
  const shownSet = useMemo(() => shown === null ? null : new Set(shown), [shown]);
  const isShown = (id: string) => shownSet === null || shownSet.has(id);
  const visibleTracks = useMemo(
    () => shownSet === null ? keyedTracks : keyedTracks.filter(item => shownSet.has(item.id)),
    [keyedTracks, shownSet],
  );
  const orderedVisibleTracks = useMemo(() => {
    if (!track) return [];
    return [...visibleTracks.filter(item => item.id !== track.id), ...visibleTracks.filter(item => item.id === track.id)];
  }, [visibleTracks, track]);
  const totalVisibleKeys = useMemo(
    () => visibleTracks.reduce((sum, item) => sum + item.keys.length, 0),
    [visibleTracks],
  );
  const useCanvas = totalVisibleKeys > CANVAS_KEY_THRESHOLD;
  const propertyOptionsEl = useMemo(() => {
    // When hundreds of bones are selected (Space), keep the toolbar dropdown lean; the full list lives in Graph channels.
    const list = tracks.length > 200
      ? (track && !keyedTracks.slice(0, 120).some(t => t.id === track.id) ? [track, ...keyedTracks.slice(0, 120)] : keyedTracks.slice(0, 120))
      : tracks;
    return list.map(item => <option key={item.id} value={item.id}>{item.label}</option>);
  }, [tracks, keyedTracks, track?.id]);
  const selectedTimesByTrack = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const ref of selectedKeys) {
      const list = map.get(ref.trackId);
      if (list) list.push(ref.time); else map.set(ref.trackId, [ref.time]);
    }
    return map;
  }, [selectedKeys]);
  const W = size.width, H = size.height;
  const autoBounds = useMemo(() => fitGraph(visibleTracks, fps), [visibleTracks, fps]);
  const bounds = view ?? autoBounds;
  const { left, right, low, high } = bounds;
  const ticks = useMemo(() => graphTicks(left * fps, right * fps, Math.max(2, (W - PAD * 2) / 80)), [left, right, fps, W]);
  const valueTicks = useMemo(() => graphTicks(low, high, Math.max(2, (H - PAD * 2) / 35)), [low, high, H]);
  const sx = (t: number) => PAD + (t - left) / (right - left) * (W - PAD * 2);
  const sy = (v: number) => H - PAD - (v - low) / (high - low) * (H - PAD * 2);
  const valueAtY = (y: number) => low + (H - PAD - y) / (H - PAD * 2) * (high - low);
  const timeAtX = (x: number) => left + (x - PAD) / (W - PAD * 2) * (right - left);

  const selectTrack = (id: string) => { setChosenId(id); setSelectedTime(null); setSelectedKeys([]); setPreview([]); setCurvePreview(null); };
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
  const beginKeyDrag = (e: PointerEvent<Element>, item: GraphTrack, keyTime: number) => {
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
    const svg = e.currentTarget instanceof SVGSVGElement ? e.currentTarget : (e.currentTarget as SVGElement).ownerSVGElement!;
    svg.setPointerCapture(e.pointerId);
    drag.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, bounds, original, changes: original, moved: false };
  };
  const plotHandlersRef = useRef({ selectTrack, beginKeyDrag, chooseChannel, chooseGroup, setVisibility });
  plotHandlersRef.current = { selectTrack, beginKeyDrag, chooseChannel, chooseGroup, setVisibility };

  const channelListEl = useMemo(() => {
    if (!track) return null;
    const collapsedSet = new Set(collapsed);
    return <div className="graph-channel-list" aria-label="Graph channels">
      <div className="graph-channel-tools">
        <button aria-label="Show all curves" title="Draw every curve of the selection" aria-pressed={shownSet === null}
          onClick={() => { setShown(null); setView(null); }}>All</button>
        <button aria-label="Fold all channel groups" title="Fold all" onClick={() => setCollapsed(groups.map(group => group.name))}>⊟</button>
        <button aria-label="Unfold all channel groups" title="Unfold all" onClick={() => setCollapsed([])}>⊞</button>
      </div>
      {groups.map(group => {
        const ids = group.items.map(({ track: item }) => item.id), open = !collapsedSet.has(group.name);
        const drawn = shownSet === null ? ids.length : ids.filter(id => shownSet.has(id)).length;
        const holdsActive = ids.includes(track.id);
        return <div className="graph-channel-group" key={group.name} role="group" aria-label={`${group.name} channels`}>
          <div className={`graph-channel-group-header${holdsActive ? ' has-active' : ''}`}>
            <button className="graph-channel-disclosure" aria-label={`${open ? 'Fold' : 'Unfold'} ${group.name}`} aria-expanded={open}
              onClick={() => setCollapsed(names => names.includes(group.name) ? names.filter(name => name !== group.name) : [...names, group.name])}>{open ? '▾' : '▸'}</button>
            <input type="checkbox" aria-label={`Show ${group.name} curves`} checked={drawn === ids.length}
              ref={el => { if (el) el.indeterminate = drawn > 0 && drawn < ids.length; }}
              onChange={e => plotHandlersRef.current.setVisibility(ids, e.target.checked)} />
            <button className="graph-channel-group-name" title={`Show only the ${group.name} curves (Ctrl/Shift-click adds them)`}
              onClick={e => plotHandlersRef.current.chooseGroup(ids, e.ctrlKey || e.metaKey || e.shiftKey)}>
              <span>{group.name}</span><small>{drawn === ids.length ? ids.length : `${drawn}/${ids.length}`}</small></button>
          </div>
          {open && group.items.map(({ track: item, label }) => <div className="graph-channel-row" key={item.id}>
            <input type="checkbox" aria-label={`Show ${item.label} curve`} checked={shownSet === null || shownSet.has(item.id)}
              onChange={e => plotHandlersRef.current.setVisibility([item.id], e.target.checked)} />
            <button className={item.id === track.id ? 'active' : ''} aria-pressed={item.id === track.id} title={`${item.label} — click to show only this curve (Ctrl/Shift-click adds it)`}
              onClick={e => plotHandlersRef.current.chooseChannel(item, e.ctrlKey || e.metaKey || e.shiftKey)}>
              <i style={{ background: colorById.get(item.id) }} />{label}</button></div>)}
        </div>;
      })}
    </div>;
  }, [groups, collapsed, shownSet, track?.id, colorById]);

  const rulerTicksEl = useMemo(() => {
    const scaleX = (t: number) => PAD + (t - left) / (right - left) * (W - PAD * 2);
    return ticks.map(frame => <g key={frame}><line x1={scaleX(frame / fps)} x2={scaleX(frame / fps)} y1={22} y2={27} />
      <text x={scaleX(frame / fps) + 3} y={16}>{Number(frame.toPrecision(4))}</text></g>);
  }, [ticks, left, right, fps, W]);

  const gridEl = useMemo(() => {
    const scaleX = (t: number) => PAD + (t - left) / (right - left) * (W - PAD * 2);
    const scaleY = (v: number) => H - PAD - (v - low) / (high - low) * (H - PAD * 2);
    return <g className="graph-grid" aria-hidden="true" style={{ pointerEvents: 'none' }}>
      {ticks.map(frame => <g key={frame}><line x1={scaleX(frame / fps)} x2={scaleX(frame / fps)} y1={PAD} y2={H - PAD} />
        <text x={scaleX(frame / fps) + 3} y={H - 8}>{Number(frame.toPrecision(4))}</text></g>)}
      {valueTicks.map(value => <g key={value}><line x1={PAD} x2={W - PAD} y1={scaleY(value)} y2={scaleY(value)} />
        <text x={2} y={scaleY(value) + 4}>{Number(value.toPrecision(4))}</text></g>)}
    </g>;
  }, [ticks, valueTicks, left, right, low, high, fps, W, H]);

  // When many keys are visible (e.g. Space selecting all bones), paint background curves & dots on a 2D canvas
  // independently of `time` so 60 FPS playback never re-rasterizes thousands of SVG nodes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const tw = Math.max(1, Math.round(W * dpr)), th = Math.max(1, Math.round(H * dpr));
    if (canvas.width !== tw || canvas.height !== th) { canvas.width = tw; canvas.height = th; }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!useCanvas || !track) return;
    const scaleX = (t: number) => PAD + (t - left) / (right - left) * (W - PAD * 2);
    const scaleY = (v: number) => H - PAD - (v - low) / (high - low) * (H - PAD * 2);
    const hasPreview = preview.length > 0 || curvePreview !== null;
    const activeTimelineId = curvePreview ? timelineId(track) : '';
    const previewByTrack = hasPreview && preview.length ? new Map<string, GraphKeyEdit[]>() : null;
    if (previewByTrack) {
      for (const edit of preview) {
        const list = previewByTrack.get(edit.track.id);
        if (list) list.push(edit); else previewByTrack.set(edit.track.id, [edit]);
      }
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD - 8, PAD - 8, W - PAD * 2 + 16, H - PAD * 2 + 16);
    ctx.clip();
    ctx.lineWidth = 1.2;
    for (const item of orderedVisibleTracks) {
      if (item.id === track.id) continue;
      const itemEdits = previewByTrack?.get(item.id);
      const points = !hasPreview ? item.keys : item.keys.map(key => {
        const changed = itemEdits?.find(edit => Math.abs(edit.fromTime - key.time) < 1e-8);
        const moved = changed ?? preview.find(edit => timelineId(edit.track) === timelineId(item) && Math.abs(edit.fromTime - key.time) < 1e-8);
        return {
          ...key, time: moved?.toTime ?? key.time, value: changed?.value ?? key.value,
          curve: curvePreview && timelineId(item) === activeTimelineId && curvePreview.time === key.time ? curvePreview.curve : key.curve,
        };
      }).sort((a, b) => a.time - b.time);
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = colorById.get(item.id) ?? '#e9a448';
      ctx.beginPath();
      for (let index = 0; index + 1 < points.length; index++) {
        const a = points[index], b = points[index + 1], c = a.curve;
        const ax = scaleX(a.time), ay = scaleY(a.value), bx = scaleX(b.time), by = scaleY(b.value);
        if (bx < PAD - 12 || ax > W - PAD + 12) continue;
        ctx.moveTo(ax, ay);
        if (c.type === 'stepped') { ctx.lineTo(bx, ay); ctx.lineTo(bx, by); }
        else if (c.type === 'linear') ctx.lineTo(bx, by);
        else for (let sample = 1; sample <= 8; sample++) {
          const t = sample / 8, u = 1 - t;
          const x = 3 * u * u * t * c.cx1 + 3 * u * t * t * c.cx2 + t * t * t;
          const y = 3 * u * u * t * c.cy1 + 3 * u * t * t * c.cy2 + t * t * t;
          ctx.lineTo(scaleX(a.time + (b.time - a.time) * x), scaleY(a.value + (b.value - a.value) * y));
        }
      }
      ctx.stroke();
    }
    // Paint background key dots in two batched passes (unselected, then selected).
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = '#b8b8b8';
    ctx.beginPath();
    const selectedDots: [number, number][] = [];
    for (const item of orderedVisibleTracks) {
      if (item.id === track.id) continue;
      const selectedTimes = selectedTimesByTrack.get(item.id);
      for (const key of item.keys) {
        const x = scaleX(key.time), y = scaleY(key.value);
        if (x < PAD - 8 || x > W - PAD + 8 || y < PAD - 8 || y > H - PAD + 8) continue;
        if (selectedTimes?.some(t => Math.abs(t - key.time) < 1e-8)) selectedDots.push([x, y]);
        else { ctx.moveTo(x + 2.5, y); ctx.arc(x, y, 2.5, 0, Math.PI * 2); }
      }
    }
    ctx.fill();
    if (selectedDots.length) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ff5f7c';
      ctx.strokeStyle = '#222222';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (const [x, y] of selectedDots) { ctx.moveTo(x + 4.5, y); ctx.arc(x, y, 4.5, 0, Math.PI * 2); }
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }, [useCanvas, orderedVisibleTracks, track, preview, curvePreview, selectedTimesByTrack, left, right, low, high, W, H, colorById]);

  const curvesAndKeys = useMemo(() => {
    if (!track) return { curves: null, keys: null };
    const scaleX = (t: number) => PAD + (t - left) / (right - left) * (W - PAD * 2);
    const scaleY = (v: number) => H - PAD - (v - low) / (high - low) * (H - PAD * 2);
    const hasPreview = preview.length > 0 || curvePreview !== null;
    const activeTimelineId = curvePreview ? timelineId(track) : '';
    const resolveKeys = (item: GraphTrack) => {
      if (!hasPreview) return item.keys.map(k => ({ ...k, originalTime: k.time }));
      const itemTimeline = timelineId(item);
      return item.keys.map(key => {
        const changed = preview.find(edit => edit.track.id === item.id && Math.abs(edit.fromTime - key.time) < 1e-8);
        const moved = changed ?? preview.find(edit => timelineId(edit.track) === itemTimeline && Math.abs(edit.fromTime - key.time) < 1e-8);
        return {
          ...key, originalTime: key.time, time: moved?.toTime ?? key.time, value: changed?.value ?? key.value,
          curve: curvePreview && itemTimeline === activeTimelineId && curvePreview.time === key.time ? curvePreview.curve : key.curve,
        };
      }).sort((a, b) => a.time - b.time);
    };
    const svgTracks = useCanvas ? orderedVisibleTracks.filter(item => item.id === track.id) : orderedVisibleTracks;
    const curves: ReactElement[] = [];
    const keyDots: ReactElement[] = [];
    for (const item of svgTracks) {
      const points = resolveKeys(item);
      const path: string[] = [];
      for (let index = 0; index + 1 < points.length; index++) {
        const a = points[index], b = points[index + 1], c = a.curve;
        path.push(`M${scaleX(a.time)},${scaleY(a.value)}`);
        if (c.type === 'stepped') path.push(`L${scaleX(b.time)},${scaleY(a.value)} L${scaleX(b.time)},${scaleY(b.value)}`);
        else if (c.type === 'linear') path.push(`L${scaleX(b.time)},${scaleY(b.value)}`);
        else for (let sample = 1; sample <= 10; sample++) {
          const t = sample / 10, u = 1 - t;
          const x = 3 * u * u * t * c.cx1 + 3 * u * t * t * c.cx2 + t * t * t;
          const y = 3 * u * u * t * c.cy1 + 3 * u * t * t * c.cy2 + t * t * t;
          path.push('L' + scaleX(a.time + (b.time - a.time) * x) + ',' + scaleY(a.value + (b.value - a.value) * y));
        }
      }
      const isActive = item.id === track.id;
      curves.push(<path key={item.id} d={path.join(' ')}
        className={isActive ? 'selected-curve' : 'other-curve'}
        style={{ stroke: colorById.get(item.id) }} onClick={() => plotHandlersRef.current.selectTrack(item.id)} />);
      const selectedTimes = selectedTimesByTrack.get(item.id);
      for (const key of points) {
        const isSelected = !!selectedTimes && selectedTimes.some(t => Math.abs(t - key.originalTime) < 1e-8);
        keyDots.push(<circle key={`${item.id}-${key.originalTime}`}
          className={(isActive ? 'graph-key' : 'other-key') + (isSelected ? ' selected-key' : '')}
          cx={scaleX(key.time)} cy={scaleY(key.value)} r={isSelected ? 5 : 3.5}
          aria-label={item.label + ' key at frame ' + displayKeyFrame(key.originalTime, fps)}
          onPointerDown={e => plotHandlersRef.current.beginKeyDrag(e, item, key.originalTime)} />);
      }
    }
    return { curves, keys: keyDots };
  }, [useCanvas, orderedVisibleTracks, track, preview, curvePreview, selectedTimesByTrack, left, right, low, high, W, H, fps, colorById]);

  if (!track) return <div className="graph-panel graph-empty">Select a bone to see its curves. Space selects all bones.</div>;
  const selectedTargets = (): GraphKeySelection[] => selectedKeys.flatMap(ref => {
    const item = trackById.get(ref.trackId);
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
    onSelection(pasted);
    setSelectedKeysState(pasted.map(item => ({ trackId: JSON.stringify(item.target), time: item.time })).filter(ref => trackById.has(ref.trackId)));
    setChosenId(JSON.stringify(pasted[0].target)); setSelectedTime(pasted[0].time);
    const first = Math.min(...pasted.map(item => item.time)), last = Math.max(...pasted.map(item => item.time));
    const margin = Math.max(2 / fps, (last - first) * .1);
    setView({ ...bounds, left: Math.min(bounds.left, first - margin), right: Math.max(bounds.right, last + margin) });
  };
  const keys = track.keys;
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
  const cancelKeyDrag = () => { drag.current = null; setPreview([]); onPreviewKeys(null); };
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
  const selectedIndex = keys.findIndex(key => key.time === selectedTime), selected = keys[selectedIndex];
  const side = selectedIndex === 0 ? 'out' : selectedIndex === keys.length - 1 ? 'in' : curveSide;
  const segmentIndex = selectedIndex < 0 ? -1 : side === 'in' ? selectedIndex - 1 : selectedIndex;
  const a = segmentIndex >= 0 ? keys[segmentIndex] : undefined, b = segmentIndex >= 0 ? keys[segmentIndex + 1] : undefined;
  const shownCurve = a && curvePreview?.time === a.time ? curvePreview.curve : a?.curve;
  const applyCurve = (curve: Curve) => { if (a && b) { setView(bounds); onCurve(track, a.time, curve); } };
  /** Maya-style: a tangent type applies to every selected key, on every curve, as one Undo step. */
  const applyTangent = (mode: TangentMode) => {
    const edits: { track: GraphTrack; time: number; curve: Curve }[] = [], done = new Set<string>();
    // The active curve goes first: paired channels (translate x/y) share one key curve, and the active one wins.
    for (const item of [...tracks].sort((p, q) => Number(q.id === track.id) - Number(p.id === track.id))) {
      const sorted = [...item.keys].sort((p, q) => p.time - q.time);
      const indices = selectedKeys.filter(ref => ref.trackId === item.id)
        .map(ref => sorted.findIndex(k => Math.abs(k.time - ref.time) < 1e-8)).filter(i => i >= 0);
      if (!indices.length) continue;
      for (const [segment, curve] of tangentCurves(sorted, indices, mode)) {
        const id = `${timelineId(item)}@${sorted[segment].time}`;
        if (done.has(id)) continue;
        done.add(id); edits.push({ track: item, time: sorted[segment].time, curve });
      }
    }
    if (edits.length) { setView(bounds); onCurves(edits); }
  };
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
    <div className="graph-toolbar" role="toolbar" aria-label="Graph tools">
      <HelpButton topic="graph" />
      <div className="graph-tool-group" role="group" aria-label="Graph view">
        <ToolButton icon="frameAll" label="Frame all" hint="Frame all visible curves (A)" onClick={() => setView(null)} />
        <ToolButton icon="frameKey" label="Focus key" hint="Frame the selected keys (F)" disabled={selectedTime === null} onClick={focusKey} />
        <ToolButton icon="frameCurve" label="Frame curve" hint="Frame the active curve" onClick={() => setView(fitGraph([track], fps))} />
        <ToolButton icon="zoomIn" label="Zoom graph in" hint="Zoom in (or mouse wheel)" onClick={() => setView(zoomGraph(bounds, .5, .5, .75, .75))} />
        <ToolButton icon="zoomOut" label="Zoom graph out" hint="Zoom out (or mouse wheel)" onClick={() => setView(zoomGraph(bounds, .5, .5, 1.333, 1.333))} />
      </div>
      <div className="graph-tool-group" role="group" aria-label="Tangents">
        {TANGENTS.map(t => <ToolButton key={t.mode} icon={t.icon} label={t.label} disabled={!selectedKeys.length}
          hint={selectedKeys.length ? `${t.hint} (${selectedKeys.length} selected)` : `${t.hint}. Select keys first.`} onClick={() => applyTangent(t.mode)} />)}
        {a && b && shownCurve && <span className="graph-segment-type" role="img" aria-label={`Selected segment: ${shownCurve.type}`}
          title={`Segment from frame ${displayKeyFrame(a.time, fps)} to ${displayKeyFrame(b.time, fps)}: ${shownCurve.type === 'bezier' ? 'Bézier' : shownCurve.type}`}>
          <GraphIcon name={shownCurve.type === 'stepped' ? 'tangentStep' : shownCurve.type === 'linear' ? 'tangentLinear' : 'easeSmooth'} /></span>}
      </div>
      <div className="graph-tool-group" role="group" aria-label="Graph move axes">
        {MOVE_AXES.map(m => <ToolButton key={m.value} icon={m.icon} label={m.label} hint={`Drag keys: ${m.label.slice(5)}`}
          pressed={moveAxes === m.value} onClick={() => setMoveAxes(m.value)} />)}
      </div>
      <div className="graph-tool-group" role="group" aria-label="Clipboard">
        <ToolButton icon="copy" label="Copy" hint="Copy selected keys (Ctrl+C)" disabled={!selectedKeys.length} onClick={copySelection} />
        <ToolButton icon="paste" label="Paste" hint="Paste copied keys at the current frame (Ctrl+V)" disabled={!canPaste} onClick={pasteSelection} />
        <div className="graph-tool-group graph-paste-modes" role="group" aria-label="Graph paste mode">
          {PASTE_MODES.map(m => <ToolButton key={m.value} icon={m.icon} label={m.label} hint={`${m.label} (paste mode)`}
            pressed={pasteMode === m.value} onClick={() => onPasteMode(m.value)} />)}
        </div>
        <ToolButton icon="remove" label="Delete" hint="Delete selected keys (Delete)" disabled={!selectedKeys.length} onClick={deleteSelection} />
      </div>
      <ToolButton icon="easing" label="Easing handles" hint="Easing editor for the selected segment" pressed={easing} onClick={() => setEasing(v => !v)} />
      <span className="graph-selection-count" role="status">{selectedKeys.length} keys selected</span>
      <span className="graph-toolbar-spacer" />
      {deformVertexCount > 0 && <label>Vertex<input aria-label="Graph deform vertex" type="number" min={1}
        max={deformVertexCount} value={Math.min(deformVertex, deformVertexCount - 1) + 1} onChange={e => {
          const next = Number(e.target.value); if (Number.isInteger(next) && next >= 1 && next <= deformVertexCount) {
            onDeformVertex?.(next - 1); selectTrack(''); } }} /></label>}
      <select aria-label="Graph property" title="Active curve" value={track.id} onChange={e => selectTrack(e.target.value)}>
        {propertyOptionsEl}</select>
      {selected && <label className="graph-value" title="Value of the selected key">Value<input aria-label="Graph key value" type="number" step="any"
        key={`${track.id}-${selected.time}-${selected.value}`} defaultValue={selected.value}
        onBlur={e => { const value = Number(e.target.value); if (e.target.value && value !== selected.value) onChange(track, selected.time, value); }}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>}
      <span className="graph-tool graph-help" tabIndex={0} role="img" aria-label="Graph shortcuts" title={HELP}><GraphIcon name="help" /></span>
    </div>
    <div className="graph-body">
      {channelListEl}
      <div className="graph-canvas-area" ref={area}>
        <canvas className="graph-canvas-layer" ref={canvasRef} aria-hidden="true" />
        <svg className="graph-playhead-overlay" viewBox={`0 0 ${W} ${H}`} aria-hidden="false">
          {sx(time) >= PAD && sx(time) <= W - PAD && <g aria-label="Current frame handle">
            <rect className="graph-time-label" x={sx(time) - 19} y={1} width={38} height={24} rx={3} />
            <text className="graph-current-frame" x={sx(time)} y={13} textAnchor="middle" dominantBaseline="central">{displayKeyFrame(time, fps)}</text>
          </g>}
          <defs><clipPath id="graph-playhead-clip"><rect x={PAD - 8} y={PAD - 8} width={W - PAD * 2 + 16} height={H - PAD * 2 + 16} /></clipPath></defs>
          <g clipPath="url(#graph-playhead-clip)">
            <line className="graph-playhead" x1={sx(time)} x2={sx(time)} y1={PAD} y2={H - PAD} />
          </g>
        </svg>
        <svg className="graph-static-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Selected bone value curves" data-view={JSON.stringify(bounds)}
          onContextMenu={e => e.preventDefault()} onPointerDown={e => {
            e.preventDefault(); e.currentTarget.closest<HTMLElement>('.maya-graph')?.focus();
            if (e.button === 1 || e.button === 2) { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
              navigation.current = { x: e.clientX, y: e.clientY, view: bounds, zoom: e.altKey }; return; }
            if (e.target !== e.currentTarget && (e.target as Element).tagName !== 'rect') return;
            const box = e.currentTarget.getBoundingClientRect();
            const x = (e.clientX - box.left) * W / box.width, y = (e.clientY - box.top) * H / box.height;
            // Clicking directly on the vertical playhead line scrubs time (while key circles above still win).
            if (e.button === 0 && !e.altKey && !e.shiftKey && y >= PAD && y <= H - PAD && Math.abs(x - sx(time)) <= 6) {
              e.currentTarget.setPointerCapture(e.pointerId);
              scrub.current = { pointerId: e.pointerId, bounds }; setView(bounds); scrubAt(e.clientX, e.currentTarget, bounds);
              return;
            }
            // In canvas-backed mode, hit-test background keys directly on left-click.
            if (useCanvas && e.button === 0 && !(e.altKey && e.shiftKey)) {
              let best: { item: GraphTrack; time: number; d: number } | null = null;
              for (const item of orderedVisibleTracks) {
                if (item.id === track.id) continue;
                for (const key of item.keys) {
                  const d = Math.hypot(sx(key.time) - x, sy(key.value) - y);
                  if (d <= 7 && (!best || d < best.d)) best = { item, time: key.time, d };
                }
              }
              if (best) { beginKeyDrag(e, best.item, best.time); return; }
            }
            const cx = e.clientX - box.left, cy = e.clientY - box.top;
            e.currentTarget.setPointerCapture(e.pointerId);
            if (e.altKey && e.shiftKey) setBoxZoom({ x: cx, y: cy, endX: cx, endY: cy });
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
            {rulerTicksEl}
          </g>
          <defs><clipPath id="graph-plot-clip"><rect x={PAD - 8} y={PAD - 8} width={W - PAD * 2 + 16} height={H - PAD * 2 + 16} /></clipPath></defs>
          <rect x={PAD} y={PAD} width={W - PAD * 2} height={H - PAD * 2} />
          {gridEl}
          <g clipPath="url(#graph-plot-clip)">
          {curvesAndKeys.curves}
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
          {curvesAndKeys.keys}
          </g>
          {selectionBox && <rect className="graph-selection-box" x={Math.min(selectionBox.x, selectionBox.endX)} y={Math.min(selectionBox.y, selectionBox.endY)} width={Math.abs(selectionBox.endX - selectionBox.x)} height={Math.abs(selectionBox.endY - selectionBox.y)} />}
          {boxZoom && <rect className="graph-box-zoom" x={Math.min(boxZoom.x, boxZoom.endX)} y={Math.min(boxZoom.y, boxZoom.endY)} width={Math.abs(boxZoom.endX - boxZoom.x)} height={Math.abs(boxZoom.endY - boxZoom.y)} />}
        </svg>
      </div>
      {easing && <div className="graph-easing-inspector">{a && b ? <>
        <div className="graph-easing-controls">
          <select aria-label="Graph curve side" title="Edit the segment before or after the selected key" value={side}
            disabled={selectedIndex <= 0 || selectedIndex === keys.length - 1} onChange={e => setCurveSide(e.target.value as 'in' | 'out')}>
            <option value="in">Incoming</option><option value="out">Outgoing</option></select>
          {EASE_PRESETS.map(preset => <ToolButton key={preset.label} icon={preset.icon} label={preset.label} hint={`${preset.label} for this segment`}
            onClick={() => applyCurve(preset.curve)} />)}
        </div>
        <CurvePanel curve={shownCurve ?? BEZIER} frame={displayKeyFrame(a.time, fps)} nextFrame={displayKeyFrame(b.time, fps)} onChange={applyCurve} />
      </> : <p>Select a key to edit its easing.</p>}</div>}
    </div>
  </div>;
}
