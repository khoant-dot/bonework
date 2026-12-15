import './welcome-screen.css';
import { createBone, createDoc, createSkin, type SkeletonDoc } from '../core/model';
import { SetupPoseIcon, UiIcon } from './icons';

export interface RecentProject {
  path: string;
  name: string;
  format: 'bonework' | 'spine' | 'json';
  boneCount?: number;
  animationCount?: number;
  openedAt: number;
}

export type StarterTemplate = 'blank' | 'biped' | 'prop';

const STORAGE_KEY = 'bonework.recentProjects.v1';
const MAX_RECENTS = 12;

function detectFormat(path: string): RecentProject['format'] {
  const lower = path.toLowerCase();
  if (lower.endsWith('.spine')) return 'spine';
  if (lower.endsWith('.json')) return 'json';
  return 'bonework';
}

export function loadRecentProjects(): RecentProject[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is RecentProject =>
        Boolean(item && typeof item.path === 'string' && typeof item.name === 'string' && typeof item.openedAt === 'number'))
      .slice(0, MAX_RECENTS);
  } catch {
    return [];
  }
}

function persistRecentProjects(items: readonly RecentProject[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_RECENTS)));
  } catch {
    // Ignore storage quota or disabled storage errors.
  }
}

export function recordRecentProject(
  current: readonly RecentProject[],
  entry: { path: string; name: string; boneCount?: number; animationCount?: number },
): RecentProject[] {
  if (!entry.path) return [...current];
  const normalized = entry.path.replace(/\\/g, '/');
  const item: RecentProject = {
    path: entry.path,
    name: entry.name,
    format: detectFormat(entry.path),
    boneCount: entry.boneCount,
    animationCount: entry.animationCount,
    openedAt: Date.now(),
  };
  const next = [
    item,
    ...current.filter(existing => existing.path.replace(/\\/g, '/').toLowerCase() !== normalized.toLowerCase()),
  ].slice(0, MAX_RECENTS);
  persistRecentProjects(next);
  return next;
}

export function removeRecentProject(current: readonly RecentProject[], path: string): RecentProject[] {
  const target = path.replace(/\\/g, '/').toLowerCase();
  const next = current.filter(item => item.path.replace(/\\/g, '/').toLowerCase() !== target);
  persistRecentProjects(next);
  return next;
}

export function clearRecentProjects(): RecentProject[] {
  persistRecentProjects([]);
  return [];
}

/** Build a ready-to-rig biped skeleton with color-coded left/right limbs. */
export function createBipedTemplateDoc(): SkeletonDoc {
  const center = { r: 0.93, g: 0.71, b: 0.51, a: 1 };
  const left = { r: 0.53, g: 0.81, b: 0.92, a: 1 };
  const right = { r: 0.91, g: 0.58, b: 0.52, a: 1 };

  const root = createBone('root', null, { color: center });
  const hips = createBone('hips', root.id, { y: 120, rotation: 90, length: 36, color: center });
  const torso = createBone('torso', hips.id, { x: 36, rotation: 0, length: 78, color: center });
  const neck = createBone('neck', torso.id, { x: 78, rotation: 0, length: 20, color: center });
  const head = createBone('head', neck.id, { x: 20, rotation: 0, length: 62, color: center });

  const armL = createBone('L_upper_arm', torso.id, { x: 68, y: 18, rotation: -145, length: 58, color: left });
  const forearmL = createBone('L_forearm', armL.id, { x: 58, rotation: 15, length: 52, color: left });
  const handL = createBone('L_hand', forearmL.id, { x: 52, rotation: 0, length: 24, color: left });

  const armR = createBone('R_upper_arm', torso.id, { x: 68, y: -18, rotation: 145, length: 58, color: right });
  const forearmR = createBone('R_forearm', armR.id, { x: 58, rotation: -15, length: 52, color: right });
  const handR = createBone('R_hand', forearmR.id, { x: 52, rotation: 0, length: 24, color: right });

  const thighL = createBone('L_thigh', hips.id, { x: 0, y: 16, rotation: 174, length: 64, color: left });
  const shinL = createBone('L_shin', thighL.id, { x: 64, rotation: 6, length: 58, color: left });
  const footL = createBone('L_foot', shinL.id, { x: 58, rotation: -90, length: 30, color: left });

  const thighR = createBone('R_thigh', hips.id, { x: 0, y: -16, rotation: -174, length: 64, color: right });
  const shinR = createBone('R_shin', thighR.id, { x: 64, rotation: -6, length: 58, color: right });
  const footR = createBone('R_foot', shinR.id, { x: 58, rotation: -90, length: 30, color: right });

  return {
    bones: [root, hips, torso, neck, head, armL, forearmL, handL, armR, forearmR, handR, thighL, shinL, footL, thighR, shinR, footR],
    slots: [],
    skins: [createSkin('default')],
    animations: [],
    fps: 30,
    extras: {},
  };
}

/** Build a 4-bone flexible chain for props, capes, foliage, or VFX tails. */
export function createPropTemplateDoc(): SkeletonDoc {
  const accent = { r: 0.65, g: 0.82, b: 0.72, a: 1 };
  const root = createBone('root', null);
  const base = createBone('base', root.id, { rotation: 90, length: 55, color: accent });
  const mid = createBone('sway_1', base.id, { x: 55, rotation: 0, length: 55, color: accent });
  const tip = createBone('sway_2', mid.id, { x: 55, rotation: 0, length: 50, color: accent });
  return {
    bones: [root, base, mid, tip],
    slots: [],
    skins: [createSkin('default')],
    animations: [],
    fps: 30,
    extras: {},
  };
}

export function createStarterDoc(template: StarterTemplate): { doc: SkeletonDoc; name: string } {
  if (template === 'biped') return { doc: createBipedTemplateDoc(), name: 'Biped_Rig' };
  if (template === 'prop') return { doc: createPropTemplateDoc(), name: 'Prop_Chain' };
  return { doc: createDoc(), name: 'Untitled' };
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(timestamp).toLocaleDateString();
}

function formatDir(fullPath: string): string {
  const normalized = fullPath.replace(/\\/g, '/');
  const slash = normalized.lastIndexOf('/');
  return slash > 0 ? normalized.slice(0, slash) : normalized;
}

interface Props {
  version: string;
  recentProjects: readonly RecentProject[];
  opening: boolean;
  onOpenDialog(): void;
  onOpenPath(path: string): void;
  onNewProject(template?: StarterTemplate): void;
  onRemoveRecent(path: string): void;
  onClearRecents(): void;
}

const SHORTCUTS: readonly [string, string][] = [
  ['V', 'Translate'],
  ['C', 'Rotate'],
  ['X', 'Scale'],
  ['Z', 'Shear'],
  ['Space', 'Select all'],
  ['Enter', 'Play / Pause'],
  ['K', 'Key bone'],
  ['F', 'Fit view'],
];

export function WelcomeScreen({
  version, recentProjects, opening, onOpenDialog, onOpenPath, onNewProject, onRemoveRecent, onClearRecents,
}: Props) {
  return (
    <div className="empty workspace-empty welcome-screen">
      <div className="welcome-window" role="region" aria-label="Welcome to Bonework">
        <header className="welcome-hero">
          <svg className="welcome-hero-art" viewBox="0 0 640 120" aria-hidden="true">
            <g stroke="currentColor" strokeWidth="1.2" fill="none" opacity="0.22">
              <path d="M365 96 L430 62 L505 74 L575 34" />
              <path d="M430 62 L468 20 L535 16" />
              <path d="M505 74 L548 104 L615 92" />
              <circle cx="365" cy="96" r="4" fill="currentColor" />
              <circle cx="430" cy="62" r="5" fill="currentColor" />
              <circle cx="505" cy="74" r="4.5" fill="currentColor" />
              <circle cx="575" cy="34" r="3.5" fill="currentColor" />
              <circle cx="468" cy="20" r="3.5" fill="currentColor" />
              <circle cx="548" cy="104" r="3.5" fill="currentColor" />
            </g>
            <g stroke="#a6cce1" strokeWidth="1" fill="none" opacity="0.24">
              <path d="M360 112 C425 90, 470 28, 620 46" strokeDasharray="3 4" />
            </g>
          </svg>
          <div className="welcome-brand">
            <span className="welcome-logo"><UiIcon name="brand" /></span>
            <div className="welcome-brand-text">
              <div className="welcome-title-row">
                <h1>Bonework</h1>
                <span className="welcome-badge">v{version}</span>
                <span className="welcome-badge welcome-badge-accent">Spine 3.8 Runtime</span>
              </div>
              <p className="welcome-subtitle">2D Skeletal Animation Studio · Unity &amp; Spine Compatible</p>
            </div>
          </div>
          <div className="empty-actions welcome-primary-actions">
            <button disabled={opening} onClick={onOpenDialog}><UiIcon name="open" />Open project</button>
            <button disabled={opening} onClick={() => onNewProject('blank')}><UiIcon name="newFile" />New project</button>
          </div>
        </header>

        <div className="welcome-body">
          <section className="welcome-recents" aria-label="Recent projects">
            <div className="welcome-section-head">
              <h2>Recent Projects{recentProjects.length > 0 && <span className="welcome-count">{recentProjects.length}</span>}</h2>
              {recentProjects.length > 0 && (
                <button type="button" className="welcome-clear-btn" onClick={onClearRecents}>Clear</button>
              )}
            </div>

            {recentProjects.length > 0 ? (
              <ul className="welcome-recent-list">
                {recentProjects.map(item => (
                  <li key={item.path} className="welcome-recent-row">
                    <button
                      type="button"
                      className="welcome-recent-btn"
                      disabled={opening}
                      title={item.path}
                      onClick={() => onOpenPath(item.path)}
                    >
                      <span className={`welcome-ext-pill ext-${item.format}`}>.{item.format}</span>
                      <span className="welcome-recent-meta">
                        <span className="welcome-recent-top">
                          <strong>{item.name}</strong>
                          <small className="welcome-recent-time">{formatRelativeTime(item.openedAt)}</small>
                        </span>
                        <span className="welcome-recent-bottom">
                          <span className="welcome-recent-path">{formatDir(item.path)}</span>
                          {(item.boneCount !== undefined || item.animationCount !== undefined) && (
                            <span className="welcome-recent-stats">
                              {item.boneCount ?? 0}b · {item.animationCount ?? 0}a
                            </span>
                          )}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="welcome-recent-remove"
                      aria-label={`Remove ${item.name} from recent projects`}
                      title="Remove from list"
                      onClick={() => onRemoveRecent(item.path)}
                    >×</button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="welcome-drop-card">
                <UiIcon name="open" />
                <strong>Drop a project file anywhere to start</strong>
                <span>Recent projects you open or save will appear here for one-click access.</span>
              </div>
            )}
          </section>

          <aside className="welcome-side">
            <section className="welcome-block" aria-label="Starter templates">
              <div className="welcome-section-head"><h2>Starter Templates</h2></div>
              <div className="welcome-templates">
                <button type="button" className="welcome-template-card" disabled={opening} onClick={() => onNewProject('blank')}>
                  <span className="welcome-template-icon"><UiIcon name="bone" /></span>
                  <span>
                    <strong>Blank Skeleton</strong>
                    <small>1 root bone · clean Setup</small>
                  </span>
                </button>
                <button type="button" className="welcome-template-card" disabled={opening} onClick={() => onNewProject('biped')}>
                  <span className="welcome-template-icon template-biped"><SetupPoseIcon /></span>
                  <span>
                    <strong>Biped Character Rig</strong>
                    <small>17 bones · torso, head, L/R limbs</small>
                  </span>
                </button>
                <button type="button" className="welcome-template-card" disabled={opening} onClick={() => onNewProject('prop')}>
                  <span className="welcome-template-icon template-prop"><UiIcon name="path" /></span>
                  <span>
                    <strong>Prop / Sway Chain</strong>
                    <small>4-bone chain · hair, cape, VFX</small>
                  </span>
                </button>
              </div>
            </section>

            <section className="welcome-block" aria-label="Transform shortcuts">
              <div className="welcome-section-head"><h2>Spine Shortcuts</h2></div>
              <div className="welcome-shortcuts">
                {SHORTCUTS.map(([key, desc]) => (
                  <div key={key} className="welcome-shortcut-item">
                    <kbd>{key}</kbd>
                    <span>{desc}</span>
                  </div>
                ))}
              </div>
            </section>
          </aside>
        </div>

        <footer className="welcome-footer">
          <p>Spine .spine · .json · .bonework</p>
          <span className="welcome-footer-tip">Drag &amp; drop files onto this window · Export Unity 3.8 &amp; Media</span>
        </footer>
      </div>
    </div>
  );
}
