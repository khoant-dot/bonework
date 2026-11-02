import { frameOf, SPEEDS, type Playback } from './playback';

interface Props {
  playback: Playback;
  duration: number;
  fps: number;
  enabled: boolean;
  onToggle(): void;
  onReverse(): void;
  onStop(): void;
  onLoop(loop: boolean): void;
  onSpeed(speed: number): void;
  onFrame(frame: number): void;
  onFps(fps: number): void;
}

export function PlaybackBar({ playback, duration, fps, enabled, onToggle, onReverse, onStop, onLoop, onSpeed, onFrame, onFps }: Props) {
  return (
    <footer className="playback">
      <button aria-label="Play reverse" title="Play reverse" disabled={!enabled} onClick={onReverse}>◀</button>
      <button aria-label={playback.playing ? 'Pause' : 'Play'} title={playback.playing ? 'Pause' : 'Play'} disabled={!enabled} onClick={onToggle}>{playback.playing ? 'Ⅱ' : '▶'}</button>
      <button aria-label="Stop" title="Stop and return to frame 0" disabled={!enabled} onClick={onStop}>■</button>
      <button aria-label="Previous frame" disabled={!enabled || frameOf(playback.time, fps) <= 0}
        onClick={() => onFrame(Math.max(0, frameOf(playback.time, fps) - 1))}>Prev</button>
      <button aria-label="Next frame" disabled={!enabled} onClick={() => onFrame(frameOf(playback.time, fps) + 1)}>Next</button>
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
    </footer>
  );
}
