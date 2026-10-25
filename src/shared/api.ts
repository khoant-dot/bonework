/**
 * The contract between Electron's main process, the preload script and the renderer.
 * The renderer only ever talks to the outside world through `window.bonework`.
 */
import type { FileAccess } from '../io/file-access';

export const FS_METHODS = ['readText', 'readBytes', 'writeText', 'writeBytes', 'exists', 'isDirectory',
  'listFiles', 'listDir', 'mkdirp', 'rename'] as const;
export type FsMethod = (typeof FS_METHODS)[number];

export const CHANNELS = {
  fs: (m: FsMethod) => `fs:${m}`,
  openDialog: 'dialog:open',
  openFile: 'app:open-file',
} as const;

export interface BoneworkApi {
  fs: FileAccess;
  /** The chosen path, or null when the user cancels. */
  openDialog(): Promise<string | null>;
  /** Called when main asks to open a file (menu, command line, Finder). Returns a function that unsubscribes. */
  onOpenFile(cb: (path: string) => void): () => void;
  /** Where a dropped file lives on disk (forward slashes), or '' for a file that exists only in memory. */
  pathForFile(file: File): string;
  platform: 'win32' | 'darwin' | 'linux';
}

/** Per-frame cost of building and drawing the view, over the last 120 frames. */
export interface FrameStats { frames: number; avgMs: number; maxMs: number }

/** Read-only hooks for end-to-end tests and diagnostics. */
export interface BoneworkDebug {
  state(): { path: string | null; skin: string | null; animation: string | null; time: number; playing: boolean; warnings: string[]; error: string | null };
  frameStats(): FrameStats;
}

declare global {
  interface Window { bonework: BoneworkApi; __boneworkDebug: BoneworkDebug }
}
