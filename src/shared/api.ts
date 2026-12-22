/**
 * The contract between Electron's main process, the preload script and the renderer.
 * The renderer only ever talks to the outside world through `window.bonework`.
 */
import type { SkeletonDoc } from '../core/model';
import type { FileAccess } from '../io/file-access';

export const FS_METHODS = ['readText', 'readBytes', 'writeText', 'writeBytes', 'exists', 'isDirectory',
  'listFiles', 'listDir', 'mkdirp', 'rename'] as const;
export type FsMethod = (typeof FS_METHODS)[number];

export const CHANNELS = {
  fs: (m: FsMethod) => `fs:${m}`,
  openDialog: 'dialog:open',
  importSpineProject: 'spine:import-project',
  saveSpineProject: 'spine:save-project',
  saveDialog: 'dialog:save',
  imageDialog: 'dialog:images',
  imageFolderDialog: 'dialog:image-folder',
  exportDialog: 'dialog:export',
  framesDialog: 'dialog:frames',
  mediaDialog: 'dialog:media',
  encodeMedia: 'media:encode',
  cancelMedia: 'media:cancel',
  openFile: 'app:open-file',
} as const;

/** Private JSON export from a user's Spine installation, with an absolute image directory. */
export interface ImportedSpineSkeleton {
  name: string; json: string; boneCount: number; animationCount: number;
}
export interface ImportedSpineProject { skeletons: ImportedSpineSkeleton[]; nativeRevision?: string }
export interface SaveNativeSpinePayload {
  projectPath: string;
  skeletonName: string;
  doc: SkeletonDoc;
  images: [string, Uint8Array][];
  source?: { path: string; revision: string };
}
export type MediaFormat = 'gif' | 'mp4' | 'mov';
export interface MediaJob { id: string; framePrefix: string; outputPath: string }

export interface BoneworkApi {
  fs: FileAccess;
  /** The chosen path, or null when the user cancels. */
  openDialog(): Promise<string | null>;
  /** Convert a native Spine project; null when choosing the installed executable is canceled. */
  importSpineProject(path: string): Promise<ImportedSpineProject | null>;
  saveSpineProject(payload: SaveNativeSpinePayload): Promise<string>;
  /** Pick a .spine or .bonework destination. */
  saveDialog(defaultPath?: string): Promise<string | null>;
  /** Pick PNG files to add to the current project. */
  imageDialog(): Promise<string[]>;
  /** Pick a folder of PNG files that hold the images of one skin; null when the user cancels. */
  imageFolderDialog(): Promise<string | null>;
  /** Pick the output Spine JSON path; atlas and pages will be written beside it. */
  exportDialog(defaultPath?: string): Promise<string | null>;
  /** Pick a PNG name used as the prefix for an animation sequence. */
  framesDialog(defaultPath?: string): Promise<string | null>;
  mediaDialog(format: MediaFormat, defaultPath?: string): Promise<MediaJob | null>;
  encodeMedia(id: string, startFrame: number, fps: number): Promise<string>;
  cancelMedia(id: string): Promise<void>;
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
