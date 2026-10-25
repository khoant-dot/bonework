import type { Id } from '../core/ids';
import type { Animation } from '../core/model';

interface Props {
  animations: readonly Animation[];
  selected: Id | null;
  onSelect(id: Id | null): void;
  warnings: readonly string[];
}

export function Sidebar({ animations, selected, onSelect, warnings }: Props) {
  return (
    <aside className="sidebar">
      <h2>Animations</h2>
      <ul className="list">
        <li className={selected === null ? 'active' : ''} onClick={() => onSelect(null)}>Setup pose</li>
        {animations.map(a => (
          <li key={a.id} className={selected === a.id ? 'active' : ''} onClick={() => onSelect(a.id)}>{a.name}</li>
        ))}
      </ul>
      {warnings.length > 0 && (
        <>
          <h2>Warnings</h2>
          <div className="warnings">
            {warnings.map((w, i) => <p key={i}>{w}</p>)}
          </div>
        </>
      )}
    </aside>
  );
}
