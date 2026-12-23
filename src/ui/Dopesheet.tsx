import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { Id } from '../core/ids';
import { HelpButton } from './HelpWindow';
import type { Animation, SkeletonDoc } from '../core/model';
import { dopesheetTracks, type DopesheetTrack } from '../core/dopesheet-tracks';
import { particlePartIds } from '../core/particles';
import { sameTimelineKey, timelineIdentity, type GraphKeySelection, type GraphPasteMode, type TimelineRetime } from '../core/graph-clipboard';
import { GraphIcon } from './icons';
import { RangeHandles, RetimeMenu, type FrameRange } from './DopesheetRetime';
import { isTextEntry } from './input';
import { displayKeyFrame, frameOf } from './playback';
import { blockSpan, changedTracks, rowsToFollow, scrollToShow, type RowRef } from './dopesheet-follow';
import { DEFAULT_PX_PER_FRAME, LABEL_WIDTH, MAX_PX_PER_FRAME, MIN_PX_PER_FRAME, TRACK_INSET, clampZoom, fitZoom, scrollAfterZoom,
  tickStep as tickStepFor, wheelZoom } from './dopesheet-zoom';
import './dopesheet.css';

const ROW_HEIGHT = 24, VIRTUALIZE_THRESHOLD = 60, ROW_OVERSCAN = 10;
/** The zoom last used, so that opening another animation keeps it. */
let rememberedZoom = DEFAULT_PX_PER_FRAME;
/** Rows above the first bone or slot: the frame ruler, which stays in place, and All keys. */
const HEAD_ROWS = 2;
const keyId = (key: GraphKeySelection) => `${timelineIdentity(key.target)}:${key.time}`;
type FlatRow =
  | { kind: 'group'; key: string; groupKind: 'slot' | 'bone'; id: Id; name: string; selected: boolean }
  | { kind: 'track'; key: string; track: DopesheetTrack };
interface Props {
  doc: SkeletonDoc; animation: Animation; selectedBoneId: Id | null; selectedSlotId: Id | null; time: number;
  selection: GraphKeySelection[]; onSelection(selection: GraphKeySelection[]): void;
  onSeek(time: number): void; onSelectBone(id: Id): void; onSelectSlot(id: Id): void;
  onMoveKeys(selection: GraphKeySelection[], deltaFrames: number): GraphKeySelection[] | null;
  onRetimeKeys(selection: GraphKeySelection[], operation: TimelineRetime): GraphKeySelection[];
  onCopyKeys(selection: GraphKeySelection[]): number; onDeleteKeys(selection: GraphKeySelection[]): boolean;
  onPasteKeys(time: number, mode: GraphPasteMode): GraphKeySelection[] | null;
  canPaste: boolean; pasteMode: GraphPasteMode; onPasteMode(mode: GraphPasteMode): void;
}
interface Box { x: number; y: number; endX: number; endY: number }
const bounds = (box: Box) => ({ left: Math.min(box.x, box.endX), top: Math.min(box.y, box.endY), right: Math.max(box.x, box.endX), bottom: Math.max(box.y, box.endY) });

export function Dopesheet(p: Props) {
  const { doc, animation, time, onSeek } = p, fps = doc.fps;
  const root = useRef<HTMLElement>(null), scroller = useRef<HTMLDivElement>(null);
  // Time zoom: how wide a frame is drawn. The frame under the pointer (or the playhead, or the middle) stays put.
  const [ppf, setPpf] = useState(rememberedZoom), [viewWidth, setViewWidth] = useState(0);
  const zoomAnchor = useRef<number | null>(null);
  const zoomTo = (wanted: number, viewX?: number) => {
    const el = scroller.current, next = clampZoom(wanted);
    if (!el || next === ppf) return;
    const playhead = LABEL_WIDTH + TRACK_INSET + time * fps * ppf - el.scrollLeft;
    const x = viewX ?? (playhead >= LABEL_WIDTH && playhead <= el.clientWidth ? playhead : (LABEL_WIDTH + el.clientWidth) / 2);
    zoomAnchor.current = scrollAfterZoom({ scrollLeft: el.scrollLeft, pxPerFrame: ppf }, x, next);
    rememberedZoom = next; setPpf(next);
  };
  useLayoutEffect(() => {
    if (scroller.current && zoomAnchor.current !== null) scroller.current.scrollLeft = zoomAnchor.current;
    zoomAnchor.current = null;
  }, [ppf]);
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  useEffect(() => {
    const el = scroller.current; if (!el) return;
    const onWheel = (e: WheelEvent) => wheel.current(e);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  // Particles bring two or three rows each. They are made by their emitter, so they stay out of the way until asked for.
  const [showParticles, setShowParticles] = useState(false);
  const allTracks = useMemo(() => dopesheetTracks(doc, animation), [doc, animation]);
  const tracks = useMemo(() => {
    if (showParticles) return allTracks;
    const parts = particlePartIds(doc);
    return parts.size ? allTracks.filter(track => !track.group || !parts.has(track.group.id)) : allTracks;
  }, [allTracks, doc, showParticles]);
  const particleRows = useMemo(() => {
    const parts = particlePartIds(doc);
    return parts.size ? allTracks.filter(track => track.group && parts.has(track.group.id)).length : 0;
  }, [allTracks, doc]);
  const { allKeys, rowsByGroup, ungroupedTracks, maxKeyTime } = useMemo(() => {
    const keys: GraphKeySelection[] = [];
    const byGroup = new Map<string, DopesheetTrack[]>();
    const ungrouped: DopesheetTrack[] = [];
    let maxT = 0;
    for (const track of tracks) {
      for (const key of track.keys) {
        keys.push({ target: track.target, time: key.time, whole: true });
        if (key.time > maxT) maxT = key.time;
      }
      if (track.group) {
        const gKey = `${track.group.kind}:${track.group.id}`;
        const list = byGroup.get(gKey);
        if (list) list.push(track); else byGroup.set(gKey, [track]);
      } else {
        ungrouped.push(track);
      }
    }
    return { allKeys: keys, rowsByGroup: byGroup, ungroupedTracks: ungrouped, maxKeyTime: maxT };
  }, [tracks]);
  const { selection, selectedIds } = useMemo(() => {
    if (!p.selection.length) return { selection: [] as GraphKeySelection[], selectedIds: new Set<string>() };
    const byIdentity = new Map<string, number[]>();
    for (const item of p.selection) {
      const id = timelineIdentity(item.target);
      const list = byIdentity.get(id);
      if (list) list.push(item.time); else byIdentity.set(id, [item.time]);
    }
    const matched: GraphKeySelection[] = [];
    const ids = new Set<string>();
    for (const key of allKeys) {
      const times = byIdentity.get(timelineIdentity(key.target));
      if (times?.some(t => Math.abs(t - key.time) < 1e-8)) {
        matched.push(key);
        ids.add(keyId(key));
      }
    }
    return { selection: matched, selectedIds: ids };
  }, [allKeys, p.selection]);
  const [delta, setDelta] = useState(0), [box, setBox] = useState<Box | null>(null);
  const [rangePreview, setRangePreview] = useState<FrameRange | null>(null);
  const [retimeError, setRetimeError] = useState('');
  const limits = useMemo(() => selection.reduce<FrameRange>((r, key) => ({
    start: Math.min(r.start, key.time * fps), end: Math.max(r.end, key.time * fps),
  }), { start: Infinity, end: -Infinity }), [selection, fps]);
  const range = limits.end > limits.start ? limits : null;
  const drag = useRef<{ keys: GraphKeySelection[]; x: number; scroll: number; deltaFrames: number } | null>(null);
  const marquee = useRef<{ box: Box; base: GraphKeySelection[]; seek: number; moved: boolean } | null>(null);
  const stopGesture = () => { drag.current = null; marquee.current = null; setDelta(0); setBox(null); };
  const focused = () => root.current?.focus({ preventScroll: true });
  // True while an action of the dopesheet itself is being applied: its rows are in view already, so the view
  // must not move under the pointer. Any next key or pointer press clears it, so it never outlives its action.
  const ownAction = useRef(false);
  const own = () => { ownAction.current = true; };
  useEffect(() => {
    const clear = () => { ownAction.current = false; };
    window.addEventListener('pointerdown', clear, true); window.addEventListener('keydown', clear, true);
    return () => { window.removeEventListener('pointerdown', clear, true); window.removeEventListener('keydown', clear, true); };
  }, []);
  const changedSelection = (keys: GraphKeySelection[]) => { setRetimeError(''); p.onSelection(keys); focused(); };
  const retime = (operation: TimelineRetime) => {
    try {
      own();
      const keys = p.onRetimeKeys(selection, operation);
      changedSelection(keys);
      onSeek(keys.reduce((earliest, key) => Math.min(earliest, key.time), Infinity));
      return true;
    } catch (error) {
      setRetimeError(error instanceof Error ? error.message : String(error));
      return false;
    }
  };
  const choose = (key: GraphKeySelection, additive: boolean) => {
    const selected = selectedIds.has(keyId(key));
    return additive ? selected ? selection.filter(item => !sameTimelineKey(item, key)) : [...selection, key]
      : selected ? selection : [key];
  };
  const startKey = (e: PointerEvent<HTMLButtonElement>, key: GraphKeySelection) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const keys = choose(key, e.ctrlKey || e.metaKey || e.shiftKey); changedSelection(keys); onSeek(key.time);
    if (!keys.some(item => sameTimelineKey(item, key))) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { keys, x: e.clientX, scroll: scroller.current?.scrollLeft ?? 0, deltaFrames: 0 };
  };
  const dragKey = (e: PointerEvent<HTMLButtonElement>) => {
    const active = drag.current; if (!active || !(e.buttons & 1)) return;
    const scroll = scroller.current!, area = scroll.getBoundingClientRect();
    if (e.clientX > area.right - 24) scroll.scrollLeft += 14;
    else if (e.clientX < area.left + 174) scroll.scrollLeft -= 14;
    active.deltaFrames = Math.round((e.clientX - active.x + scroll.scrollLeft - active.scroll) / ppf);
    setDelta(Math.max(-Math.min(...active.keys.map(key => key.time)), active.deltaFrames / fps));
  };
  const endKey = (e: PointerEvent<HTMLButtonElement>) => {
    const active = drag.current; if (!active) return;
    e.stopPropagation(); stopGesture();
    if (!active.deltaFrames) return;
    own();
    const moved = p.onMoveKeys(active.keys, active.deltaFrames);
    if (moved) { changedSelection(moved); onSeek(Math.min(...moved.map(key => key.time))); }
  };
  const hitKeys = (value: Box) => {
    const b = bounds(value), viewport = scroller.current!.getBoundingClientRect();
    const ids = new Set(Array.from(root.current!.querySelectorAll<HTMLElement>('[data-key-id]')).flatMap(element => {
      const rect = element.getBoundingClientRect(), x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
      return x >= Math.max(b.left, viewport.left + 150) && x <= Math.min(b.right, viewport.right)
        && y >= Math.max(b.top, viewport.top) && y <= Math.min(b.bottom, viewport.bottom) ? [element.dataset.keyId!] : [];
    }));
    return allKeys.filter(key => ids.has(keyId(key)));
  };
  const beginBox = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    e.preventDefault(); focused(); e.currentTarget.setPointerCapture(e.pointerId);
    const start = { x: e.clientX, y: e.clientY, endX: e.clientX, endY: e.clientY };
    marquee.current = { box: start, base: e.shiftKey || e.ctrlKey || e.metaKey ? selection : [], moved: false,
      seek: Math.max(0, Math.round((e.clientX - e.currentTarget.getBoundingClientRect().left - TRACK_INSET) / ppf)) / fps };
  };
  const updateBox = (e: PointerEvent<HTMLDivElement>) => {
    const active = marquee.current; if (!active || !(e.buttons & 1)) return;
    active.box = { ...active.box, endX: e.clientX, endY: e.clientY };
    active.moved ||= Math.hypot(e.clientX - active.box.x, e.clientY - active.box.y) >= 4;
    if (active.moved) setBox(active.box);
  };
  const endBox = () => {
    const active = marquee.current; if (!active) return;
    if (active.moved) {
      const hits = hitKeys(active.box); changedSelection([...active.base, ...hits.filter(key => !active.base.some(old => sameTimelineKey(old, key)))]);
    } else { changedSelection(active.base); onSeek(active.seek); }
    stopGesture();
  };
  const copy = () => drag.current || marquee.current ? 0 : p.onCopyKeys(selection);
  const remove = () => { if (drag.current || marquee.current) return; own(); if (p.onDeleteKeys(selection)) changedSelection([]); };
  const paste = () => {
    if (drag.current || marquee.current) return;
    own();
    const keys = p.onPasteKeys(time, p.pasteMode); if (keys) changedSelection(keys.map(key => ({ ...key, whole: true })));
  };
  // The wheel scrolls the rows. With Ctrl or Alt, and over the frame ruler, it zooms the time as in the Graph.
  wheel.current = e => {
    const el = scroller.current; if (!el) return;
    const box = el.getBoundingClientRect();
    if (!(e.ctrlKey || e.metaKey || e.altKey || e.clientY - box.top < ROW_HEIGHT)) return;
    e.preventDefault();
    if (!drag.current && !marquee.current) zoomTo(wheelZoom(ppf, e.deltaY), Math.max(LABEL_WIDTH, e.clientX - box.left));
  };
  const fit = () => {
    const el = scroller.current; if (!el) return;
    const next = fitZoom(el.clientWidth, frameOf(maxKeyTime, fps));
    if (next !== ppf) { zoomAnchor.current = 0; rememberedZoom = next; setPpf(next); }
    el.scrollLeft = 0;
  };
  const maxFrame = Math.max(
    60,
    Math.ceil((viewWidth - LABEL_WIDTH) / ppf),
    frameOf(maxKeyTime + Math.max(0, delta), fps) + 15,
    frameOf(time, fps) + 15,
    Math.ceil(Math.max(rangePreview?.start ?? 0, rangePreview?.end ?? 0)) + 15,
  );
  const width = TRACK_INSET + (maxFrame + 1) * ppf;
  const tickStep = tickStepFor(ppf, maxFrame);
  const ticks = useMemo(
    () => Array.from({ length: Math.floor(maxFrame / tickStep) + 1 }, (_, i) => i * tickStep),
    [maxFrame, tickStep],
  );
  const groups = useMemo(
    () => [...doc.slots.map(slot => ({ kind: 'slot' as const, id: slot.id, name: slot.name })), ...doc.bones.map(bone => ({ kind: 'bone' as const, id: bone.id, name: bone.name }))],
    [doc.slots, doc.bones],
  );
  const flatRows = useMemo<FlatRow[]>(() => {
    const out: FlatRow[] = [];
    for (const group of groups) {
      const rows = rowsByGroup.get(`${group.kind}:${group.id}`) ?? [];
      const selected = group.kind === 'bone' ? group.id === p.selectedBoneId : group.id === p.selectedSlotId;
      if (!rows.length && !selected) continue;
      out.push({ kind: 'group', key: `${group.kind}:${group.id}`, groupKind: group.kind, id: group.id, name: group.name, selected });
      for (const track of rows) out.push({ kind: 'track', key: track.id, track });
    }
    for (const track of ungroupedTracks) out.push({ kind: 'track', key: track.id, track });
    return out;
  }, [groups, rowsByGroup, ungroupedTracks, p.selectedBoneId, p.selectedSlotId]);
  // Follow the work: a bone or slot that was just selected, and a timeline edited outside the dopesheet (viewport,
  // properties, a constraint panel), scroll into view. Rows that already show leave the view where it is.
  const followed = useRef<{ sources: Map<string, unknown>; bone: Id | null; slot: Id | null } | null>(null);
  useEffect(() => {
    const el = scroller.current, before = followed.current, wasOwn = ownAction.current;
    followed.current = { sources: new Map(tracks.map(track => [track.id, track.source])), bone: p.selectedBoneId, slot: p.selectedSlotId };
    ownAction.current = false;
    if (!el || wasOwn) return;
    const rows: RowRef[] = flatRows.map(row => row.kind === 'group' ? { block: row.key } : {
      block: row.track.group ? `${row.track.group.kind}:${row.track.group.id}` : row.track.target.kind === 'event' ? 'events' : row.track.id,
      track: row.track.id,
    });
    const bone = p.selectedBoneId ? `bone:${p.selectedBoneId}` : null, slot = p.selectedSlotId ? `slot:${p.selectedSlotId}` : null;
    const selected = [slot, bone].filter((block): block is string => block !== null);
    const span = !before ? selected.map(block => blockSpan(rows, block)).find(found => found !== null) ?? null
      : slot && before.slot !== p.selectedSlotId ? blockSpan(rows, slot)
      : bone && before.bone !== p.selectedBoneId ? blockSpan(rows, bone)
      : rowsToFollow(rows, changedTracks(before.sources, tracks), selected);
    if (!span) return;
    const next = scrollToShow({ scrollTop: el.scrollTop, height: el.clientHeight, fixedTop: ROW_HEIGHT },
      (HEAD_ROWS + span.first) * ROW_HEIGHT, (HEAD_ROWS + span.last + 1) * ROW_HEIGHT);
    if (next !== el.scrollTop) el.scrollTop = next;
  }, [tracks, flatRows, p.selectedBoneId, p.selectedSlotId]);
  const [viewport, setViewport] = useState({ top: 0, height: 320 });
  const virtualized = flatRows.length > VIRTUALIZE_THRESHOLD;
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const sync = () => {
      const top = Math.max(0, el.scrollTop - ROW_HEIGHT * 2);
      const height = Math.max(160, el.clientHeight);
      setViewWidth(el.clientWidth);
      setViewport(prev => (Math.abs(prev.top - top) < ROW_HEIGHT * 2 && Math.abs(prev.height - height) < ROW_HEIGHT ? prev : { top, height }));
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    el.addEventListener('scroll', sync, { passive: true });
    return () => { observer.disconnect(); el.removeEventListener('scroll', sync); };
  }, []);
  const startIndex = virtualized ? Math.max(0, Math.floor(viewport.top / ROW_HEIGHT) - ROW_OVERSCAN) : 0;
  const endIndex = virtualized ? Math.min(flatRows.length, Math.ceil((viewport.top + viewport.height) / ROW_HEIGHT) + ROW_OVERSCAN) : flatRows.length;
  const onSelectBone = (id: Id) => { own(); p.onSelectBone(id); }, onSelectSlot = (id: Id) => { own(); p.onSelectSlot(id); };
  const handlersRef = useRef({ startKey, dragKey, endKey, beginBox, updateBox, endBox, stopGesture, changedSelection, choose, onSeek, onSelectBone, onSelectSlot });
  handlersRef.current = { startKey, dragKey, endKey, beginBox, updateBox, endBox, stopGesture, changedSelection, choose, onSeek, onSelectBone, onSelectSlot };

  const selectedForPreview = useMemo(
    () => box ? new Set([...(marquee.current?.base ?? []), ...hitKeys(box)].map(keyId)) : null,
    [box],
  );
  const displaySelectedIds = selectedForPreview ?? selectedIds;
  // Memoize all track rows & key buttons independently of `time`; playhead moves via GPU-composited transform.
  const rowsBody = useMemo(() => {
    const shownTime = (key: GraphKeySelection) => {
      if (!selectedIds.has(keyId(key))) return key.time;
      if (rangePreview && range) {
        const position = (key.time * fps - range.start) / (range.end - range.start);
        return (rangePreview.start + position * (rangePreview.end - rangePreview.start)) / fps;
      }
      return key.time + (drag.current ? delta : 0);
    };
    const overviewKeys = [...new Map(allKeys.map(key => {
      const shown = shownTime(key);
      return [`${key.time}:${shown}`, { keyTime: key.time, shown }] as const;
    })).values()];
    const trackArea = (content: React.ReactNode, className = '') => <div className={`dopesheet-track ${className}`} style={{ width }}
      onPointerDown={e => handlersRef.current.beginBox(e)} onPointerMove={e => handlersRef.current.updateBox(e)}
      onPointerUp={() => handlersRef.current.endBox()} onPointerCancel={() => handlersRef.current.stopGesture()}
      onLostPointerCapture={() => handlersRef.current.stopGesture()}>{content}</div>;
    const keyButton = (track: DopesheetTrack, keyTime: number, hides = false) => {
      const key = { target: track.target, time: keyTime, whole: true }, id = keyId(key), selected = displaySelectedIds.has(id);
      return <button key={id} data-key-id={id} className={`dopesheet-key ${selected ? 'selected' : ''}${hides ? ' hides' : ''}`} aria-pressed={selected}
        style={{ left: TRACK_INSET + shownTime(key) * fps * ppf }} aria-label={`${track.label} key at frame ${displayKeyFrame(keyTime, fps)}`}
        title={`${track.label} · frame ${displayKeyFrame(keyTime, fps)}${hides ? ' · hides the image' : ''}`}
        onPointerDown={e => handlersRef.current.startKey(e, key)} onPointerMove={e => handlersRef.current.dragKey(e)}
        onPointerUp={e => handlersRef.current.endKey(e)} onPointerCancel={() => handlersRef.current.stopGesture()}
        onLostPointerCapture={() => handlersRef.current.stopGesture()}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); handlersRef.current.changedSelection(handlersRef.current.choose(key, e.ctrlKey || e.metaKey || e.shiftKey)); handlersRef.current.onSeek(key.time); } }} />;
    };
    const trackRow = (track: DopesheetTrack) => <div className={`dopesheet-row ${track.target.kind === 'attachment' ? 'attachment-track-row' : ''}`} key={track.id}
      data-track={track.target.kind === 'bone' ? track.target.channel : track.target.kind}>
      <span className="dopesheet-label property-label" title={track.label}>{track.group ? track.label.slice(track.group.name.length + 1) : track.label}</span>
      {trackArea(<>{track.target.kind === 'attachment' && track.keys.map(key => ({ key, at: shownTime({ target: track.target, time: key.time }) }))
      .sort((a, b) => a.at - b.at).map(({ key, at: start }, i, keys) => {
        const end = keys[i + 1]?.at ?? maxFrame / fps;
        return <span className={`attachment-span ${key.name === null ? 'attachment-hidden' : ''}`} key={`span-${key.time}`}
          style={{ left: TRACK_INSET + start * fps * ppf, width: Math.max(0, (end - start) * fps * ppf) }}
          title={`${key.name ?? 'Hidden'} · frame ${displayKeyFrame(key.time, fps)}`}><span>{String(key.name ?? 'Hidden')}</span></span>;
      })}{track.keys.map(key => keyButton(track, key.time, track.target.kind === 'attachment' && key.name === null))}</>)}
    </div>;
    const topSpacer = startIndex * ROW_HEIGHT;
    const bottomSpacer = (flatRows.length - endIndex) * ROW_HEIGHT;
    return <>
      <div className="dopesheet-row overview-row"><span className="dopesheet-label">All keys</span>{trackArea(overviewKeys.map(({ keyTime, shown }) =>
        <button className="dopesheet-overview-key" key={`${keyTime}:${shown}`} style={{ left: TRACK_INSET + shown * fps * ppf }} aria-label={`All keys at frame ${displayKeyFrame(keyTime, fps)}`}
          title="Select all keys at this time" onClick={e => { const keys = allKeys.filter(key => Math.abs(key.time - keyTime) < 1e-8);
            handlersRef.current.changedSelection(e.ctrlKey || e.metaKey || e.shiftKey ? [...selection, ...keys.filter(key => !selectedIds.has(keyId(key)))] : keys); handlersRef.current.onSeek(keyTime); }} />))}</div>
      {topSpacer > 0 && <div className="dopesheet-spacer" style={{ height: topSpacer }} aria-hidden="true" />}
      {flatRows.slice(startIndex, endIndex).map(row => row.kind === 'group'
        ? <div key={row.key} className={`dopesheet-row bone-track-row ${row.selected ? 'selected' : ''}`} data-track-group={row.groupKind}>
          <button className="dopesheet-label" onClick={() => row.groupKind === 'bone' ? handlersRef.current.onSelectBone(row.id) : handlersRef.current.onSelectSlot(row.id)}>{row.name}{row.groupKind === 'slot' ? ' (slot)' : ''}</button>{trackArea(null)}
        </div>
        : trackRow(row.track))}
      {bottomSpacer > 0 && <div className="dopesheet-spacer" style={{ height: bottomSpacer }} aria-hidden="true" />}
    </>;
  }, [allKeys, flatRows, startIndex, endIndex, selection, selectedIds, displaySelectedIds, fps, width, maxFrame, delta, rangePreview, range, ppf]);
  const rulerTicksEl = useMemo(
    () => ticks.map(frame => <span className="dopesheet-tick" key={frame} style={{ left: TRACK_INSET + frame * ppf }}>{frame}</span>),
    [ticks, ppf],
  );

  const scrub = (e: PointerEvent<HTMLDivElement>) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    onSeek(Math.max(0, Math.round((x - TRACK_INSET) / ppf)) / fps);
  };
  const scrollStyle = { '--playhead-x': `${TRACK_INSET + time * fps * ppf}px`, '--dope-grid': `${tickStep * ppf}px` } as CSSProperties;

  return <section className="dopesheet" aria-label="Dopesheet" ref={root} tabIndex={0} onKeyDown={e => {
    if (rangePreview) { e.preventDefault(); e.stopPropagation(); return; }
    if (isTextEntry(e.target as HTMLInputElement)) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (drag.current || marquee.current) stopGesture(); else changedSelection([]); return; }
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey, key = e.key.toLowerCase();
    if (mod && ['a', 'c', 'x', 'v'].includes(key) || ['Delete', 'Backspace'].includes(e.key)) {
      e.preventDefault(); e.stopPropagation(); if (drag.current || marquee.current) return;
      if (mod && key === 'a') changedSelection(allKeys);
      else if (mod && key === 'c') copy(); else if (mod && key === 'x') { if (copy()) remove(); }
      else if (mod && key === 'v') paste(); else remove();
    }
  }}>
    <div className="dopesheet-heading"><strong>Dopesheet</strong><HelpButton topic="dopesheet" /><span className="dopesheet-animation" title={`${animation.name} · ${fps} fps`}>{animation.name} · {fps} fps</span>
      <span className="dopesheet-selection-count" role="status" title="Click a key or drag empty space to select. Ctrl/Shift adds keys. Drag selected keys to retime the group.">{selectedForPreview?.size ?? selection.length} keys selected</span>
      {particleRows > 0 && <button type="button" className="dopesheet-particles" aria-label="Show particle keys" aria-pressed={showParticles}
        title={showParticles ? 'Hide the rows of particles' : `${particleRows} rows of particles are hidden. They are made by their emitter`}
        onClick={() => setShowParticles(value => !value)}>{showParticles ? 'Hide' : 'Show'} {particleRows} particle rows</button>}
      <div className="dopesheet-actions" role="toolbar" aria-label="Dopesheet key actions">
        <span className="dopesheet-zoom" role="group" aria-label="Dopesheet zoom">
          <button aria-label="Zoom dopesheet out" title="Zoom out (Ctrl + wheel, or the wheel over the frame ruler)" disabled={ppf <= MIN_PX_PER_FRAME}
            onClick={() => zoomTo(ppf / 1.4)}><GraphIcon name="zoomOut" /></button>
          <button aria-label="Zoom dopesheet in" title="Zoom in (Ctrl + wheel, or the wheel over the frame ruler)" disabled={ppf >= MAX_PX_PER_FRAME}
            onClick={() => zoomTo(ppf * 1.4)}><GraphIcon name="zoomIn" /></button>
          <button aria-label="Fit dopesheet to keys" title="Show all keys of the animation" onClick={fit}><GraphIcon name="frameAll" /></button>
        </span>
        <RetimeMenu key={JSON.stringify(selection.map(keyId))} range={range} onApply={retime} />
        <button aria-label="Copy keys" title="Copy keys (Ctrl+C)" disabled={!selection.length} onClick={copy}><GraphIcon name="copy" /></button>
        <button aria-label="Cut keys" title="Cut keys (Ctrl+X)" disabled={!selection.length} onClick={() => { if (copy()) remove(); }}><span aria-hidden="true">✂</span></button>
        <button aria-label="Paste keys" title="Paste at the playhead (Ctrl+V)" disabled={!p.canPaste} onClick={paste}><GraphIcon name="paste" /></button>
        <select aria-label="Dopesheet paste mode" value={p.pasteMode} onChange={e => p.onPasteMode(e.target.value as GraphPasteMode)}>
          <option value="merge">Empty frames</option><option value="replace">Replace keys</option><option value="insert">Insert time</option>
        </select>
        <button aria-label="Delete selected key" title="Delete selected keys (Delete)" disabled={!selection.length} onClick={remove}><GraphIcon name="remove" /></button>
      </div>
    </div>
    {retimeError && <div className="retime-error" role="alert">{retimeError}<button type="button" aria-label="Dismiss retime message" onClick={() => setRetimeError('')}>×</button></div>}
    <div className="dopesheet-scroll" ref={scroller} style={scrollStyle}>
      <div className="dopesheet-scroll-inner">
        <div className="dopesheet-row ruler-row"><span className="dopesheet-label">Frame</span><div className="dopesheet-track ruler-track" style={{ width }}
          onPointerDown={e => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); scrub(e); } }}
          onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId) && e.buttons & 1) scrub(e); }}>
          {rulerTicksEl}
          <span className="dopesheet-playhead" data-frame={displayKeyFrame(time, fps)} aria-hidden="true" />
          {range && <RangeHandles range={range} preview={rangePreview} inset={TRACK_INSET} pixelsPerFrame={ppf}
            onPreview={setRangePreview} onApply={retime} />}</div></div>
        {rowsBody}
        <span className="dopesheet-playhead dopesheet-playhead-line" aria-hidden="true" />
      </div>
    </div>
    {box && <div className="dopesheet-marquee" style={{ left: bounds(box).left, top: bounds(box).top, width: bounds(box).right - bounds(box).left, height: bounds(box).bottom - bounds(box).top }} />}
  </section>;
}
