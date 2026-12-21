import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './IconButton';

type Props = { kind: string; name: string; onDelete(): void };

export function TreeDeleteButton({ kind, name, onDelete }: Props) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, [open]);
  const what = kind === 'slot' ? 'Its attachments and animation keys will also be removed. Image files stay on disk.'
    : kind === 'skin' ? 'Its attachments and deformation keys will also be removed. Shared bones and image files will stay.'
    : 'Its keys will also be removed from all animations.';
  return <>
    <IconButton icon="trash" className="tree-delete" label={`Delete ${kind} ${name}`}
      onClick={() => { setError(''); setOpen(true); }} />
    {open && createPortal(<dialog ref={dialog} className="tree-delete-dialog" aria-label={`Delete ${kind}`}
      onCancel={() => setOpen(false)} onKeyDown={e => e.stopPropagation()}>
      <strong>Delete {kind} “{name}”?</strong>
      <p>{what}</p>
      {error && <p role="alert">{error}</p>}
      <div>
        <button type="button" onClick={() => setOpen(false)}>Cancel</button>
        <button type="button" className="confirm-delete" onClick={() => {
          try { onDelete(); setOpen(false); }
          catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
        }}>Delete</button>
      </div>
    </dialog>, document.body)}
  </>;
}
