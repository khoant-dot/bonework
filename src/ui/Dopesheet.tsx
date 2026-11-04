import { useRef, useState, type PointerEvent } from 'react';
import type { BoneChannel } from '../core/edit-animation';
import type { Id } from '../core/ids';
import type { Animation, BoneTimelines, SkeletonDoc } from '../core/model';
import { eventKeys } from '../core/events';
import { frameOf } from './playback';

const PX_PER_FRAME = 14;
const TRACK_INSET = 8;
const CHANNELS: BoneChannel[] = ['translate', 'rotate', 'scale', 'shear'];

interface Props {
  doc: SkeletonDoc;
  animation: Animation;
  selectedBoneId: Id | null;
  selectedSlotId: Id | null;
  time: number;
  onSeek(time: number): void;
  onSelectBone(id: Id): void;
  onMoveKey(boneId: Id, channel: BoneChannel, fromTime: number, toTime: number): void;
  onSelectKey(boneId: Id, channel: BoneChannel, time: number): void;
  selectedCurveKey: { boneId: Id; channel: BoneChannel; time: number } | null;
  onSelectSlot(id: Id): void;
  onMoveSlotKey(slotId: Id, fromTime: number, toTime: number): void;
  onMoveSlotColorKey(slotId: Id, fromTime: number, toTime: number): void;
  onMoveDrawOrderKey(fromTime: number, toTime: number): void;
  selectedColorCurveKey: { slotId: Id; time: number } | null;
  onSelectSlotColorKey(slotId: Id, time: number): void;
  onDeleteBoneKey(boneId: Id, channel: BoneChannel, time: number): void;
  onDeleteSlotKey(slotId: Id, time: number): void;
  onDeleteSlotColorKey(slotId: Id, time: number): void;
  onDeleteDrawOrderKey(time: number): void;
}

function channelKeys(timelines: BoneTimelines | undefined, channel: BoneChannel): readonly { time: number }[] {
  const keys = timelines?.[channel];
  return Array.isArray(keys) ? keys : [];
}

function preservedRows(animation: Animation): { label: string; times: number[] }[] {
  const rows: { label: string; times: number[] }[] = [];
  const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
  const times = (value: unknown, defaultZero: boolean): number[] => Array.isArray(value) ? value.flatMap(key => {
    if (!record(key)) return [];
    const time = key.time === undefined && defaultZero ? 0 : key.time;
    return typeof time === 'number' && Number.isFinite(time) && time >= 0 ? [time] : [];
  }) : [];
  const events = eventKeys(animation);
  if (events.length) rows.push({ label: 'Events', times: events.map(key => key.time) });
  for (const section of ['ik', 'transform', 'path', 'deform'] as const) {
    const root = animation.preserved[section];
    if (!record(root)) continue;
    const visit = (value: unknown, label: string, depth: number) => {
      const found = times(value, section === 'deform');
      if (found.length) { rows.push({ label, times: found }); return; }
      if (depth > 3 || !record(value)) return;
      for (const [name, child] of Object.entries(value)) visit(child, `${label} / ${name}`, depth + 1);
    };
    for (const [name, value] of Object.entries(root)) visit(value, `${section} / ${name}`, 0);
  }
  return rows;
}

interface MarkerProps {
  label: string;
  keyTime: number;
  fps: number;
  onSeek(time: number): void;
  onMove(toTime: number): void;
  onSelect(): void;
  selected: boolean;
  /** Picked for deletion (Delete key or the Delete key button). */
  picked: boolean;
  onPick(): void;
}

function KeyMarker({ label, keyTime, fps, onSeek, onMove, onSelect, selected, picked, onPick }: MarkerProps) {
  const startX = useRef<number | null>(null);
  const lastDragX = useRef<number | null>(null);
  const [previewFrame, setPreviewFrame] = useState<number | null>(null);
  const initialFrame = keyTime * fps;
  const displayedFrame = previewFrame ?? initialFrame;
  const onDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    startX.current = e.clientX;
    lastDragX.current = e.clientX;
    setPreviewFrame(Math.round(initialFrame));
  };
  const onDragMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (startX.current === null) return;
    if (!(e.buttons & 1)) return;
    lastDragX.current = e.clientX;
    const delta = Math.round((e.clientX - startX.current) / PX_PER_FRAME);
    setPreviewFrame(Math.max(0, Math.round(initialFrame) + delta));
  };
  const onUp = (e: PointerEvent<HTMLButtonElement>) => {
    if (startX.current === null) return;
    e.stopPropagation();
    // A pointerup after a captured drag can report the viewport edge rather than the last drag location.
    const delta = Math.round(((lastDragX.current ?? e.clientX) - startX.current) / PX_PER_FRAME);
    const targetFrame = Math.max(0, Math.round(initialFrame) + delta);
    startX.current = null;
    lastDragX.current = null;
    setPreviewFrame(null);
    if (targetFrame !== Math.round(initialFrame)) onMove(targetFrame / fps);
    else { onSeek(keyTime); onSelect(); onPick(); }
  };
  return <button className={`dopesheet-key ${selected || picked ? 'selected' : ''}`} style={{ left: TRACK_INSET + displayedFrame * PX_PER_FRAME }}
    aria-label={`${label} key at frame ${frameOf(keyTime, fps)}`}
    title={`${label} · frame ${frameOf(keyTime, fps)}`}
    onPointerDown={onDown} onPointerMove={onDragMove} onPointerUp={onUp}
    onPointerCancel={() => { startX.current = null; lastDragX.current = null; setPreviewFrame(null); }} />;
}

export function Dopesheet({ doc, animation, selectedBoneId, selectedSlotId, time, onSeek, onSelectBone, onMoveKey,
  onSelectKey, selectedCurveKey, onSelectSlot, onMoveSlotKey, onMoveSlotColorKey, onMoveDrawOrderKey,
  selectedColorCurveKey, onSelectSlotColorKey, onDeleteBoneKey, onDeleteSlotKey, onDeleteSlotColorKey, onDeleteDrawOrderKey }: Props) {
  const fps = doc.fps;
  const root = useRef<HTMLElement>(null);
  const [picked, setPicked] = useState<{ id: string; remove(): void } | null>(null);
  const pick = (id: string, remove: () => void) => { setPicked({ id, remove }); root.current?.focus(); };
  const deletePicked = () => { if (!picked) return; const { remove } = picked; setPicked(null); remove(); };
  const marker = (id: string, remove: () => void) => ({ picked: picked?.id === id, onPick: () => pick(id, remove) });
  const moved = (move: (toTime: number) => void) => (toTime: number) => { setPicked(null); move(toTime); };
  const keyedBones = doc.bones.filter(bone => {
    const timelines = animation.bones?.[bone.id];
    return bone.id === selectedBoneId || CHANNELS.some(channel => channelKeys(timelines, channel).length > 0);
  });
  const keyedSlots = doc.slots.filter(slot => slot.id === selectedSlotId
    || (animation.slots?.[slot.id]?.attachment?.length ?? 0) > 0 || (animation.slots?.[slot.id]?.color?.length ?? 0) > 0);
  const extraRows = preservedRows(animation);
  const allTimes = [
    ...keyedBones.flatMap(bone => CHANNELS.flatMap(channel => channelKeys(animation.bones?.[bone.id], channel).map(key => key.time))),
    ...keyedSlots.flatMap(slot => (animation.slots?.[slot.id]?.attachment ?? []).map(key => key.time)),
    ...keyedSlots.flatMap(slot => (animation.slots?.[slot.id]?.color ?? []).map(key => key.time)),
    ...(animation.drawOrder ?? []).map(key => key.time),
    ...extraRows.flatMap(row => row.times),
  ];
  const maxFrame = allTimes.reduce((max, t) => Math.max(max, frameOf(t, fps) + 15), Math.max(60, frameOf(time, fps) + 15));
  const width = TRACK_INSET + (maxFrame + 1) * PX_PER_FRAME;
  const tickStep = Math.max(5, Math.ceil(maxFrame / 200 / 5) * 5);
  const ticks = Array.from({ length: Math.floor(maxFrame / tickStep) + 1 }, (_, i) => i * tickStep);
  const playhead = <span className="dopesheet-playhead" style={{ left: TRACK_INSET + time * fps * PX_PER_FRAME }} />;
  const scrub = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    onSeek(Math.max(0, Math.round((x - TRACK_INSET) / PX_PER_FRAME)) / fps);
  };
  const scrubMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId) || !(e.buttons & 1)) return;
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    onSeek(Math.max(0, Math.round((x - TRACK_INSET) / PX_PER_FRAME)) / fps);
  };
  const track = (content: React.ReactNode, className = '') => <div className={`dopesheet-track ${className}`}
    style={{ width }} onPointerDown={scrub} onPointerMove={scrubMove}>{content}{playhead}</div>;

  return <section className="dopesheet" aria-label="Dopesheet" ref={root} tabIndex={0} onKeyDown={e => {
    if (e.key === 'Escape') { setPicked(null); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && picked && !(e.target as HTMLElement).matches('input,select,textarea')) { e.preventDefault(); e.stopPropagation(); deletePicked(); }
  }}>
    <div className="dopesheet-heading"><strong>Dopesheet</strong><span title="Click a key to select it, drag to retime, Delete to remove">{animation.name} · {fps} fps</span>
      <button aria-label="Delete selected key" title="Delete the selected key (Delete)" disabled={!picked} onClick={deletePicked}>Delete key</button></div>
    <div className="dopesheet-scroll">
      <div className="dopesheet-row ruler-row"><span className="dopesheet-label">Frame</span>{track(ticks.map(frame =>
        <span className="dopesheet-tick" key={frame} style={{ left: TRACK_INSET + frame * PX_PER_FRAME }}>{frame}</span>), 'ruler-track')}</div>
      <div className="dopesheet-row overview-row"><span className="dopesheet-label">All keys</span>{track([...new Set(allTimes)].map(keyTime =>
        <button className="dopesheet-overview-key" key={keyTime} style={{ left: TRACK_INSET + keyTime * fps * PX_PER_FRAME }}
          aria-label={`All keys at frame ${frameOf(keyTime, fps)}`} onClick={() => onSeek(keyTime)} />))}</div>
      {keyedBones.map(bone => {
        const timelines = animation.bones?.[bone.id];
        const channels = CHANNELS.filter(channel => channelKeys(timelines, channel).length > 0);
        return <div key={bone.id}>
          <div className={`dopesheet-row bone-track-row ${bone.id === selectedBoneId ? 'selected' : ''}`}>
            <button className="dopesheet-label" onClick={() => onSelectBone(bone.id)}>{bone.name}</button>
            {track(null)}
          </div>
          {channels.map(channel => <div className="dopesheet-row" key={`${bone.id}-${channel}`}>
            <span className="dopesheet-label property-label">{channel}</span>
            {track(channelKeys(timelines, channel).map(key => <KeyMarker key={key.time}
              label={`${bone.name} ${channel}`} keyTime={key.time} fps={fps} onSeek={onSeek}
              {...marker(`bone:${bone.id}:${channel}:${key.time}`, () => onDeleteBoneKey(bone.id, channel, key.time))}
              onMove={moved(toTime => onMoveKey(bone.id, channel, key.time, toTime))}
              onSelect={() => onSelectKey(bone.id, channel, key.time)}
              selected={selectedCurveKey?.boneId === bone.id && selectedCurveKey.channel === channel && selectedCurveKey.time === key.time} />))}
          </div>)}
        </div>;
      })}
      {keyedSlots.map(slot => {
        const keys = animation.slots?.[slot.id]?.attachment ?? [];
        const colorKeys = animation.slots?.[slot.id]?.color ?? [];
        return <div key={slot.id}>
          <div className={`dopesheet-row bone-track-row ${slot.id === selectedSlotId ? 'selected' : ''}`}>
            <button className="dopesheet-label" onClick={() => onSelectSlot(slot.id)}>{slot.name} (slot)</button>
            {track(null)}
          </div>
          {keys.length > 0 && <div className="dopesheet-row">
            <span className="dopesheet-label property-label">attachment</span>
            {track(keys.map(key => <KeyMarker key={key.time} label={`${slot.name} attachment`}
              keyTime={key.time} fps={fps} onSeek={onSeek} {...marker(`attachment:${slot.id}:${key.time}`, () => onDeleteSlotKey(slot.id, key.time))}
              onMove={moved(toTime => onMoveSlotKey(slot.id, key.time, toTime))} onSelect={() => onSelectSlot(slot.id)} selected={false} />))}
          </div>}
          {colorKeys.length > 0 && <div className="dopesheet-row">
            <span className="dopesheet-label property-label">color</span>
            {track(colorKeys.map(key => <KeyMarker key={key.time} label={`${slot.name} color`}
              keyTime={key.time} fps={fps} onSeek={onSeek} {...marker(`color:${slot.id}:${key.time}`, () => onDeleteSlotColorKey(slot.id, key.time))}
              onMove={moved(toTime => onMoveSlotColorKey(slot.id, key.time, toTime))}
              onSelect={() => onSelectSlotColorKey(slot.id, key.time)}
              selected={selectedColorCurveKey?.slotId === slot.id && selectedColorCurveKey.time === key.time} />))}
          </div>}
        </div>;
      })}
      {(animation.drawOrder?.length ?? 0) > 0 && <div className="dopesheet-row">
        <span className="dopesheet-label">Draw order</span>
        {track(animation.drawOrder!.map(key => <KeyMarker key={key.time} label="draw order"
          keyTime={key.time} fps={fps} onSeek={onSeek} {...marker(`order:${key.time}`, () => onDeleteDrawOrderKey(key.time))}
          onMove={moved(toTime => onMoveDrawOrderKey(key.time, toTime))} onSelect={() => {}} selected={false} />))}
      </div>}
      {extraRows.map(row => <div className="dopesheet-row" key={row.label}>
        <span className="dopesheet-label property-label" title={row.label}>{row.label}</span>
        {track(row.times.map((keyTime, index) => <button key={`${keyTime}-${index}`}
          className="dopesheet-overview-key" style={{ left: TRACK_INSET + keyTime * fps * PX_PER_FRAME }}
          title={`${row.label} · frame ${frameOf(keyTime, fps)}`}
          aria-label={`${row.label} key at frame ${frameOf(keyTime, fps)}`}
          onClick={() => onSeek(keyTime)} />))}
      </div>)}
    </div>
  </section>;
}
