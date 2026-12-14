import type { ReactNode } from 'react';
import { HelpButton, type HelpTopic } from './HelpWindow';
import { UiIcon, type UiIconName } from './icons';

export function ProjectFolder({ label, icon, count, topic, active, expanded, onSelect, onToggle, actions, children }: {
  label: string; icon: UiIconName; count: number; topic: HelpTopic; active: boolean; expanded: boolean;
  onSelect(): void; onToggle(): void; actions?: ReactNode; children: ReactNode;
}) {
  return <section className={`project-folder${active ? ' active' : ''}`} data-folder={topic} aria-label={`${label} folder`}>
    <div className="project-folder-heading">
      <button className="folder-disclosure" aria-label={`${expanded ? 'Collapse' : 'Expand'} ${label}`} aria-expanded={expanded} onClick={onToggle}><UiIcon name="disclosure" /></button>
      <button className="folder-select" aria-label={label} aria-pressed={active} onClick={onSelect}>
        <UiIcon name={icon} /><span>{label}</span><small>{count}</small>
      </button>
      {actions}<HelpButton topic={topic} />
    </div>
    {expanded && <div className="project-folder-children">{children}</div>}
  </section>;
}
