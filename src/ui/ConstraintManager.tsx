import { TreeDeleteButton } from './TreeDeleteButton';
import { useState } from 'react';
import { constraintList, type ConstraintKind } from '../core/constraint-order';
import type { SkeletonDoc } from '../core/model';
import { UiIcon } from './icons';
interface Props {
  doc: SkeletonDoc;
  setup: boolean;
  selected?: { kind: ConstraintKind; name: string } | null;
  onSelect?(kind: ConstraintKind, name: string): void;
  onDelete(kind: ConstraintKind, name: string): void;
  onMove(kind: ConstraintKind, name: string, delta: -1 | 1): void;
}
/** A list this long is easier to search than to read. */
const FIND_FROM = 4;
const KIND_ICON = { ik: 'ik', transform: 'transform', path: 'path' } as const;
export function ConstraintManager({doc,setup,onMove,selected,onSelect,onDelete}:Props) {
  const [query,setQuery]=useState('');
  const list=constraintList(doc), q=list.length>=FIND_FROM?query.toLowerCase():'';
  const visible=list.filter(c=>[c.name,c.kind,c.target,...c.bones].join(' ').toLowerCase().includes(q));
  return <section className="constraint-manager bone-properties" aria-label="Constraint manager">
    {!onSelect && <h2>Constraints <span className="count-badge">{list.length}</span></h2>}
    {list.length>=FIND_FROM && <input aria-label="Find constraints" placeholder="Find name, bone or target…" value={query} onChange={e=>setQuery(e.target.value)} />}
    {list.length>1 && <p className="panel-help constraint-order-note">Applied from top to bottom</p>}
    {visible.map(c=>{const index=list.indexOf(c);return <div className="constraint-summary" key={`${c.kind}-${c.name}`}>
      <button className={`constraint-jump${selected?.kind===c.kind&&selected.name===c.name?' active':''}`}
        aria-label={`Edit ${c.kind} constraint ${c.name}`} title={`${c.kind==='ik'?'IK':c.kind} constraint ${c.name}: ${c.bones.join(', ')} → ${c.target}`}
        aria-pressed={selected === undefined ? undefined : selected?.kind===c.kind&&selected.name===c.name}
        onClick={()=>{
        if(onSelect){onSelect(c.kind,c.name);return;}
        const node=Array.from(document.querySelectorAll<HTMLDetailsElement>('[data-constraint-name]')).find(n=>n.dataset.constraintName===c.name&&n.dataset.constraintKind===c.kind);
        if(node){node.open=true;node.scrollIntoView({block:'nearest'});node.querySelector('summary')?.focus();}
      }}><span className="constraint-line"><small className="constraint-index">{index+1}</small><UiIcon name={KIND_ICON[c.kind]} />{c.name}</span>
        <small>{c.bones.join(', ')} → {c.target}</small></button>
      {setup&&<><button aria-label={`Move ${c.name} earlier`} title="Apply earlier" disabled={index===0} onClick={()=>onMove(c.kind,c.name,-1)}>↑</button>
      <button aria-label={`Move ${c.name} later`} title="Apply later" disabled={index===list.length-1} onClick={()=>onMove(c.kind,c.name,1)}>↓</button></>}
      <TreeDeleteButton kind={`${c.kind} constraint`} name={c.name} onDelete={() => onDelete(c.kind, c.name)} />
    </div>;})}
    {!visible.length&&<p className="panel-help">{list.length?'No matching constraints.':'Select a bone, then press + IK, + Transform or + Path.'}</p>}
  </section>;
}
