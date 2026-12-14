import { useState } from 'react';
import { IconButton } from './IconButton';
import { AttachmentIcon, SlotIcon } from './icons';
import { attachmentKind } from '../core/slot-tree';
import type { Id } from '../core/ids';
import type { SkeletonDoc, Slot } from '../core/model';
import { attachmentRemovalDependencies, slotRemovalDependencies } from '../core/slot-management';

interface Props {
  doc: SkeletonDoc;
  slot: Slot;
  /** The attachment shown for the slot, and the skin that owns it (the default skin unless the active skin overrides it). */
  attachmentKey: string | null;
  attachmentSkinId: Id | null;
  onRenameSlot(name: string): void;
  onDuplicateSlot(): void;
  onDeleteSlot(): void;
  onRenameAttachment(key: string, name: string): void;
  onDeleteAttachment(skinId: Id, key: string): void;
}

/** Inline name fields for a slot and its edited attachment, with rename and delete icons. Drafts reset when the names change. */
export function SlotActions(props: Props) {
  return <div className="slot-manager">
    <SlotActionForm key={`${props.slot.id}:${props.slot.name}:${props.attachmentKey ?? ''}`} {...props} />
  </div>;
}

function SlotActionForm({ doc, slot, attachmentKey, attachmentSkinId, onRenameSlot, onDuplicateSlot, onDeleteSlot, onRenameAttachment, onDeleteAttachment }: Props) {
  const [slotName, setSlotName] = useState(slot.name);
  const [attachmentName, setAttachmentName] = useState(attachmentKey ?? '');
  const [confirm, setConfirm] = useState<'slot' | 'attachment' | null>(null);
  const [error, setError] = useState('');
  const owner = doc.skins.find(skin => skin.id === attachmentSkinId);
  const entry = owner?.entries.find(item => item.slotId === slot.id && item.key === attachmentKey);
  const kind = entry ? attachmentKind(entry.attachment) : null;
  const perform = (operation: () => void) => {
    try { operation(); setError(''); setConfirm(null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  };
  const slotDependencies = confirm === 'slot' ? slotRemovalDependencies(doc, [slot.id]) : [];
  const attachmentDependencies = confirm === 'attachment' && attachmentKey !== null && attachmentSkinId
    ? attachmentRemovalDependencies(doc, attachmentSkinId, slot.id, attachmentKey) : [];
  const attachmentCount = doc.skins.reduce((n, skin) => n + skin.entries.filter(entry => entry.slotId === slot.id).length, 0);
  return <>
    <form onSubmit={e => { e.preventDefault(); perform(() => onRenameSlot(slotName)); }}>
      <div className="name-row"><SlotIcon /><input aria-label="Slot name" title="Slot name" value={slotName} onChange={e => { setSlotName(e.target.value); setError(''); }} />
        <IconButton type="submit" icon="rename" label="Rename slot" disabled={slotName === slot.name} />
        <IconButton icon="duplicate" label="Duplicate slot" onClick={() => perform(onDuplicateSlot)} />
        <IconButton icon="trash" label="Delete slot" onClick={() => { setConfirm('slot'); setError(''); }} />
      </div>
    </form>
    {attachmentKey !== null && <form onSubmit={e => { e.preventDefault(); perform(() => onRenameAttachment(attachmentKey, attachmentName)); }}>
      <div className="name-row">{kind && <AttachmentIcon kind={kind} />}<input aria-label="Attachment name" title="Attachment name (renames it in every skin)" value={attachmentName}
        onChange={e => { setAttachmentName(e.target.value); setError(''); }} />
        <IconButton type="submit" icon="rename" label="Rename attachment" disabled={attachmentName === attachmentKey} />
        <IconButton icon="trash" label="Delete attachment" disabled={!attachmentSkinId}
          onClick={() => { setConfirm('attachment'); setError(''); }} />
      </div>
    </form>}
    {confirm === 'slot' && <div className="skin-action-detail" role="group" aria-label="Confirm slot deletion">
      {slotDependencies.length ? <><p>This slot is still used:</p><ul>{slotDependencies.map((item, i) => <li key={i}>{item}</li>)}</ul>
        <p>Change these links before deleting.</p></>
        : <p>Delete slot “{slot.name}” with {attachmentCount} attachment{attachmentCount === 1 ? '' : 's'} and its animation keys?</p>}
      <div className="skin-action-buttons">
        <button type="button" aria-label="Confirm delete slot" disabled={slotDependencies.length > 0} onClick={() => perform(onDeleteSlot)}>Delete slot</button>
        <button type="button" onClick={() => { setConfirm(null); setError(''); }}>Cancel</button>
      </div>
    </div>}
    {confirm === 'attachment' && attachmentKey !== null && attachmentSkinId && <div className="skin-action-detail" role="group" aria-label="Confirm attachment deletion">
      {attachmentDependencies.length ? <><p>This attachment is still used:</p><ul>{attachmentDependencies.map((item, i) => <li key={i}>{item}</li>)}</ul>
        <p>Change these links before deleting.</p></>
        : <p>Delete “{attachmentKey}” from skin “{owner?.name ?? '?'}”, with its deform keys? The image file stays in the project.</p>}
      <div className="skin-action-buttons">
        <button type="button" aria-label="Confirm delete attachment" disabled={attachmentDependencies.length > 0}
          onClick={() => perform(() => onDeleteAttachment(attachmentSkinId, attachmentKey))}>Delete attachment</button>
        <button type="button" onClick={() => { setConfirm(null); setError(''); }}>Cancel</button>
      </div>
    </div>}
    {error && <p role="alert">{error}</p>}
  </>;
}
