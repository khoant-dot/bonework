import './mesh-toolbar.css';
import type { TraceOptions } from '../core/mesh-trace';
import { HelpButton } from './HelpWindow';
export type MeshMode = 'modify' | 'create' | 'delete' | 'connect' | 'new';
export interface MeshView { triangles: boolean; dim: boolean; isolate: boolean }
interface Props {
  name?: string; kind?: string; editing: boolean; mode: MeshMode; points: number; vertices: number;
  view: MeshView; selected: number | null;
  onStart(): void; onFinish(): void; onMode(mode: MeshMode): void;
  onReset(): void; onGenerate(): void; onSplit(): void; onDelete(): void;
  onCloseHull(): void; onCancelHull(): void; onUndoPoint(): void; onView(view: MeshView): void;
  onTrace(): void; traceDisabled?: boolean;
  trace?: { options: TraceOptions; count: number; note?: string; error?: string;
    onChange(options: TraceOptions): void; onApply(): void; onCancel(): void };
}
export function MeshToolbar(p: Props) {
  if (!p.editing) return p.kind ? <button className="mesh-launch" aria-label={p.kind==='region'?'Convert to mesh':'Edit vertices'} onClick={p.onStart}>Edit Mesh</button> : null;
  const hints: Record<MeshMode,string>={modify:'Drag a vertex to adjust the mesh. Double-click inside or on an edge to add a vertex.',create:'Click inside the mesh or on an edge to add vertices.',delete:'Click a vertex to delete it.',connect:'Click two vertices to connect an edge.',new:'Click around the image. Click the first point or Close Outline to finish.'};
  return <section className="mesh-toolbar" aria-label="Mesh workspace">
    <header><strong>{p.editing ? 'EDIT MESH' : 'MESH'}</strong><span>{p.name ?? 'Select an image in the viewport'}</span>
      <HelpButton topic="mesh" />
      {p.editing && <small>{p.trace ? `${p.trace.count} preview vertices` : `${p.vertices} vertices`}</small>}
      {p.kind && !p.editing && <button aria-label={p.kind==='region'?'Convert to mesh':'Edit vertices'} onClick={p.onStart}>{p.kind==='region'?'Create Mesh':'Edit Mesh'}</button>}
      {p.editing && !p.trace && <button aria-label="Finish mesh edit" onClick={p.onFinish}>Done</button>}
    </header>
    {p.trace ? <div className="mesh-trace-controls" role="group" aria-label="Trace mesh preview">
      <div className="mesh-tool-row">
        <strong>Trace</strong>
        <label title="Ignore pixels whose alpha is below this value (1–255).">Alpha cutoff<input aria-label="Trace alpha cutoff" type="number" min="1" max="255" value={Number.isFinite(p.trace.options.threshold)?p.trace.options.threshold:''} onChange={e=>p.trace!.onChange({...p.trace!.options,threshold:e.target.valueAsNumber})}/></label>
        <label title="Maximum outline simplification in image pixels. Lower values keep more detail.">Simplify<input aria-label="Trace simplify pixels" type="number" min="0" max="32" step="0.5" value={Number.isFinite(p.trace.options.tolerance)?p.trace.options.tolerance:''} onChange={e=>p.trace!.onChange({...p.trace!.options,tolerance:e.target.valueAsNumber})}/><small>px</small></label>
        <label title="Space around visible pixels, bounded to the image edges.">Margin<input aria-label="Trace margin pixels" type="number" min="0" max="32" value={Number.isFinite(p.trace.options.padding)?p.trace.options.padding:''} onChange={e=>p.trace!.onChange({...p.trace!.options,padding:e.target.valueAsNumber})}/><small>px</small></label>
        <span className="mesh-trace-actions"><button onClick={p.trace.onCancel}>Cancel Trace</button><button className="mesh-trace-apply" disabled={!!p.trace.error || !p.trace.count} onClick={p.trace.onApply}>Apply Trace</button></span>
      </div>
      <p role={p.trace.error ? 'alert' : 'status'} className={p.trace.error ? 'trace-error' : ''}>{p.trace.error ?? p.trace.note ?? 'Preview only. Apply replaces the outline; Undo restores your mesh.'}</p>
    </div> : p.editing ? <><div className="mesh-tool-row" role="toolbar" aria-label="Mesh creation tools">
      {(['modify','create','delete','connect'] as const).map(mode=><button key={mode} aria-pressed={p.mode===mode} onClick={()=>p.onMode(mode)}>{mode[0].toUpperCase()+mode.slice(1)}</button>)}
      <span className="mesh-tool-separator"/>
      <button aria-pressed={p.mode==='new'} onClick={()=>p.onMode('new')}>New</button>
      <button disabled={p.mode==='new'} onClick={p.onReset}>Reset</button><button disabled={p.mode==='new'} onClick={p.onGenerate}>Generate</button>
      <button disabled={p.mode==='new'||p.traceDisabled} title={p.traceDisabled ? 'Unbind weights before tracing a new outline.' : 'Trace the visible image into a mesh outline.'} onClick={p.onTrace}>Trace</button>
      <button aria-label="Insert after vertex" disabled={p.selected===null} onClick={p.onSplit}>Split Edge</button>
      <button aria-label="Delete vertex" disabled={p.selected===null} onClick={p.onDelete}>Delete Selected</button>
    </div><div className="mesh-tool-row mesh-tool-options">
      {p.mode==='new' ? <><span>{p.points} outline points</span><button disabled={p.points<3} onClick={p.onCloseHull}>Close Outline</button><button disabled={!p.points} onClick={p.onUndoPoint}>Undo Point</button><button onClick={p.onCancelHull}>Cancel Outline</button></>
        : (['triangles','dim','isolate'] as const).map(key=><label key={key}><input type="checkbox" checked={p.view[key]} onChange={e=>p.onView({...p.view,[key]:e.target.checked})}/>{key[0].toUpperCase()+key.slice(1)}</label>)}
      <span className="mesh-tool-hint">{hints[p.mode]}</span>
    </div></> : <p>Choose an image, then Create Mesh. Mesh tools appear here while editing.</p>}
  </section>;
}
