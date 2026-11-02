import type { ReactNode } from 'react';
import { ATTACHMENT_LABEL, type AttachmentKind } from '../core/slot-tree';

/** Small outline icons for the Tree and lists. Decorative: the row text carries the accessible name. */
function Icon({ className, children }: { className: string; children: ReactNode }) {
  return <svg className={`tree-icon ${className}`} viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">{children}</svg>;
}

export function SlotIcon() {
  return <Icon className="icon-slot"><path d="M6 4H4v12h2M14 4h2v12h-2" /><rect x="8" y="7" width="4" height="6" rx="1" /></Icon>;
}

const ATTACHMENT_ICON: Record<AttachmentKind, ReactNode> = {
  region: <><rect x="3" y="4" width="14" height="12" rx="1.5" /><circle cx="7.5" cy="8.5" r="1.4" /><path d="M3.5 14.5 8 10.5l3 2.5 2.5-2 3 3.5" /></>,
  mesh: <path d="M3 15 8 4l9 5-4 7ZM8 4l5 12M3 15l14-6" />,
  linkedmesh: <><path d="M3 12 6.5 4l6.5 3.5L10 12ZM6.5 4 10 12" /><circle cx="13.5" cy="14.5" r="2.5" /><circle cx="16.5" cy="12" r="1.8" /></>,
  clipping: <><path d="M4 6l7-2 5 5-2 7H5Z" strokeDasharray="2 1.8" /><path d="M3 17 17 3" /></>,
  boundingbox: <><rect x="3.5" y="5" width="13" height="10" strokeDasharray="2.5 2" /><circle cx="3.5" cy="5" r=".9" /><circle cx="16.5" cy="15" r=".9" /></>,
  path: <><path d="M3.5 15C7 3 12 17 16.5 5" /><circle cx="3.5" cy="15" r="1.4" /><circle cx="16.5" cy="5" r="1.4" /></>,
  point: <><circle cx="10" cy="10" r="2" /><path d="M10 3v4M10 13v4M3 10h4M13 10h4" /></>,
  other: <path d="M10 3l7 7-7 7-7-7Z" />,
};

export function AttachmentIcon({ kind }: { kind: AttachmentKind }) {
  return <Icon className={`icon-${kind}`}><title>{ATTACHMENT_LABEL[kind]}</title>{ATTACHMENT_ICON[kind]}</Icon>;
}

export function EyeIcon({ open }: { open: boolean }) {
  return <Icon className="icon-eye"><path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10Z" /><circle cx="10" cy="10" r="2.3" />
    {!open && <path d="M3.5 16.5 16.5 3.5" />}</Icon>;
}
