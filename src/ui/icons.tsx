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

/** Animation list and section headings. */
export function AnimationIcon() {
  return <Icon className="icon-animation"><rect x="3" y="4" width="14" height="12" rx="1.5" /><path d="M7 4v12M13 4v12M3 8h4M13 8h4M3 12h4M13 12h4" /></Icon>;
}
export function SetupPoseIcon() {
  return <Icon className="icon-setup"><circle cx="10" cy="4.5" r="2" /><path d="M10 6.5v6M4.5 9h11M10 12.5 7 17M10 12.5l3 4.5" /></Icon>;
}
export function IkConstraintIcon() {
  return <Icon className="icon-ik"><circle cx="4" cy="16" r="1.5" /><path d="M5 15 9 9.5" /><circle cx="10" cy="8.5" r="1.4" />
    <path d="M11.3 8 14 6.5" /><circle cx="16" cy="5" r="2.2" /><path d="M16 1.8v1M16 7.2v1M12.8 5h1M18.2 5h1" /></Icon>;
}
export function TransformConstraintIcon() {
  return <Icon className="icon-transform"><path d="M3 7h12l-3-3M17 13H5l3 3" /></Icon>;
}
export function PathConstraintIcon() {
  return <Icon className="icon-path"><path d="M3.5 15C7 3 12 17 16.5 5" /><circle cx="3.5" cy="15" r="1.4" /><circle cx="16.5" cy="5" r="1.4" /></Icon>;
}
export function EventIcon() {
  return <Icon className="icon-event"><path d="M5 17V3M5 4h10l-2.5 3.5L15 11H5" /></Icon>;
}

/** Graph editor toolbar icons, Maya-style: the button's aria-label and tooltip carry its meaning. */
const GRAPH_ICONS = {
  frameAll: <><path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" /><path d="M6 13c2-6 6-6 8-2" /></>,
  frameKey: <><path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" /><path d="M10 6.5 13.5 10 10 13.5 6.5 10Z" /></>,
  frameCurve: <><path d="M4 4v12M16 4v12" /><path d="M6 14C8 6 12 6 14 10" /><circle cx="6" cy="14" r="1" /><circle cx="14" cy="10" r="1" /></>,
  zoomIn: <><circle cx="8.5" cy="8.5" r="5" /><path d="m12.5 12.5 4.5 4.5M6 8.5h5M8.5 6v5" /></>,
  zoomOut: <><circle cx="8.5" cy="8.5" r="5" /><path d="m12.5 12.5 4.5 4.5M6 8.5h5" /></>,
  tangentAuto: <><path d="M3 16C6 16 7 10 10 10S14 4 17 4" /><path d="M6.5 13 13.5 7" strokeDasharray="1.6 1.4" /><circle cx="10" cy="10" r="1.6" fill="currentColor" /></>,
  tangentFlat: <><path d="M3 16C5 16 7 9 10 9S15 16 17 16" /><path d="M6 9h8" strokeDasharray="1.6 1.4" /><circle cx="10" cy="9" r="1.6" fill="currentColor" /></>,
  tangentLinear: <><path d="M3 15 10 6l7 7" /><circle cx="10" cy="6" r="1.6" fill="currentColor" /></>,
  tangentStep: <><path d="M3 14h7V6h7" /><circle cx="3.5" cy="14" r="1.4" fill="currentColor" /><circle cx="10" cy="6" r="1.4" fill="currentColor" /></>,
  moveBoth: <path d="M10 3v14M3 10h14M10 3 8 5M10 3l2 2M10 17l-2-2M10 17l2-2M3 10l2-2M3 10l2 2M17 10l-2-2M17 10l-2 2" />,
  moveTime: <path d="M3 10h14M3 10l3-3M3 10l3 3M17 10l-3-3M17 10l-3 3" />,
  moveValue: <path d="M10 3v14M10 3 7 6M10 3l3 3M10 17l-3-3M10 17l3-3" />,
  copy: <><rect x="7" y="7" width="10" height="10" rx="1.5" /><path d="M13 7V4.5A1.5 1.5 0 0 0 11.5 3h-7A1.5 1.5 0 0 0 3 4.5v7A1.5 1.5 0 0 0 4.5 13H7" /></>,
  paste: <><rect x="4" y="4" width="12" height="14" rx="1.5" /><path d="M7.5 4V2.5h5V4M7 9h6M7 12h6" /></>,
  pasteMerge: <><path d="M4 15h12" /><path d="M7 15V9M13 15V9" strokeDasharray="1.5 1.5" /><path d="M10 4v8M7 9l3 3 3-3" /></>,
  pasteReplace: <><path d="M4 15h12" /><path d="M10 15V4M7 7l3-3 3 3" /><circle cx="10" cy="15" r="1.8" fill="currentColor" /></>,
  pasteInsert: <><path d="M3 15h14" /><path d="M8 4v8M5 9l3 3 3-3" /><path d="M12 10h5M15 8l2 2-2 2" /></>,
  remove: <path d="M4 6h12M8 6V4h4v2M6 6l.7 10h6.6L14 6M8.5 9v4.5M11.5 9v4.5" />,
  easing: <><path d="M3 16C9 16 11 4 17 4" /><path d="M3 16h5M17 4h-5" /><rect x="7" y="14.5" width="3" height="3" /><rect x="10" y="2.5" width="3" height="3" /></>,
  easeSmooth: <path d="M3 16C9 16 11 4 17 4" />,
  easeIn: <path d="M3 16C11 16 14 10 17 4" />,
  easeOut: <path d="M3 16C6 10 9 4 17 4" />,
  help: <><circle cx="10" cy="10" r="7" /><path d="M8 8a2 2 0 1 1 2.8 1.8c-.6.3-.8.7-.8 1.4M10 14v.5" /></>,
} as const;
export type GraphIconName = keyof typeof GRAPH_ICONS;
export function GraphIcon({ name }: { name: GraphIconName }) {
  return <Icon className={`graph-icon graph-icon-${name}`}>{GRAPH_ICONS[name]}</Icon>;
}
