import { useEffect, useRef } from 'react';
import type { SkeletonDoc } from '../core/model';
import { HelpButton } from './HelpWindow';
import { exportSettingsErrors, type ExportSettings } from '../io/export';
import type { MediaFormat } from '../shared/api';
import './export-dialog.css';

export type ExportFormat = 'json' | 'png' | MediaFormat;
export interface RenderSettings {
  animationId: string; skinId: string; width: number; height: number;
  start: number; end: number; fps: number; transparent: boolean; background: string;
}
interface Props {
  hasSkinMix: boolean; doc: SkeletonDoc; name: string; format: ExportFormat; render: RenderSettings;
  atlas: Omit<ExportSettings, 'name'>; busy: boolean; progress: string; error: string | null;
  onFormat(format: ExportFormat): void; onRender(settings: RenderSettings): void;
  onAtlas(settings: Omit<ExportSettings, 'name'>): void; onClose(): void; onExport(): void;
}
const formats: [ExportFormat, string, string][] = [
  ['json', 'JSON', 'Skeleton data'], ['png', 'PNG', 'Image sequence'], ['gif', 'GIF', 'Animated image'],
  ['mp4', 'MP4', 'H.264 video'], ['mov', 'MOV', 'Video with alpha'],
];
export function ExportDialog(p: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const r = p.render, data = p.format === 'json';
  const atlas = (patch: Partial<ExportSettings>) => p.onAtlas({ ...p.atlas, ...patch });
  const preset = p.atlas.atlasExtension === '.atlas.txt' ? p.atlas.pma ? 'unity-pma' : 'unity-straight' : 'generic';
  const settingsErrors = exportSettingsErrors(p.atlas);
  const set = (patch: Partial<RenderSettings>) => p.onRender({ ...r, ...patch });
  const count = r.end - r.start + 1;
  const valid = data ? settingsErrors.length === 0
    : !!r.animationId && (!!r.skinId || p.hasSkinMix) && [r.width, r.height, r.start, r.end, r.fps].every(Number.isInteger)
      && r.width > 0 && r.height > 0 && r.width <= 2048 && r.height <= 2048
      && r.fps >= 1 && r.fps <= 240 && r.start >= 0 && count > 0 && count <= 600 && count * r.width * r.height <= 250000000
      && (p.format !== 'mp4' || (r.width % 2 === 0 && r.height % 2 === 0));
  return <dialog ref={ref} className="export-dialog" aria-label="Export" onKeyDown={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); if (!p.busy) p.onClose(); }}>
    <header><div><strong>Export</strong><span>{p.name}</span></div><HelpButton topic="export" /><button aria-label="Close export" disabled={p.busy} onClick={p.onClose}>×</button></header>
    <div className="export-body">
      <nav aria-label="Export format">{formats.map(([id, name, description]) => <button key={id} disabled={p.busy}
        aria-pressed={id === p.format} onClick={() => p.onFormat(id)}><strong>{name}</strong><small>{description}</small></button>)}</nav>
      <div className="export-options">
        <fieldset disabled={p.busy}><legend>{data ? 'Skeleton data' : 'Source'}</legend>
          {data ? <><label>Target<select aria-label="Export target" value={preset} onChange={e => atlas({
              atlasExtension: e.target.value === 'generic' ? '.atlas' : '.atlas.txt',
              pma: e.target.value !== 'unity-straight',
            })}><option value="unity-pma">Unity 3.8 · PMA (Gamma)</option><option value="unity-straight">Unity 3.8 · Straight alpha</option><option value="generic">Spine 3.8 · Generic</option></select></label>
            <label>Scale<input aria-label="Export scale" type="number" min="0.01" step="0.1" value={p.atlas.scale}
              onChange={e => atlas({ scale: Number(e.target.value) })} /></label>
            <div className="export-check-grid"><label className="export-check"><input type="checkbox" checked={p.atlas.prettyPrint ?? false} onChange={e => atlas({ prettyPrint: e.target.checked })} />Pretty print</label>
              <label className="export-check" title="Keep mesh edges, sizes and editor colors for re-import"><input type="checkbox" checked={p.atlas.nonessential !== false} onChange={e => atlas({ nonessential: e.target.checked })} />Nonessential data</label></div>
            <p className="export-hint">All {p.doc.animations.length} animations and {p.doc.skins.length} skins. Requires a Spine 3.8 runtime.</p></>
            : <><label>Animation<select aria-label="Export animation" value={r.animationId} onChange={e => {
              const anim = p.doc.animations.find(a => a.id === e.target.value)!;
              set({ animationId: anim.id });
            }}>{!p.doc.animations.length && <option value="">No animations</option>}{p.doc.animations.map(a => <option value={a.id} key={a.id}>{a.name}</option>)}</select></label>
              <label>Skin<select aria-label="Export skin" value={r.skinId} onChange={e => set({ skinId: e.target.value })}>
                {p.hasSkinMix && <option value="">Current skin mix</option>}{p.doc.skins.map(s => <option value={s.id} key={s.id}>{s.name}</option>)}</select></label></>}
        </fieldset>
        {data ? <><details className="export-packing"><summary>Texture packing <span>{p.atlas.maxSize} px · {p.atlas.pma ? 'PMA' : 'Straight alpha'}</span></summary><fieldset disabled={p.busy}>
          <label>Max page size<select aria-label="Atlas page size" value={p.atlas.maxSize} onChange={e => p.onAtlas({ ...p.atlas, maxSize: Number(e.target.value) })}>
            {[256,512,1024,2048,4096].map(n => <option key={n} value={n}>{n} × {n}</option>)}</select></label>
          <label>Padding<input aria-label="Atlas padding" type="number" min="0" max="64" value={p.atlas.padding} onChange={e => p.onAtlas({ ...p.atlas, padding: Number(e.target.value) })} /></label>
          <label>Atlas extension<select aria-label="Atlas extension" value={p.atlas.atlasExtension} onChange={e => p.onAtlas({ ...p.atlas, atlasExtension: e.target.value as '.atlas' | '.atlas.txt' })}>
            <option>.atlas.txt</option><option>.atlas</option></select></label>
          {([['pot','Power of two'], ['pma','Premultiplied alpha'], ['trim','Strip whitespace']] as const).map(([key,label]) =>
            <label className="export-check" key={key}><input type="checkbox" checked={p.atlas[key]} onChange={e => p.onAtlas({ ...p.atlas, [key]: e.target.checked })} />{label}</label>)}
        </fieldset></details>
          <fieldset disabled={p.busy} className="export-output"><legend>Output</legend>
            <code>{p.name}.json + {p.name}{p.atlas.atlasExtension} + PNG pages</code>
            <label className="export-check"><input type="checkbox" checked={p.atlas.unityGuide ?? false} onChange={e => atlas({ unityGuide: e.target.checked })} />Write Unity import guide</label>
            <p className="export-hint">{preset === 'generic' ? 'Use .atlas.txt when importing into Unity.' : p.atlas.pma
              ? 'Gamma projects: use PMA materials; disable “Alpha Is Transparency”. For Linear projects, choose Straight alpha.'
              : 'Linear or Gamma: enable “Straight Alpha Texture” on the Spine material and “Alpha Is Transparency” on textures.'}</p>
          </fieldset>
        </> : <>
          <fieldset disabled={p.busy}><legend>Image size</legend><div className="export-pair">
            <label>Width<input aria-label="Export width" type="number" min="1" max="2048" value={r.width} onChange={e => set({ width: Number(e.target.value) })} /></label>
            <label>Height<input aria-label="Export height" type="number" min="1" max="2048" value={r.height} onChange={e => set({ height: Number(e.target.value) })} /></label>
          </div><p className="export-hint">One fixed crop across the selected range.</p></fieldset>
          <fieldset disabled={p.busy}><legend>Frames</legend><label>FPS<input aria-label="Export FPS" type="number" min="1" max="240" value={r.fps} onChange={e => set({ fps: Number(e.target.value) })} /></label>
            <div className="export-pair"><label>From<input aria-label="Export start frame" type="number" min="0" value={r.start} onChange={e => set({ start: Number(e.target.value) })} /></label>
            <label>To (inclusive)<input aria-label="Export end frame" type="number" min="0" value={r.end} onChange={e => set({ end: Number(e.target.value) })} /></label></div>
            <p className="export-hint">{count > 0 ? count : 0} frames · {r.fps > 0 ? (Math.max(0,count) / r.fps).toFixed(2) : '—'} s</p>
          </fieldset>
          <fieldset disabled={p.busy}><legend>Background</legend><label className="export-check"><input type="checkbox" checked={p.format !== 'mp4' && r.transparent} disabled={p.format === 'mp4'} onChange={e => set({ transparent: e.target.checked })} />Transparent</label>
            <label>Color<input aria-label="Export background" type="color" value={r.background} disabled={p.format !== 'mp4' && r.transparent} onChange={e => set({ background: e.target.value })} /></label>
            <p className="export-hint">{p.format === 'mp4' ? 'H.264 · opaque background' : p.format === 'gif' ? '256 colors · binary transparency' : p.format === 'mov' ? 'QuickTime RLE · full alpha' : 'Lossless · full alpha'}</p>
          </fieldset>
        </>}
      </div>
    </div>
    <footer>{p.error && <p role="alert">{p.error}</p>}{p.progress && <p role="status">{p.progress}</p>}
      {!valid && <p className="export-hint">{data ? settingsErrors.join(' ') : 'Choose valid settings. Images: up to 2048 px, 600 frames and 250 million pixels.'}</p>}
      <div><span>Output location is chosen next</span><button disabled={p.busy} onClick={p.onClose}>Cancel</button>
        <button className="export-primary" disabled={p.busy || !valid} onClick={p.onExport}>Choose location and export</button></div>
    </footer>
  </dialog>;
}
