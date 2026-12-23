import { useRef } from 'react';
import type { Id } from '../core/ids';
import type { SkeletonDoc } from '../core/model';
import { UiIcon } from './icons';

/** A request to choose a bone by clicking it in the viewport or in the tree, as Spine asks for a target. */
export interface BonePick {
  /** Names the control that asked, so that it can show that it is waiting. */
  key: string;
  /** What to click, shown over the viewport. */
  prompt: string;
  /** Bones that cannot be chosen: a click on one of them is ignored. */
  exclude?: readonly Id[];
  onPick(boneId: Id): void;
  /** Keep waiting after a bone was chosen, for a choice of several bones. */
  repeat?: boolean;
  /** When given, a click on empty space calls it with the world point. */
  onEmpty?(world: readonly [number, number]): void;
}

export interface BonePicker {
  /** The key of the request that is waiting for a click, if any. */
  activeKey: string | null;
  start(pick: BonePick): void;
  /** Stop waiting; with a key, only when that request is the one waiting. */
  cancel(key?: string): void;
}

/**
 * The newest value of `value`, for a callback that outlives the render it was made in. A pick waits for a click
 * while the document can still change under it, and must then act on the document as it is at the click.
 */
export function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/** Starts or stops a pick. While it waits it says what to do instead of what it is for. */
export function PickButton({ picker, pick, label, waiting = 'Click a bone…', icon = 'pick', compact = false, disabled = false }: {
  picker: BonePicker; pick: BonePick; label: string; waiting?: string; icon?: 'pick' | 'plus'; compact?: boolean; disabled?: boolean;
}) {
  const active = picker.activeKey === pick.key;
  return <button type="button" className={`pick-btn${active ? ' active' : ''}${compact ? ' compact' : ''}`} aria-pressed={active}
    aria-label={label} title={active ? `Click ${pick.repeat ? 'bones' : 'a bone'} in the viewport or the tree. Esc ${pick.repeat ? 'finishes' : 'cancels'}.` : label} disabled={disabled}
    onClick={() => active ? picker.cancel(pick.key) : picker.start(pick)}>
    <UiIcon name={icon} />{!compact && <span>{active ? waiting : label}</span>}
  </button>;
}

/** Bones by name. A click selects the bone, which shows it in the viewport and the tree. */
export function BoneChips({ doc, boneIds, separator = '', onSelect, onRemove }: {
  doc: SkeletonDoc; boneIds: readonly Id[]; separator?: string; onSelect(id: Id): void;
  /** When given, each bone gets a × that takes it out of the list. */
  onRemove?(id: Id): void;
}) {
  return <span className="bone-chips">{boneIds.map((id, i) => {
    const name = doc.bones.find(bone => bone.id === id)?.name ?? '?';
    return <span key={id} className="bone-chip-item">{i > 0 && separator && <span className="bone-chip-separator">{separator}</span>}
      <button type="button" className="bone-chip" aria-label={`Select bone ${name}`} title={`Select ${name}`} onClick={() => onSelect(id)}>{name}</button>
      {onRemove && <button type="button" className="bone-chip-remove" aria-label={`Take ${name} out`} title={`Take ${name} out of this constraint`} onClick={() => onRemove(id)}>×</button>}
    </span>;
  })}</span>;
}
