import { useState } from 'react';
export function OpacityControl({value,onCommit}:{value:number;onCommit(value:number):void}) {
  const percent=Math.round(value*10000)/100;
  const [draft,setDraft]=useState<number|null>(null);
  const commit=(n:number)=>{setDraft(null); if(Number.isFinite(n)) { const alpha=Math.max(0,Math.min(100,n))/100; if(alpha!==value) onCommit(alpha); }};
  return <div className="opacity-control">
    <input aria-label="Slot opacity slider" title="Opacity" type="range" min="0" max="100" step="1" value={draft??percent}
      onChange={e=>setDraft(Number(e.target.value))} onPointerUp={e=>commit(Number(e.currentTarget.value))}
      onKeyUp={e=>commit(Number(e.currentTarget.value))} onBlur={e=>{if(draft!==null)commit(Number(e.currentTarget.value));}}
      onPointerCancel={()=>setDraft(null)} />
    <label><input aria-label="Slot opacity" title="Opacity (0–100%)" type="number" min="0" max="100" step="1"
      key={percent} defaultValue={percent} onBlur={e=>{if(e.target.value!=='')commit(Number(e.target.value));}}
      onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}} /><span>%</span></label>
  </div>;
}
