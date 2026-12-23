import { boneDisplayColor } from '../render/bone-colors';
import { memo, useEffect, useRef, useState } from 'react';
import type { Id } from '../core/ids';
import type { Bone } from '../core/model';
import { ATTACHMENT_LABEL, type AttachmentNode, type SlotNode } from '../core/slot-tree';
import { AttachmentIcon, EyeIcon, SlotIcon, UiIcon } from './icons';

interface Props {
  bones: Bone[]; activeBones: boolean[]; selectedIds: readonly Id[]; setup: boolean;
  /** Slots (with their attachments) on each bone, in setup draw order. */
  slotsByBone: ReadonlyMap<Id, SlotNode[]>;
  selectedSlotId: Id | null;
  /** The attachment picked for editing on the selected slot, when one is. */
  selectedAttachmentKey: string | null;
  /** While animating: the attachment each slot draws at the playhead. The eyes show this instead of the setup pose. */
  shownBySlot?: ReadonlyMap<Id, string | null> | null;
  /** While animating: the slots with an attachment key at the playhead, and what that key shows (null hides). */
  keyedBySlot?: ReadonlyMap<Id, string | null> | null;
  /** Incrementing token to start inline rename on the current selection (e.g. F2 or Rename button). */
  renameToken?: number;
  /** Bone ids, joined by commas, that start folded: the bones that hold particles. Opening one by hand keeps it open. */
  foldOnce?: string;
  onSelect(id: Id): void; onToggle(id: Id): void; onReparent(id: Id, parentId: Id): void;
  onReparentSlot?(slotId: Id, boneId: Id): void;
  onMoveAttachment?(fromSlotId: Id, key: string, toSlotId: Id): void;
  onSelectSlot(id: Id): void; onSelectAttachment(slotId: Id, key: string): void; onToggleAttachment(slotId: Id, key: string): void;
  onRenameBone?(id: Id, name: string): void;
  onRenameSlot?(id: Id, name: string): void;
  onRenameAttachment?(slotId: Id, key: string, name: string): void;
}

type Row =
  | { kind: 'bone'; bone: Bone; depth: number }
  | { kind: 'slot'; node: SlotNode; depth: number }
  | { kind: 'attachment'; node: SlotNode; attachment: AttachmentNode; depth: number };

type RenameTarget =
  | { kind: 'bone'; id: Id; original: string }
  | { kind: 'slot'; id: Id; original: string }
  | { kind: 'attachment'; slotId: Id; key: string; original: string };

export const BoneTree = memo(function BoneTree({ bones, activeBones, selectedIds, setup, slotsByBone, selectedSlotId, selectedAttachmentKey,
  shownBySlot = null, keyedBySlot = null,
  renameToken = 0, foldOnce = '', onSelect, onToggle, onReparent, onReparentSlot, onMoveAttachment, onSelectSlot, onSelectAttachment, onToggleAttachment,
  onRenameBone, onRenameSlot, onRenameAttachment }: Props) {
  const [collapsed, setCollapsed] = useState<Id[]>([]);
  const folded = useRef(new Set<Id>());
  useEffect(() => {
    const fresh = foldOnce.split(',').filter(id => id && !folded.current.has(id));
    if (!fresh.length) return;
    fresh.forEach(id => folded.current.add(id));
    setCollapsed(list => [...list, ...fresh.filter(id => !list.includes(id))]);
  }, [foldOnce]);
  const [openSlots, setOpenSlots] = useState<Id[]>([]);
  const [filter, setFilter] = useState<{ bones: boolean; slots: boolean; attachments: boolean }>({
    bones: false, slots: false, attachments: false,
  });
  const anyFilter = filter.bones || filter.slots || filter.attachments;
  const showBones = !anyFilter || filter.bones;
  const showSlots = !anyFilter || filter.slots;
  const showAttachments = !anyFilter || filter.attachments;
  const toggleFilter = (key: 'bones' | 'slots' | 'attachments') =>
    setFilter(prev => ({ ...prev, [key]: !prev[key] }));
  const [search, setSearch] = useState('');
  const [dropTarget, setDropTarget] = useState<{ kind: 'bone' | 'slot'; id: Id } | null>(null);
  const [editing, setEditing] = useState<RenameTarget | null>(null);
  const [draft, setDraft] = useState('');
  const [renameError, setRenameError] = useState('');
  const renameInputRef = useRef<HTMLInputElement>(null);
  const cancelledRef = useRef(false);
  const lastRenameTokenRef = useRef(renameToken);
  const byId = new Map(bones.map(b => [b.id, b]));
  const indexById = new Map(bones.map((b, i) => [b.id, i]));
  const children = new Map<Id | null, Bone[]>();
  for (const bone of bones) children.set(bone.parentId, [...(children.get(bone.parentId) ?? []), bone]);
  const ancestors = (id: Id) => {
    const result: Id[] = []; let parent = byId.get(id)?.parentId;
    while (parent && !result.includes(parent)) { result.push(parent); parent = byId.get(parent)?.parentId; }
    return result;
  };
  const boneOfSlot = new Map<Id, Id>();
  const slotById = new Map<Id, SlotNode>();
  for (const [boneId, nodes] of slotsByBone) for (const node of nodes) {
    boneOfSlot.set(node.slot.id, boneId);
    slotById.set(node.slot.id, node);
  }
  const startRename = (target: RenameTarget) => {
    cancelledRef.current = false;
    setEditing(target);
    setDraft(target.original);
    setRenameError('');
  };
  const startRenameSelected = () => {
    if (selectedSlotId && selectedAttachmentKey !== null && onRenameAttachment) {
      if (anyFilter && !filter.attachments) setFilter(f => ({ ...f, attachments: true }));
      setOpenSlots(ids => ids.includes(selectedSlotId) ? ids : [...ids, selectedSlotId]);
      startRename({ kind: 'attachment', slotId: selectedSlotId, key: selectedAttachmentKey, original: selectedAttachmentKey });
      return;
    }
    if (selectedSlotId && onRenameSlot) {
      const node = slotById.get(selectedSlotId);
      if (node) {
        if (anyFilter && !filter.slots) setFilter(f => ({ ...f, slots: true }));
        startRename({ kind: 'slot', id: selectedSlotId, original: node.slot.name });
        return;
      }
    }
    if (selectedIds.length === 1 && onRenameBone) {
      const bone = byId.get(selectedIds[0]);
      if (bone) {
        if (anyFilter && !filter.bones) setFilter(f => ({ ...f, bones: true }));
        startRename({ kind: 'bone', id: bone.id, original: bone.name });
      }
    }
  };
  const commitRename = () => {
    if (!editing || cancelledRef.current) { setEditing(null); return; }
    const next = draft.trim();
    if (next === editing.original) { setEditing(null); setRenameError(''); return; }
    try {
      if (editing.kind === 'bone') onRenameBone?.(editing.id, next);
      else if (editing.kind === 'slot') onRenameSlot?.(editing.id, next);
      else onRenameAttachment?.(editing.slotId, editing.key, next);
      setEditing(null);
      setRenameError('');
    } catch (cause) {
      setRenameError(cause instanceof Error ? cause.message : String(cause));
      requestAnimationFrame(() => renameInputRef.current?.focus());
    }
  };
  const cancelRename = () => {
    cancelledRef.current = true;
    setEditing(null);
    setRenameError('');
  };
  useEffect(() => {
    if (editing && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [editing]);
  useEffect(() => {
    if (renameToken !== lastRenameTokenRef.current) {
      lastRenameTokenRef.current = renameToken;
      startRenameSelected();
    }
  }, [renameToken]);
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
  const slotMatches = (node: SlotNode) =>
    (showSlots && has(node.slot.name)) || (showAttachments && node.attachments.some(a => has(a.key)));
  const boneMatches = (bone: Bone) =>
    (showBones && has(bone.name)) || ((showSlots || showAttachments) && (slotsByBone.get(bone.id) ?? []).some(slotMatches));
  const matches = new Set(bones.filter(boneMatches).flatMap(b => [b.id, ...ancestors(b.id)]));
  const rows: Row[] = [];
  const emitSlot = (node: SlotNode, depth: number) => {
    if (showSlots) {
      if (query && !slotMatches(node)) return;
      rows.push({ kind: 'slot', node, depth });
      if (showAttachments && (!!query || openSlots.includes(node.slot.id))) {
        for (const attachment of node.attachments) {
          if (query && !has(node.slot.name) && !has(attachment.key)) continue;
          rows.push({ kind: 'attachment', node, attachment, depth: depth + 1 });
        }
      }
    } else if (showAttachments) {
      for (const attachment of node.attachments) {
        if (query && !has(attachment.key) && !has(node.slot.name)) continue;
        rows.push({ kind: 'attachment', node, attachment, depth });
      }
    }
  };
  const visit = (parentId: Id | null, depth: number) => {
    for (const bone of children.get(parentId) ?? []) {
      if (showBones) {
        if (query && !matches.has(bone.id)) continue;
        rows.push({ kind: 'bone', bone, depth });
        if (!query && collapsed.includes(bone.id)) continue;
        visit(bone.id, depth + 1); // Child bones first: the skeleton stays readable; the bone's own slots follow.
        if (showSlots || showAttachments) {
          for (const node of slotsByBone.get(bone.id) ?? []) emitSlot(node, depth + 1);
        }
      } else {
        visit(bone.id, depth);
        for (const node of slotsByBone.get(bone.id) ?? []) emitSlot(node, 0);
      }
    }
  };
  visit(null, 0);
  const selected = new Set(selectedIds);
  const slotCount = (boneId: Id) => {
    if (showSlots) return slotsByBone.get(boneId)?.length ?? 0;
    if (showAttachments) return (slotsByBone.get(boneId) ?? []).reduce((n, node) => n + node.attachments.length, 0);
    return 0;
  };
  const renderRenameInput = (ariaLabel: string) => (
    <input
      ref={renameInputRef}
      type="text"
      className="tree-rename-input"
      aria-label={ariaLabel}
      value={draft}
      onChange={e => { setDraft(e.target.value); setRenameError(''); }}
      onBlur={commitRename}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
        else if (e.key === 'Escape') { e.preventDefault(); cancelRename(); }
      }}
      onClick={e => e.stopPropagation()}
      onDoubleClick={e => e.stopPropagation()}
    />
  );
  return <>
    <div className="bone-tree-search"><input type="search" aria-label="Find bones" placeholder="Find bones, slots…" value={search}
      onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setSearch(''); }} />
      <span className="tree-filter-group" role="group" aria-label="Tree filters">
        <button type="button" title="Filter: show bones (combine with Slot / Attachment)" aria-label="Filter bones" aria-pressed={filter.bones}
          className={`tree-filter-btn ${filter.bones ? 'active' : ''}`} onClick={() => toggleFilter('bones')}><UiIcon name="bone" /></button>
        <button type="button" title="Filter: show slots (combine with Bone / Attachment)" aria-label="Filter slots" aria-pressed={filter.slots}
          className={`tree-filter-btn ${filter.slots ? 'active' : ''}`} onClick={() => toggleFilter('slots')}><SlotIcon /></button>
        <button type="button" title="Filter: show attachments (combine with Bone / Slot)" aria-label="Filter attachments" aria-pressed={filter.attachments}
          className={`tree-filter-btn ${filter.attachments ? 'active' : ''}`} onClick={() => toggleFilter('attachments')}><AttachmentIcon kind="region" /></button>
      </span>
      <button title="Expand all" aria-label="Expand all bones" onClick={() => { setCollapsed([]); setOpenSlots([...boneOfSlot.keys()]); }}>⊞</button>
      <button title="Collapse all" aria-label="Collapse all bones" onClick={() => {
        setCollapsed(bones.filter(b => children.has(b.id) || slotCount(b.id) > 0).map(b => b.id)); setOpenSlots([]); }}>⊟</button>
    </div>
    {renameError && <p className="tree-rename-error" role="alert">{renameError}</p>}
    <div className="bone-list" aria-label="Bone hierarchy" onKeyDown={e => {
      if (e.key === 'F2' && !editing) { e.preventDefault(); e.stopPropagation(); startRenameSelected(); }
    }}>
      {rows.map(row => {
        if (row.kind === 'slot') {
          const { node, depth } = row, slot = node.slot, open = !!query || openSlots.includes(slot.id), isSelected = selectedSlotId === slot.id;
          const isEditing = editing?.kind === 'slot' && editing.id === slot.id;
          const isSlotDrop = dropTarget?.kind === 'slot' && dropTarget.id === slot.id;
          return <div key={`slot:${slot.id}`} className={`bone-tree-row slot-tree-row ${isSlotDrop ? 'bone-drop-target' : ''}`} style={{ paddingLeft: 4 + depth * 14 }}
            onDragOver={e => { if (!setup || !onMoveAttachment || !e.dataTransfer.types.includes('application/x-bonework-attachment')) return;
              e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDropTarget({ kind: 'slot', id: slot.id }); }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropTarget(null); }}
            onDrop={e => { e.preventDefault(); setDropTarget(null);
              const raw = e.dataTransfer.getData('application/x-bonework-attachment');
              if (setup && raw && onMoveAttachment) {
                try { const { slotId: fromSlotId, key } = JSON.parse(raw) as { slotId: Id; key: string }; onMoveAttachment(fromSlotId, key, slot.id); } catch { /* ignore invalid payload */ }
              } }}>
            {showAttachments && node.attachments.length ? <button className="bone-disclosure" aria-label={`${open ? 'Collapse' : 'Expand'} slot ${slot.name}`} aria-expanded={open}
              onClick={() => setOpenSlots(ids => ids.includes(slot.id) ? ids.filter(id => id !== slot.id) : [...ids, slot.id])}>{open ? '▾' : '▸'}</button>
              : <span className="bone-disclosure-spacer" />}
            {isEditing ? <div className="tree-item-row active tree-rename-row"><SlotIcon />{renderRenameInput(`Rename slot ${slot.name}`)}</div>
              : <button className={`tree-item-row ${isSelected && !selectedAttachmentKey ? 'active' : ''} ${isSelected ? 'slot-selected' : ''}`}
                aria-pressed={isSelected && !selectedAttachmentKey} aria-label={`Slot ${slot.name}`}
                title={setup ? `Slot ${slot.name} (drag onto a bone to move · double-click or F2 to rename)` : `Slot ${slot.name} (double-click or F2 to rename)`}
                draggable={setup && !!onReparentSlot}
                onDragStart={e => { e.dataTransfer.setData('application/x-bonework-slot', slot.id); e.dataTransfer.effectAllowed = 'move'; }}
                onDragEnd={() => setDropTarget(null)}
                onClick={() => onSelectSlot(slot.id)}
                onDoubleClick={e => { e.stopPropagation(); onSelectSlot(slot.id); if (onRenameSlot) startRename({ kind: 'slot', id: slot.id, original: slot.name }); }}>
                <SlotIcon /><span className="bone-tree-name">{slot.name}</span><small>{node.attachments.length}</small>
              </button>}
          </div>;
        }
        if (row.kind === 'attachment') {
          const { node, attachment, depth } = row, slot = node.slot;
          const isSelected = selectedSlotId === slot.id && selectedAttachmentKey === attachment.key;
          const isEditing = editing?.kind === 'attachment' && editing.slotId === slot.id && editing.key === attachment.key;
          const describe = `${ATTACHMENT_LABEL[attachment.kind]} ${attachment.key}${attachment.ownedBySkin ? ' (this skin)' : ''}`;
          // In Setup the eye is the setup pose. While animating it is what the slot draws at the playhead, and a
          // click keys the slot at that frame, as the visibility dot does in Spine.
          const shown = !setup && shownBySlot ? shownBySlot.get(slot.id) === attachment.key : attachment.visible;
          const keyedHere = !setup && !!keyedBySlot?.has(slot.id), keyedName = keyedBySlot?.get(slot.id);
          const eyeState = !keyedHere ? '' : keyedName === attachment.key ? ' keyed' : keyedName === null ? ' keyed-hidden' : '';
          return <div key={`att:${slot.id}:${attachment.key}`} className="bone-tree-row attachment-tree-row" style={{ paddingLeft: 4 + depth * 14 }}>
            <span className="bone-disclosure-spacer" />
            {isEditing ? <div className="tree-item-row active tree-rename-row"><AttachmentIcon kind={attachment.kind} />{renderRenameInput(`Rename attachment ${attachment.key}`)}</div>
              : <button className={`tree-item-row ${isSelected ? 'active' : ''}`} aria-pressed={isSelected} aria-label={describe}
                title={setup ? `${describe} (drag onto another slot to move · double-click or F2 to rename)` : `${describe} (double-click or F2 to rename)`}
                draggable={setup && !!onMoveAttachment}
                onDragStart={e => { e.dataTransfer.setData('application/x-bonework-attachment', JSON.stringify({ slotId: slot.id, key: attachment.key })); e.dataTransfer.effectAllowed = 'move'; }}
                onDragEnd={() => setDropTarget(null)}
                onClick={() => onSelectAttachment(slot.id, attachment.key)}
                onDoubleClick={e => {
                  e.stopPropagation();
                  onSelectAttachment(slot.id, attachment.key);
                  if (onRenameAttachment) startRename({ kind: 'attachment', slotId: slot.id, key: attachment.key, original: attachment.key });
                }}>
                <AttachmentIcon kind={attachment.kind} /><span className="bone-tree-name">{attachment.key}</span>
                {attachment.ownedBySkin && <small className="skin-badge">skin</small>}
              </button>}
            <button className={`attachment-eye ${shown ? 'on' : ''}${eyeState}`} aria-pressed={shown}
              aria-label={`${shown ? 'Hide' : 'Show'} ${attachment.key} on ${slot.name}`}
              title={setup ? (shown ? 'Drawn in the setup pose (click to hide)' : 'Click to draw this in the setup pose')
                : `${shown ? 'Drawn at this frame: click to key the slot hidden here' : 'Click to key this image at this frame'}${
                  eyeState === ' keyed' ? ' · keyed at this frame' : eyeState === ' keyed-hidden' ? ' · the slot is keyed hidden at this frame' : ''}`}
              onClick={() => onToggleAttachment(slot.id, attachment.key)}><EyeIcon open={shown} /></button>
          </div>;
        }
        const { bone, depth } = row;
        const boneIndex = indexById.get(bone.id) ?? -1;
        const active = activeBones[boneIndex], hasChildren = children.has(bone.id) || slotCount(bone.id) > 0;
        const expanded = !!query || !collapsed.includes(bone.id);
        const isEditing = editing?.kind === 'bone' && editing.id === bone.id;
        const isBoneDrop = dropTarget?.kind === 'bone' && dropTarget.id === bone.id;
        return <div key={bone.id} className={`bone-tree-row ${isBoneDrop ? 'bone-drop-target' : ''}`} style={{ paddingLeft: 4 + depth * 14 }}
          onDragOver={e => {
            if (!setup) return;
            const acceptsBone = e.dataTransfer.types.includes('application/x-bonework-bone');
            const acceptsSlot = !!onReparentSlot && e.dataTransfer.types.includes('application/x-bonework-slot');
            if (!acceptsBone && !acceptsSlot) return;
            e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDropTarget({ kind: 'bone', id: bone.id });
          }}
          onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropTarget(null); }}
          onDrop={e => {
            e.preventDefault(); setDropTarget(null);
            if (!setup) return;
            const slotId = e.dataTransfer.getData('application/x-bonework-slot');
            if (slotId && onReparentSlot) { onReparentSlot(slotId as Id, bone.id); return; }
            const id = e.dataTransfer.getData('application/x-bonework-bone');
            if (id) onReparent(id as Id, bone.id);
          }}>
          {hasChildren ? <button className="bone-disclosure" aria-label={`${expanded ? 'Collapse' : 'Expand'} ${bone.name}`} aria-expanded={expanded}
            onClick={() => setCollapsed(ids => ids.includes(bone.id) ? ids.filter(id => id !== bone.id) : [...ids, bone.id])}>{expanded ? '▾' : '▸'}</button>
            : <span className="bone-disclosure-spacer" />}
          {isEditing ? <div className="bone-row active tree-rename-row">
            <svg style={{color:boneDisplayColor(bone,boneIndex)}} className="bone-tree-icon" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4">
              <circle cx="5" cy="15" r="3" /><circle cx="5" cy="15" r=".7" fill="currentColor" />
              <path d="M4 12 15 3 8 16" /><circle cx="15.5" cy="3.5" r="1.5" />
            </svg>{renderRenameInput(`Rename bone ${bone.name}`)}
          </div>
          : <button className={`bone-row ${selected.has(bone.id) ? 'active' : ''} ${!active ? 'skin-inactive' : ''}`}
            aria-pressed={selected.has(bone.id)} title={active ? `${bone.name} (double-click or F2 to rename)` : `${bone.name} is inactive in this skin`}
            draggable={setup && !!bone.parentId} onDragStart={e => { e.dataTransfer.setData('application/x-bonework-bone', bone.id); e.dataTransfer.effectAllowed = 'move'; }}
            onDragEnd={() => setDropTarget(null)}
            onMouseDown={e => { if (e.shiftKey) e.preventDefault(); }}
            onClick={e => e.ctrlKey || e.metaKey || e.shiftKey ? onToggle(bone.id) : onSelect(bone.id)}
            onDoubleClick={e => { e.stopPropagation(); onSelect(bone.id); if (onRenameBone) startRename({ kind: 'bone', id: bone.id, original: bone.name }); }}>
            <svg style={{color:boneDisplayColor(bone,boneIndex)}} className="bone-tree-icon" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4">
              <circle cx="5" cy="15" r="3" /><circle cx="5" cy="15" r=".7" fill="currentColor" />
              <path d="M4 12 15 3 8 16" /><circle cx="15.5" cy="3.5" r="1.5" />
            </svg><span className="bone-tree-name">{bone.name}</span>
          </button>}
        </div>;
      })}
      {!rows.length && <p className="panel-help">No matching bones or slots.</p>}
    </div>
  </>;
});
