import { useState } from 'react';
import { IconButton } from './IconButton';
import type { Id } from '../core/ids';
import type { SkeletonDoc, Skin } from '../core/model';
import { isDefaultSkin, skinDeletionDependencies, suggestSkinCopyName } from '../core/skin-management';

interface Props {
  doc: SkeletonDoc; skin: Skin;
  showList?: boolean;
  onSelect(id: Id): void;
  onCreate(): void;
  onRename(name: string): void;
  onDuplicate(name: string, copyKeys: boolean): void;
  onDelete(): void;
}

export function SkinActions(props: Props) {
  if (props.showList === false) return <div className="skin-manager selected-skin-properties">
    <SkinActionForm key={`${props.skin.id}:${props.skin.name}`} {...props} />
  </div>;
  return <details className="skin-manager" open>
    <summary>Skins <span>{props.doc.skins.length}</span>
      <IconButton icon="plus" label="New skin" className="summary-action" onClick={e => { e.preventDefault(); props.onCreate(); }} /></summary>
    <div className="skin-list" aria-label="Project skins">
      {props.doc.skins.map(skin => <button key={skin.id} title={skin.name} aria-pressed={skin.id === props.skin.id}
        className={skin.id === props.skin.id ? 'active' : ''} onClick={() => props.onSelect(skin.id)}>
        <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3">
          <path d="m2 6 8-4 8 4-8 4Zm0 4 8 4 8-4M2 14l8 4 8-4" />
        </svg><span>{skin.name}</span><small>{skin.entries.length}</small>
      </button>)}
    </div>
    <SkinActionForm key={`${props.skin.id}:${props.skin.name}`} {...props} />
  </details>;
}

function SkinActionForm({ doc, skin, onRename, onDuplicate, onDelete }: Props) {
  const [name, setName] = useState(skin.name);
  const [action, setAction] = useState<'duplicate' | 'delete' | null>(null);
  const [copyName, setCopyName] = useState(() => suggestSkinCopyName(doc.skins, skin.name));
  const [copyKeys, setCopyKeys] = useState(true);
  const [error, setError] = useState('');
  const isDefault = isDefaultSkin(doc, skin);
  const dependencies = action === 'delete' ? skinDeletionDependencies(doc, skin.id) : [];
  const perform = (operation: () => void) => {
    try { operation(); setError(''); setAction(null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  };
  return <div className="skin-actions" role="group" aria-label="Skin actions">
    <form onSubmit={e => { e.preventDefault(); perform(() => onRename(name)); }}>
      <div className="name-row"><input aria-label="Skin name" title={isDefault ? 'The default skin holds shared attachments' : 'Skin name'} value={name} disabled={isDefault}
        onChange={e => { setName(e.target.value); setError(''); }} />
        <IconButton type="submit" icon="rename" label="Rename skin" disabled={isDefault || name === skin.name} />
        <IconButton icon="duplicate" label="Duplicate skin" onClick={() => { setCopyName(suggestSkinCopyName(doc.skins, skin.name)); setAction('duplicate'); setError(''); }} />
        <IconButton icon="trash" label="Delete skin" title={isDefault ? 'The default skin cannot be deleted' : 'Delete skin'} disabled={isDefault} onClick={() => { setAction('delete'); setError(''); }} />
      </div>
    </form>
    {action === 'duplicate' && <form className="skin-action-detail" aria-label="Duplicate skin options" onSubmit={e => { e.preventDefault(); perform(() => onDuplicate(copyName, copyKeys)); }}>
      <label>Copy name<input autoFocus aria-label="Skin copy name" value={copyName} onChange={e => { setCopyName(e.target.value); setError(''); }} /></label>
      <label className="skin-checkbox"><input type="checkbox" checked={copyKeys} onChange={e => setCopyKeys(e.target.checked)} />Copy attachment animation keys</label>
      <div className="skin-action-buttons"><button type="submit" aria-label="Confirm duplicate skin">Create copy</button>
        <button type="button" onClick={() => { setAction(null); setError(''); }}>Cancel</button></div>
    </form>}
    {action === 'delete' && <div className="skin-action-detail" role="group" aria-label="Confirm skin deletion">
      {dependencies.length ? <><p>This skin is used by linked meshes:</p><ul>{dependencies.map((dependency, i) =>
        <li key={i}>{dependency.skinName} / {dependency.slotName} / {dependency.key}</li>)}</ul><p>Change these links before deleting.</p></>
        : <p>Delete “{skin.name}”, its attachments and its deformation keys? Shared bones and image files stay in the project.</p>}
      <div className="skin-action-buttons"><button type="button" aria-label="Confirm delete skin" disabled={dependencies.length > 0} onClick={() => perform(onDelete)}>Delete skin</button>
        <button type="button" onClick={() => { setAction(null); setError(''); }}>Cancel</button></div>
    </div>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
