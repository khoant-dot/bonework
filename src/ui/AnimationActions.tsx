import { useState } from 'react';
import { suggestAnimationCopyName } from '../core/animation-management';
import type { Animation } from '../core/model';

interface Props {
  animation: Animation | null;
  animations: readonly Animation[];
  onRename(name: string): void;
  onDuplicate(name: string): void;
  onDelete(): void;
}

export function AnimationActions(props: Props) {
  if (!props.animation) return null;
  return <AnimationActionForm key={`${props.animation.id}:${props.animation.name}`} {...props} animation={props.animation} />;
}

function AnimationActionForm({ animation, animations, onRename, onDuplicate, onDelete }: Props & { animation: Animation }) {
  const [name, setName] = useState(animation.name);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const perform = (action: () => void) => {
    try { action(); setError(''); setConfirmDelete(false); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  };
  const rename = () => {
    const trimmed = name.trim();
    if (!trimmed) { setError('Animation name cannot be empty.'); return; }
    if (animations.some(other => other.id !== animation.id && other.name === trimmed)) {
      setError(`An animation named "${trimmed}" already exists.`); return;
    }
    perform(() => onRename(trimmed));
    setName(trimmed);
  };
  return <div className="bone-properties animation-actions" role="group" aria-label="Animation actions">
    <form onSubmit={event => { event.preventDefault(); rename(); }}>
      <label>Name<input aria-label="Animation name" value={name}
        onChange={event => { setName(event.target.value); setError(''); }} /></label>
      <div className="animation-action-buttons">
        <button type="submit" aria-label="Rename animation" disabled={name === animation.name}>Rename</button>
        <button type="button" aria-label="Duplicate animation"
          onClick={() => perform(() => onDuplicate(suggestAnimationCopyName(animations, animation.name)))}>Duplicate</button>
        <button type="button" aria-label="Delete animation" onClick={() => setConfirmDelete(true)}>Delete</button>
      </div>
    </form>
    {error && <p role="alert">{error}</p>}
    {confirmDelete && <div role="group" aria-label="Confirm animation deletion">
      <p>Delete “{animation.name}” and all its keys?</p>
      <div className="animation-action-buttons">
        <button type="button" aria-label="Confirm delete animation" onClick={() => perform(onDelete)}>Delete animation</button>
        <button type="button" onClick={() => setConfirmDelete(false)}>Cancel</button>
      </div>
    </div>}
  </div>;
}
