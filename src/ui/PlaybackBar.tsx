import type { RefObject } from 'react';
import { frameOf, SPEEDS, type Playback } from './playback';
import { UiIcon } from './icons';

interface Props {
  playback: Playback;
  duration: number;
  fps: number;
  enabled: boolean;
  mixPreviewOpen: boolean;
  mixTriggerRef: RefObject<HTMLButtonElement | null>;
  onToggle(): void;
  onReverse(): void;
  onStop(): void;
  onLoop(loop: boolean): void;
  onSpeed(speed: number): void;
  onFrame(frame: number): void;
  onFps(fps: number): void;
  onToggleMixPreview(): void;
}

export function PlaybackBar({ playback, duration, fps, enabled, mixPreviewOpen, mixTriggerRef, onToggle, onReverse, onStop, onLoop, onSpeed, onFrame, onFps, onToggleMixPreview }: Props) {
  return (
    <footer className="playback">
      <button aria-label="Play reverse" title="Play reverse" disabled={!enabled} onClick={onReverse} className="icon-btn flip-x"><UiIcon name="play" /></button>
      <button aria-label={playback.playing ? 'Pause' : 'Play'} title={playback.playing ? 'Pause (Enter, or D over the Dopesheet / Graph)' : 'Play (Enter, or D over the Dopesheet / Graph)'} disabled={!enabled} onClick={onToggle} className="icon-btn"><UiIcon name={playback.playing ? 'pause' : 'play'} /></button>
      <button aria-label="Stop" title="Stop and return to frame 0" disabled={!enabled} onClick={onStop} className="icon-btn"><UiIcon name="stop" /></button>
      <button aria-label="Previous frame" title="Previous frame" className="icon-btn" disabled={!enabled || frameOf(playback.time, fps) <= 0}
        onClick={() => onFrame(Math.max(0, frameOf(playback.time, fps) - 1))}><UiIcon name="prev" /></button>
      <button aria-label="Next frame" title="Next frame" className="icon-btn" disabled={!enabled} onClick={() => onFrame(frameOf(playback.time, fps) + 1)}><UiIcon name="next" /></button>
      <label><input type="checkbox" checked={playback.loop} onChange={e => onLoop(e.target.checked)} /> Loop</label>
      <select value={playback.speed} onChange={e => onSpeed(Number(e.target.value))} aria-label="Speed">
        {SPEEDS.map(s => <option key={s} value={s}>{s}×</option>)}
      </select>
      <select value={fps} onChange={e => onFps(Number(e.target.value))} aria-label="Frames per second">
        {[60, 24, 25, 30].map(value => <option key={value} value={value}>{value} fps</option>)}
        {![60, 24, 25, 30].includes(fps) && <option value={fps}>{fps} fps</option>}
      </select>
      <label>Frame <input className="frame-input" type="number" min={0} step={1} disabled={!enabled}
        value={frameOf(playback.time, fps)} onChange={e => { const frame = Number(e.target.value); if (Number.isFinite(frame)) onFrame(frame); }} aria-label="Frame" /></label>
      <span className="frame">frame {frameOf(playback.time, fps)} / {frameOf(duration, fps)}</span>
      <button
        ref={mixTriggerRef}
        type="button"
        className="mix-preview-trigger"
        disabled={!enabled}
        aria-pressed={mixPreviewOpen}
        title="Preview crossfading or layering two animations"
        onClick={onToggleMixPreview}
      >Mix preview</button>
    </footer>
  );
}
