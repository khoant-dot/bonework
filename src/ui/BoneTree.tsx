import { useEffect, useState } from 'react';
import type { Id } from '../core/ids';
import type { Bone } from '../core/model';

interface Props {
  bones: Bone[]; activeBones: boolean[]; selectedIds: readonly Id[]; setup: boolean;
  onSelect(id: Id): void; onToggle(id: Id): void; onReparent(id: Id, parentId: Id): void;
}

export function BoneTree({ bones, activeBones, selectedIds, setup, onSelect, onToggle, onReparent }: Props) {
  const [collapsed, setCollapsed] = useState<Id[]>([]);
  const [search, setSearch] = useState('');
  const [dropTarget, setDropTarget] = useState<Id | null>(null);
  const byId = new Map(bones.map(b => [b.id, b]));
  const children = new Map<Id | null, Bone[]>();
  for (const bone of bones) children.set(bone.parentId, [...(children.get(bone.parentId) ?? []), bone]);
  const ancestors = (id: Id) => {
    const result: Id[] = []; let parent = byId.get(id)?.parentId;
    while (parent && !result.includes(parent)) { result.push(parent); parent = byId.get(parent)?.parentId; }
    return result;
  };
  useEffect(() => {
    const reveal = new Set(selectedIds.flatMap(ancestors));
    setCollapsed(ids => ids.filter(id => !reveal.has(id)));
  }, [selectedIds.join('|'), bones.map(b => `${b.id}:${b.parentId}`).join('|')]);
  const query = search.trim().toLocaleLowerCase();
  const matches = new Set(bones.filter(b => b.name.toLocaleLowerCase().includes(query)).flatMap(b => [b.id, ...ancestors(b.id)]));
  const rows: { bone: Bone; depth: number }[] = [];
  const visit = (parentId: Id | null, depth: number) => {
    for (const bone of children.get(parentId) ?? []) {
      if (query && !matches.has(bone.id)) continue;
      rows.push({ bone, depth });
      if (query || !collapsed.includes(bone.id)) visit(bone.id, depth + 1);
    }
  };
  visit(null, 0);
  const selected = new Set(selectedIds);
  return <>
    <div className="bone-tree-search"><input type="search" aria-label="Find bones" placeholder="Find bones…" value={search}
      onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setSearch(''); }} />
      <button title="Expand all bones" aria-label="Expand all bones" onClick={() => setCollapsed([])}>⊞</button>
      <button title="Collapse all bones" aria-label="Collapse all bones" onClick={() => setCollapsed(bones.filter(b => children.has(b.id)).map(b => b.id))}>⊟</button>
    </div>
    <div className="bone-list" aria-label="Bone hierarchy">
      {rows.map(({ bone, depth }) => {
        const active = activeBones[bones.indexOf(bone)], hasChildren = children.has(bone.id);
        const expanded = !!query || !collapsed.includes(bone.id);
        return <div key={bone.id} className={`bone-tree-row ${dropTarget === bone.id ? 'bone-drop-target' : ''}`} style={{ paddingLeft: 4 + depth * 14 }}
          onDragOver={e => { if (!setup || !e.dataTransfer.types.includes('application/x-bonework-bone')) return;
            e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDropTarget(bone.id); }}
          onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropTarget(null); }}
          onDrop={e => { e.preventDefault(); setDropTarget(null); const id = e.dataTransfer.getData('application/x-bonework-bone'); if (setup && id) onReparent(id as Id, bone.id); }}>
          {hasChildren ? <button className="bone-disclosure" aria-label={`${expanded ? 'Collapse' : 'Expand'} ${bone.name}`} aria-expanded={expanded}
            onClick={() => setCollapsed(ids => ids.includes(bone.id) ? ids.filter(id => id !== bone.id) : [...ids, bone.id])}>{expanded ? '▾' : '▸'}</button>
            : <span className="bone-disclosure-spacer" />}
          <button className={`bone-row ${selected.has(bone.id) ? 'active' : ''} ${!active ? 'skin-inactive' : ''}`}
            aria-pressed={selected.has(bone.id)} title={active ? bone.name : `${bone.name} is inactive in this skin`}
            draggable={setup && !!bone.parentId} onDragStart={e => { e.dataTransfer.setData('application/x-bonework-bone', bone.id); e.dataTransfer.effectAllowed = 'move'; }}
            onDragEnd={() => setDropTarget(null)} onClick={e => e.ctrlKey || e.metaKey || e.shiftKey ? onToggle(bone.id) : onSelect(bone.id)}>
            <svg className="bone-tree-icon" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4">
              <circle cx="5" cy="15" r="3" /><circle cx="5" cy="15" r=".7" fill="currentColor" />
              <path d="M4 12 15 3 8 16" /><circle cx="15.5" cy="3.5" r="1.5" />
            </svg><span className="bone-tree-name">{bone.name}</span>
          </button>
        </div>;
      })}
      {!rows.length && <p className="panel-help">No matching bones.</p>}
    </div>
  </>;
}
