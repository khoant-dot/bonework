import { boneDisplayColor } from '../render/bone-colors';
import { useEffect, useState } from 'react';
import type { Id } from '../core/ids';
import type { Bone } from '../core/model';
import { ATTACHMENT_LABEL, type AttachmentNode, type SlotNode } from '../core/slot-tree';
import { AttachmentIcon, EyeIcon, SlotIcon } from './icons';

interface Props {
  bones: Bone[]; activeBones: boolean[]; selectedIds: readonly Id[]; setup: boolean;
  /** Slots (with their attachments) on each bone, in setup draw order. */
  slotsByBone: ReadonlyMap<Id, SlotNode[]>;
  selectedSlotId: Id | null;
  /** The attachment picked for editing on the selected slot, when one is. */
  selectedAttachmentKey: string | null;
  onSelect(id: Id): void; onToggle(id: Id): void; onReparent(id: Id, parentId: Id): void;
  onSelectSlot(id: Id): void; onSelectAttachment(slotId: Id, key: string): void; onToggleAttachment(slotId: Id, key: string): void;
}

type Row =
  | { kind: 'bone'; bone: Bone; depth: number }
  | { kind: 'slot'; node: SlotNode; depth: number }
  | { kind: 'attachment'; node: SlotNode; attachment: AttachmentNode; depth: number };

export function BoneTree({ bones, activeBones, selectedIds, setup, slotsByBone, selectedSlotId, selectedAttachmentKey,
  onSelect, onToggle, onReparent, onSelectSlot, onSelectAttachment, onToggleAttachment }: Props) {
  const [collapsed, setCollapsed] = useState<Id[]>([]);
  const [openSlots, setOpenSlots] = useState<Id[]>([]);
  const [showSlots, setShowSlots] = useState(true);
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
  const boneOfSlot = new Map<Id, Id>();
  for (const [boneId, nodes] of slotsByBone) for (const node of nodes) boneOfSlot.set(node.slot.id, boneId);
  useEffect(() => {
    const reveal = new Set(selectedIds.flatMap(ancestors));
    setCollapsed(ids => ids.filter(id => !reveal.has(id)));
  }, [selectedIds.join('|'), bones.map(b => `${b.id}:${b.parentId}`).join('|')]);
  // Selecting a slot (here or in the draw-order list) opens its bone's branch and its own attachment list.
  useEffect(() => {
    const boneId = selectedSlotId ? boneOfSlot.get(selectedSlotId) : undefined;
    if (!selectedSlotId || !boneId) return;
    const reveal = new Set([boneId, ...ancestors(boneId)]);
    setCollapsed(ids => ids.filter(id => !reveal.has(id)));
    setOpenSlots(ids => ids.includes(selectedSlotId) ? ids : [...ids, selectedSlotId]);
  }, [selectedSlotId]);
  const query = search.trim().toLocaleLowerCase();
  const has = (text: string) => text.toLocaleLowerCase().includes(query);
  const slotMatches = (node: SlotNode) => has(node.slot.name) || node.attachments.some(a => has(a.key));
  const boneMatches = (bone: Bone) => has(bone.name) || (showSlots && (slotsByBone.get(bone.id) ?? []).some(slotMatches));
  const matches = new Set(bones.filter(boneMatches).flatMap(b => [b.id, ...ancestors(b.id)]));
  const rows: Row[] = [];
  const visit = (parentId: Id | null, depth: number) => {
    for (const bone of children.get(parentId) ?? []) {
      if (query && !matches.has(bone.id)) continue;
      rows.push({ kind: 'bone', bone, depth });
      if (!query && collapsed.includes(bone.id)) continue;
      visit(bone.id, depth + 1); // Child bones first: the skeleton stays readable; the bone's own slots follow.
      if (showSlots) for (const node of slotsByBone.get(bone.id) ?? []) {
        if (query && !slotMatches(node)) continue;
        rows.push({ kind: 'slot', node, depth: depth + 1 });
        if (!query && !openSlots.includes(node.slot.id)) continue;
        for (const attachment of node.attachments) {
          if (query && !has(node.slot.name) && !has(attachment.key)) continue;
          rows.push({ kind: 'attachment', node, attachment, depth: depth + 2 });
        }
      }
    }
  };
  visit(null, 0);
  const selected = new Set(selectedIds);
  const slotCount = (boneId: Id) => showSlots ? slotsByBone.get(boneId)?.length ?? 0 : 0;
  return <>
    <div className="bone-tree-search"><input type="search" aria-label="Find bones" placeholder="Find bones, slots…" value={search}
      onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setSearch(''); }} />
      <button title="Show slots and images under their bones" aria-label="Show slots in tree" aria-pressed={showSlots}
        className={showSlots ? 'tree-toggle-on' : ''} onClick={() => setShowSlots(value => !value)}><SlotIcon /></button>
      <button title="Expand all" aria-label="Expand all bones" onClick={() => { setCollapsed([]); setOpenSlots([...boneOfSlot.keys()]); }}>⊞</button>
      <button title="Collapse all" aria-label="Collapse all bones" onClick={() => {
        setCollapsed(bones.filter(b => children.has(b.id) || slotCount(b.id) > 0).map(b => b.id)); setOpenSlots([]); }}>⊟</button>
    </div>
    <div className="bone-list" aria-label="Bone hierarchy">
      {rows.map(row => {
        if (row.kind === 'slot') {
          const { node, depth } = row, slot = node.slot, open = !!query || openSlots.includes(slot.id), isSelected = selectedSlotId === slot.id;
          return <div key={`slot:${slot.id}`} className="bone-tree-row slot-tree-row" style={{ paddingLeft: 4 + depth * 14 }}>
            {node.attachments.length ? <button className="bone-disclosure" aria-label={`${open ? 'Collapse' : 'Expand'} slot ${slot.name}`} aria-expanded={open}
              onClick={() => setOpenSlots(ids => ids.includes(slot.id) ? ids.filter(id => id !== slot.id) : [...ids, slot.id])}>{open ? '▾' : '▸'}</button>
              : <span className="bone-disclosure-spacer" />}
            <button className={`tree-item-row ${isSelected && !selectedAttachmentKey ? 'active' : ''} ${isSelected ? 'slot-selected' : ''}`}
              aria-pressed={isSelected && !selectedAttachmentKey} aria-label={`Slot ${slot.name}`} title={`Slot ${slot.name}`} onClick={() => onSelectSlot(slot.id)}>
              <SlotIcon /><span className="bone-tree-name">{slot.name}</span><small>{node.attachments.length}</small>
            </button>
          </div>;
        }
        if (row.kind === 'attachment') {
          const { node, attachment, depth } = row, slot = node.slot;
          const isSelected = selectedSlotId === slot.id && selectedAttachmentKey === attachment.key;
          const describe = `${ATTACHMENT_LABEL[attachment.kind]} ${attachment.key}${attachment.ownedBySkin ? ' (this skin)' : ''}`;
          return <div key={`att:${slot.id}:${attachment.key}`} className="bone-tree-row attachment-tree-row" style={{ paddingLeft: 4 + depth * 14 }}>
            <span className="bone-disclosure-spacer" />
            <button className={`tree-item-row ${isSelected ? 'active' : ''}`} aria-pressed={isSelected} aria-label={describe} title={describe}
              onClick={() => onSelectAttachment(slot.id, attachment.key)}>
              <AttachmentIcon kind={attachment.kind} /><span className="bone-tree-name">{attachment.key}</span>
              {attachment.ownedBySkin && <small className="skin-badge">skin</small>}
            </button>
            {setup ? <button className={`attachment-eye ${attachment.visible ? 'on' : ''}`} aria-pressed={attachment.visible}
              aria-label={`${attachment.visible ? 'Hide' : 'Show'} ${attachment.key} on ${slot.name}`}
              title={attachment.visible ? 'Drawn in the setup pose (click to hide)' : 'Click to draw this in the setup pose'}
              onClick={() => onToggleAttachment(slot.id, attachment.key)}><EyeIcon open={attachment.visible} /></button>
              : attachment.visible && <span className="attachment-eye on static" title="Drawn in the setup pose"><EyeIcon open /></span>}
          </div>;
        }
        const { bone, depth } = row;
        const active = activeBones[bones.indexOf(bone)], hasChildren = children.has(bone.id) || slotCount(bone.id) > 0;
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
            <svg style={{color:boneDisplayColor(bone,bones.indexOf(bone))}} className="bone-tree-icon" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4">
              <circle cx="5" cy="15" r="3" /><circle cx="5" cy="15" r=".7" fill="currentColor" />
              <path d="M4 12 15 3 8 16" /><circle cx="15.5" cy="3.5" r="1.5" />
            </svg><span className="bone-tree-name">{bone.name}</span>
          </button>
        </div>;
      })}
      {!rows.length && <p className="panel-help">No matching bones or slots.</p>}
    </div>
  </>;
}
