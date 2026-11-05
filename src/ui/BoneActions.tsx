import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Id } from '../core/ids';
import type { SkeletonDoc } from '../core/model';
import { boneRemovalDependencies, boneSubtreeIds } from '../core/hierarchy-management';

interface Props { doc: SkeletonDoc; boneId: Id | null; onDuplicate(id: Id): void; onDelete(id: Id): void }

/**
 * Icon buttons that duplicate / delete the selected bone together with its branch. They sit in the Tree heading row,
 * so the cramped bone list keeps its height; confirmation and errors use a modal dialog. Mount with `key={boneId}`.
 */
export function BoneActions({ doc, boneId, onDuplicate, onDelete }: Props) {
  const [dialog, setDialog] = useState<'delete' | 'error' | null>(null);
  const [error, setError] = useState('');
  const bone = doc.bones.find(item => item.id === boneId);
  if (!bone) return null;
  const isRoot = !bone.parentId;
  const fail = (cause: unknown) => { setError(cause instanceof Error ? cause.message : String(cause)); setDialog('error'); };
  const branch = dialog === 'delete' ? boneSubtreeIds(doc, bone.id) : [];
  const slotCount = dialog === 'delete' ? doc.slots.filter(slot => branch.includes(slot.boneId)).length : 0;
  const dependencies = dialog === 'delete' ? boneRemovalDependencies(doc, bone.id) : [];
  const close = () => { setDialog(null); setError(''); };
  return <div className="bone-actions" role="group" aria-label="Bone actions">
    <button type="button" aria-label="Duplicate bone" disabled={isRoot}
      title={isRoot ? 'The root bone cannot be duplicated.' : `Duplicate ${bone.name} with its children and slots`}
      onClick={() => { try { onDuplicate(bone.id); } catch (cause) { fail(cause); } }}>
      <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4">
        <rect x="7" y="7" width="10" height="10" rx="1.5" /><path d="M13 7V4.5A1.5 1.5 0 0 0 11.5 3h-7A1.5 1.5 0 0 0 3 4.5v7A1.5 1.5 0 0 0 4.5 13H7" />
      </svg>
    </button>
    <button type="button" aria-label="Delete bone" disabled={isRoot}
      title={isRoot ? 'The root bone cannot be deleted.' : `Delete ${bone.name} with its children and slots`}
      onClick={() => { setError(''); setDialog('delete'); }}>
      <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4">
        <path d="M4 6h12M8 6V4h4v2M6 6l.7 10h6.6L14 6M8.5 9v4.5M11.5 9v4.5" />
      </svg>
    </button>
    {/* On the body, above every panel: a dialog inside the sidebar would sit under the animation editors. */}
    {dialog && createPortal(<div className="modal-backdrop" onClick={close}>
      <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={dialog === 'delete' ? 'Confirm bone deletion' : 'Bone action failed'}
        onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') close(); }}>
        {dialog === 'error' ? <p role="alert">{error}</p>
          : dependencies.length ? <><p>“{bone.name}” is still used:</p>
            <ul>{dependencies.map((dependency, i) => <li key={i}>{dependency}</li>)}</ul><p>Change these links before deleting.</p></>
            : <p>Delete “{bone.name}”{branch.length > 1 ? `, ${branch.length - 1} child bone${branch.length > 2 ? 's' : ''}` : ''}
              {slotCount ? ` and ${slotCount} slot${slotCount > 1 ? 's' : ''} with their attachments and keys` : ''}?</p>}
        {dialog === 'delete' && error && <p role="alert">{error}</p>}
        <div className="skin-action-buttons">
          {dialog === 'delete' && <button type="button" autoFocus={dependencies.length === 0} aria-label="Confirm delete bone" disabled={dependencies.length > 0}
            onClick={() => { try { onDelete(bone.id); close(); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); } }}>Delete bone</button>}
          <button type="button" autoFocus={dependencies.length > 0 || dialog === 'error'} onClick={close}>{dialog === 'error' ? 'OK' : 'Cancel'}</button>
        </div>
      </div>
    </div>, document.body)}
  </div>;
}
