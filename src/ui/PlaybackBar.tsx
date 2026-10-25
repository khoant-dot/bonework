import { frameOf, SPEEDS, type Playback } from './playback';

interface Props {
  playback: Playback;
  duration: number;
  fps: number;
  enabled: boolean;
  onToggle(): void;
  onLoop(loop: boolean): void;
  onSpeed(speed: number): void;
  onSeek(time: number): void;
}

export function PlaybackBar({ playback, duration, fps, enabled, onToggle, onLoop, onSpeed, onSeek }: Props) {
  return (
    <footer className="playback">
      <button disabled={!enabled} onClick={onToggle}>{playback.playing ? 'Pause' : 'Play'}</button>
      <label><input type="checkbox" checked={playback.loop} onChange={e => onLoop(e.target.checked)} /> Loop</label>
      <select value={playback.speed} onChange={e => onSpeed(Number(e.target.value))} aria-label="Speed">
        {SPEEDS.map(s => <option key={s} value={s}>{s}×</option>)}
      </select>
      <input
        type="range" className="scrub" min={0} max={Math.max(duration, 0)} step={0.001}
        value={playback.time} disabled={!enabled} onChange={e => onSeek(Number(e.target.value))} aria-label="Time"
      />
      <span className="frame">frame {frameOf(playback.time, fps)} / {frameOf(duration, fps)}</span>
    </footer>
  );
}
