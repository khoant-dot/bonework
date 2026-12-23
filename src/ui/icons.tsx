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

/** General UI icons for icon-only buttons; the button's hidden label carries the name. */
const UI_ICONS = {
  brand: <><path d="m3 14 5-9 9 6-6 5Z" fill="currentColor" stroke="none" /><path d="m7.3 9.7 4 2.7-3.6.4Z" fill="var(--chrome, #292b2d)" stroke="none" /><circle cx="8" cy="5" r="2" fill="var(--chrome, #292b2d)" /><circle cx="17" cy="11" r="1.5" fill="var(--chrome, #292b2d)" /><circle cx="3" cy="14" r="1.6" fill="var(--chrome, #292b2d)" /></>,
  pin: <><path d="m11 3 6 6-2 1-2-1-2 4 1 2-2 1-6-6 1-2 2 1 4-2-1-2Z" /><path d="m7 13-4 4" /></>,
  grip: <>{[6,14].map(x => [4,10,16].map(y => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.25" fill="currentColor" stroke="none" />))}</>,
  drawOrder: <><path d="M3 4h10v3H3Zm0 6h7m-7 4h5" /><path d="M15 7v10m-3-3 3 3 3-3" /></>,
  constraint: <><circle cx="4" cy="14.5" r="2.1" /><circle cx="10" cy="7" r="2.2" /><circle cx="16.5" cy="12" r="1.7" /><path d="m5.3 12.9 3.4-4.2m3.1-.5 3.3 2.6M4.5 18h12" /></>,
  particles: <><path d="M10 2.5v4M8 4.5h4" /><circle cx="5" cy="10" r="1.6" /><circle cx="14.5" cy="11" r="2.2" /><circle cx="8.5" cy="16" r="1.2" fill="currentColor" stroke="none" /><circle cx="16.5" cy="16.5" r=".9" fill="currentColor" stroke="none" /></>,
  event: <><path d="M4 17V3" /><path d="M4 4h12l-3.2 3.5L16 11H4Z" fill="currentColor" fillOpacity=".18" /></>,
  disclosure: <path d="m7.25 4.5 5.5 5.5-5.5 5.5" strokeWidth="1.9" />,
  newFile: <><path d="M5 2.5h6.5L15 6v11.5H5Z" /><path d="M11.5 2.5V6H15M10 9v5M7.5 11.5h5" /></>,
  open: <path d="M2.5 15.5V4.5h5l1.5 2h7.5v2M2.5 15.5l2.5-7h13l-2.5 7Z" />,
  save: <><path d="M3.5 3.5h10l3 3v10h-13Z" /><path d="M6.5 3.5v4h6v-4M6 16.5v-5h8v5" /></>,
  saveAs: <><path d="M8 16.5H3.5v-13h10l3 3V9M6.5 3.5v4h6v-4M6 16.5v-5h4M10 17l.6-2.9 5.6-5.6 2.3 2.3-5.6 5.6Z" /></>,
  export: <><path d="M10 12.5V3M6.5 6.5 10 3l3.5 3.5" /><path d="M4 11v5.5h12V11" /></>,
  addImage: <><rect x="2.5" y="4" width="11" height="10" rx="1.2" /><path d="M2.5 12 6 8.5l2.5 2.5 2-1.5 3 3" /><path d="M16 9v7M12.5 12.5h7" /></>,
  undo: <path d="M7.5 5 3.5 9l4 4M3.5 9H12a4.5 4.5 0 0 1 0 9H9" />,
  redo: <path d="M12.5 5l4 4-4 4M16.5 9H8a4.5 4.5 0 0 0 0 9h3" />,
  window: <><rect x="2.5" y="3.5" width="15" height="13" rx="1.2" /><path d="M2.5 7h15M8 7v9.5" /></>,
  view: <><path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10Z" /><circle cx="10" cy="10" r="2.3" /></>,
  plus: <path d="M10 4v12M4 10h12" />,
  key: <path d="M10 3.5 16.5 10 10 16.5 3.5 10Z" />,
  rename: <path d="M3.5 16.5 4.5 13 13 4.5l2.5 2.5L7 15.5ZM11.5 6l2.5 2.5" />,
  trash: <path d="M4 6h12M8 6V4h4v2M6 6l.7 10h6.6L14 6M8.5 9v4.5M11.5 9v4.5" />,
  duplicate: <><rect x="7" y="7" width="10" height="10" rx="1.5" /><path d="M13 7V4.5A1.5 1.5 0 0 0 11.5 3h-7A1.5 1.5 0 0 0 3 4.5v7A1.5 1.5 0 0 0 4.5 13H7" /></>,
  play: <path d="M6 4v12l10-6Z" />,
  pause: <path d="M6.5 4v12M13.5 4v12" />,
  stop: <rect x="5" y="5" width="10" height="10" rx="1" />,
  prev: <path d="M5 4v12M15 4 7 10l8 6Z" />,
  next: <path d="M15 4v12M5 4l8 6-8 6Z" />,
  translate: <path d="M10 2.5v15M2.5 10h15M10 2.5 8 4.5M10 2.5l2 2M10 17.5l-2-2M10 17.5l2-2M2.5 10l2-2M2.5 10l2 2M17.5 10l-2-2M17.5 10l-2 2" />,
  rotate: <><path d="M15.5 6.5A6.5 6.5 0 1 0 16.5 11" /><path d="M16 2.5v4h-4" /></>,
  scale: <><rect x="3" y="9" width="8" height="8" /><path d="M9 3h8v8M17 3l-6.5 6.5" /></>,
  shear: <path d="M6 4h11l-3 12H3Z" />,
  bone: <><path d="M4 16 13 7" strokeWidth="2.4" /><circle cx="14.5" cy="5.5" r="2.5" /><circle cx="3.8" cy="16.2" r="1.4" /></>,
  mesh: <path d="M3 15 8 4l9 5-4 7ZM8 4l5 12M3 15l14-6" />,
  editMesh: <><path d="M3 15 8 4l9 5-4 7Z" /><circle cx="8" cy="4" r="1.6" fill="currentColor" /><circle cx="3" cy="15" r="1.6" fill="currentColor" /><circle cx="17" cy="9" r="1.6" fill="currentColor" /><circle cx="13" cy="16" r="1.6" fill="currentColor" /></>,
  vertexAdd: <><path d="M3 15 8 4l9 5" /><circle cx="12" cy="13" r="1.8" fill="currentColor" /><path d="M16 14v5M13.5 16.5h5" /></>,
  vertexDelete: <><path d="M3 15 8 4l9 5" /><circle cx="12" cy="13" r="1.8" fill="currentColor" /><path d="M13.5 16.5h5" /></>,
  link: <path d="M8.5 11.5a3 3 0 0 0 4.2 0l3-3a3 3 0 0 0-4.2-4.2l-1 1M11.5 8.5a3 3 0 0 0-4.2 0l-3 3a3 3 0 0 0 4.2 4.2l1-1" />,
  bind: <><circle cx="5" cy="15" r="2" /><path d="M6.5 13.5 13 7" /><circle cx="15" cy="5" r="2" /><path d="M3 4l3 3M17 13l-3 3" strokeDasharray="1.5 1.5" /></>,
  unbind: <><circle cx="5" cy="15" r="2" /><path d="M6.5 13.5l2.5-2.5M11 9l2-2" /><circle cx="15" cy="5" r="2" /><path d="M8 7l4 6" /></>,
  auto: <><path d="M4 16 13 7" /><path d="M14.5 2.5v3M13 4h3M16.5 8.5v2M15.5 9.5h2M10 2.5v1.5M9.25 3.25h1.5" /></>,
  smooth: <path d="M2.5 13c2.5-5 5-5 7.5 0s5 5 7.5 0" />,
  prune: <><circle cx="6" cy="6" r="2.2" /><circle cx="6" cy="14" r="2.2" /><path d="M7.8 7.3 17 15M7.8 12.7 17 5" /></>,
  brush: <><path d="M16.5 3.5 9 11" /><path d="M9 11c-3-1-5.5 1-5 5.5C8 17 10 14 9 11Z" /></>,
  weights: <><circle cx="10" cy="10" r="7" /><path d="M10 3v14" /><path d="M10 3a7 7 0 0 1 0 14" fill="currentColor" stroke="none" opacity=".45" /></>,
  image: <><rect x="3" y="4" width="14" height="12" rx="1.5" /><circle cx="7.5" cy="8.5" r="1.4" /><path d="M3.5 14.5 8 10.5l3 2.5 2.5-2 3 3.5" /></>,
  replace: <><path d="M4 7h10l-3-3M16 13H6l3 3" /></>,
  skin: <path d="m2 6 8-4 8 4-8 4Zm0 4 8 4 8-4M2 14l8 4 8-4" />,
  skinFolder: <><path d="M2.5 15.5v-11h5l1.5 2h8.5v9Z" /><path d="m6.5 10.5 3.5-1.75 3.5 1.75-3.5 1.75ZM6.5 12.75l3.5 1.75 3.5-1.75" /></>,
  clipping: <><path d="M4 6l7-2 5 5-2 7H5Z" strokeDasharray="2 1.8" /><path d="M3 17 17 3" /></>,
  boundingbox: <><rect x="3.5" y="5" width="13" height="10" strokeDasharray="2.5 2" /><circle cx="3.5" cy="5" r=".9" /><circle cx="16.5" cy="15" r=".9" /></>,
  path: <><path d="M3.5 15C7 3 12 17 16.5 5" /><circle cx="3.5" cy="15" r="1.4" /><circle cx="16.5" cy="5" r="1.4" /></>,
  pathClosed: <><path d="M10 3c5 0 7 3 7 7s-3 7-7 7-7-2-7-7 2-7 7-7Z" /><circle cx="10" cy="3" r="1.4" /><circle cx="10" cy="17" r="1.4" /></>,
  ik: <><circle cx="4" cy="16" r="1.5" /><path d="M5 15 9 9.5" /><circle cx="10" cy="8.5" r="1.4" /><path d="M11.3 8 14 6.5" /><circle cx="16" cy="5" r="2.2" /></>,
  transform: <path d="M3 7h12l-3-3M17 13H5l3 3" />,
  pick: <><circle cx="10" cy="10" r="4.6" /><path d="M10 2v4M10 14v4M2 10h4M14 10h4" /><circle cx="10" cy="10" r="1.1" fill="currentColor" stroke="none" /></>,
  more: <><circle cx="5" cy="10" r="1" fill="currentColor" /><circle cx="10" cy="10" r="1" fill="currentColor" /><circle cx="15" cy="10" r="1" fill="currentColor" /></>,
} as const;
export type UiIconName = keyof typeof UI_ICONS;
export function UiIcon({ name }: { name: UiIconName }) {
  return <Icon className={`ui-icon ui-icon-${name}`}>{UI_ICONS[name]}</Icon>;
}
