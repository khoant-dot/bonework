import { useState } from 'react';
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
  onDeleteSlot(): void;
  onRenameAttachment(key: string, name: string): void;
  onDeleteAttachment(skinId: Id, key: string): void;
}

/** Rename / delete a slot and its shown attachment. The disclosure stays open across renames; only the drafts reset. */
export function SlotActions(props: Props) {
  return <details className="slot-manager">
    <summary>Rename / delete</summary>
    <SlotActionForm key={`${props.slot.id}:${props.slot.name}:${props.attachmentKey ?? ''}`} {...props} />
  </details>;
}

function SlotActionForm({ doc, slot, attachmentKey, attachmentSkinId, onRenameSlot, onDeleteSlot, onRenameAttachment, onDeleteAttachment }: Props) {
  const [slotName, setSlotName] = useState(slot.name);
  const [attachmentName, setAttachmentName] = useState(attachmentKey ?? '');
  const [confirm, setConfirm] = useState<'slot' | 'attachment' | null>(null);
  const [error, setError] = useState('');
  const owner = doc.skins.find(skin => skin.id === attachmentSkinId);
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
      <label>Slot name<input aria-label="Slot name" value={slotName} onChange={e => { setSlotName(e.target.value); setError(''); }} /></label>
      <div className="skin-action-buttons">
        <button type="submit" aria-label="Rename slot" disabled={slotName === slot.name}>Rename</button>
        <button type="button" aria-label="Delete slot" onClick={() => { setConfirm('slot'); setError(''); }}>Delete slot</button>
      </div>
    </form>
    {attachmentKey !== null && <form onSubmit={e => { e.preventDefault(); perform(() => onRenameAttachment(attachmentKey, attachmentName)); }}>
      <label>Attachment name<input aria-label="Attachment name" value={attachmentName}
        onChange={e => { setAttachmentName(e.target.value); setError(''); }} /></label>
      <div className="skin-action-buttons">
        <button type="submit" aria-label="Rename attachment" disabled={attachmentName === attachmentKey}>Rename</button>
        <button type="button" aria-label="Delete attachment" disabled={!attachmentSkinId}
          onClick={() => { setConfirm('attachment'); setError(''); }}>Delete attachment</button>
      </div>
      <p className="panel-help">Renaming applies to this attachment in every skin.</p>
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
