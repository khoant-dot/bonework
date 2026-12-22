import { useState } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './IconButton';
import type { Id } from '../core/ids';
import type { SkeletonDoc, Slot } from '../core/model';
import { attachmentRemovalDependencies, slotRemovalDependencies } from '../core/slot-management';

interface Props {
  doc: SkeletonDoc;
  slot: Slot;
  /** The attachment picked in the Tree; null when the slot itself is the selection. */
  attachmentKey: string | null;
  /** The skin that owns the picked attachment; null when it belongs to a skin that is not being edited. */
  attachmentSkinId: Id | null;
  onDuplicateSlot(): void;
  onDeleteSlot(): void;
  onDeleteAttachment(skinId: Id, key: string): void;
}

/**
 * Icon buttons for the slot or the attachment selected in the Tree. Like BoneActions they sit in the Tree heading
 * row: duplicate and delete for a slot, delete for an attachment. A name is changed in the Tree itself (F2 or a
 * double click). Confirmation and errors use a modal dialog. Mount with a key of the slot and the attachment.
 */
export function SlotActions({ doc, slot, attachmentKey, attachmentSkinId, onDuplicateSlot, onDeleteSlot, onDeleteAttachment }: Props) {
  const [dialog, setDialog] = useState<'slot' | 'attachment' | 'error' | null>(null);
  const [error, setError] = useState('');
  const close = () => { setDialog(null); setError(''); };
  const owner = doc.skins.find(skin => skin.id === attachmentSkinId);
  const slotDependencies = dialog === 'slot' ? slotRemovalDependencies(doc, [slot.id]) : [];
  const attachmentDependencies = dialog === 'attachment' && attachmentKey !== null && attachmentSkinId
    ? attachmentRemovalDependencies(doc, attachmentSkinId, slot.id, attachmentKey) : [];
  const dependencies = dialog === 'slot' ? slotDependencies : attachmentDependencies;
  const attachmentCount = doc.skins.reduce((n, skin) => n + skin.entries.filter(entry => entry.slotId === slot.id).length, 0);
  const confirm = () => {
    try {
      if (dialog === 'slot') onDeleteSlot();
      else if (attachmentKey !== null && attachmentSkinId) onDeleteAttachment(attachmentSkinId, attachmentKey);
      close();
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  };
  return <div className="bone-actions" role="group" aria-label={attachmentKey === null ? 'Slot actions' : 'Attachment actions'}>
    {attachmentKey === null ? <>
      <IconButton icon="duplicate" label="Duplicate slot" title={`Duplicate slot ${slot.name} with its attachments and keys`}
        onClick={() => { try { onDuplicateSlot(); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); setDialog('error'); } }} />
      <IconButton icon="trash" label="Delete slot" title={`Delete slot ${slot.name} with its attachments and keys`}
        onClick={() => { setError(''); setDialog('slot'); }} />
    </> : <IconButton icon="trash" label="Delete attachment" disabled={!attachmentSkinId}
      title={attachmentSkinId ? `Delete ${attachmentKey} from skin ${owner?.name ?? '?'}` : `${attachmentKey} belongs to a skin that is not being edited.`}
      onClick={() => { setError(''); setDialog('attachment'); }} />}
    {/* On the body, above every panel: a dialog inside the sidebar would sit under the animation editors. */}
    {dialog && createPortal(<div className="modal-backdrop" onClick={close}>
      <div className="modal-dialog" role="dialog" aria-modal="true"
        aria-label={dialog === 'slot' ? 'Confirm slot deletion' : dialog === 'attachment' ? 'Confirm attachment deletion' : 'Slot action failed'}
        onClick={e => e.stopPropagation()} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') close(); }}>
        {dialog === 'error' ? <p role="alert">{error}</p>
          : dependencies.length ? <><p>This {dialog} is still used:</p>
            <ul>{dependencies.map((item, i) => <li key={i}>{item}</li>)}</ul><p>Change these links before deleting.</p></>
            : dialog === 'slot' ? <p>Delete slot “{slot.name}” with {attachmentCount} attachment{attachmentCount === 1 ? '' : 's'} and its animation keys?</p>
              : <p>Delete “{attachmentKey}” from skin “{owner?.name ?? '?'}”, with its deform keys? The image file stays in the project.</p>}
        {dialog !== 'error' && error && <p role="alert">{error}</p>}
        <div className="skin-action-buttons">
          {dialog !== 'error' && <button type="button" autoFocus={dependencies.length === 0} disabled={dependencies.length > 0}
            aria-label={dialog === 'slot' ? 'Confirm delete slot' : 'Confirm delete attachment'} onClick={confirm}>
            {dialog === 'slot' ? 'Delete slot' : 'Delete attachment'}</button>}
          <button type="button" autoFocus={dependencies.length > 0 || dialog === 'error'} onClick={close}>{dialog === 'error' ? 'OK' : 'Cancel'}</button>
        </div>
      </div>
    </div>, document.body)}
  </div>;
}
