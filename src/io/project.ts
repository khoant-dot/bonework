/**
 * The `.bonework` project file: one JSON file next to an images folder. The JSON holds the skeleton (`doc`), the export
 * settings and the editor's own state; the images stay PNG files in `imagesDir`, named `<image name>.png`.
 */
import { completeDrawOrders } from '../core/add-slot';
import type { SkeletonDoc } from '../core/model';
import { DEFAULT_EXPORT_SETTINGS, type ExportSettings } from './export';
import type { FileAccess } from './file-access';
import { basenamePath, dirnamePath, joinPath, resolvePath, toPosix } from './path';

export const PROJECT_EXTENSION = '.bonework';

const FORMAT = 'bonework';
const VERSION = 1;

export interface ProjectFile {
  format: 'bonework';
  version: 1;
  /** Relative to the project file, with '/'. */
  imagesDir: string;
  doc: SkeletonDoc;
  exportSettings: Omit<ExportSettings, 'name'>;
  /** Whatever the editor wants to remember (camera, selection, ...); the core never looks inside. */
  editor: Record<string, unknown>;
}

/** Thrown when a file is not a project this version can open. */
export class ProjectFormatError extends Error {
  override name = 'ProjectFormatError';
}

export function createProject(doc: SkeletonDoc): ProjectFile {
  return { format: FORMAT, version: VERSION, imagesDir: 'images', doc, exportSettings: { ...DEFAULT_EXPORT_SETTINGS }, editor: {} };
}

/** Two-space JSON and a final newline. The doc is plain data, so it is written as it is, in the order it has. */
export function serializeProject(p: ProjectFile): string {
  return JSON.stringify(p, null, 2) + '\n';
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Reads a project. The parsed object is returned as it is, never copied key by key, so names in the doc such as
 * `__proto__` stay what they were. Only the layout of the file is checked here, not what is inside `doc`.
 */
export function parseProject(text: string): ProjectFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch (e) {
    throw new ProjectFormatError(`Invalid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!isObject(parsed) || parsed.format !== FORMAT) throw new ProjectFormatError('Not a Bonework project.');
  const { version, imagesDir, doc, exportSettings, editor } = parsed;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new ProjectFormatError('Invalid project: version must be a whole number of 1 or more.');
  }
  if (version > VERSION) throw new ProjectFormatError(`Project version ${version} is newer than this app supports (${VERSION}).`);
  if (typeof imagesDir !== 'string') throw new ProjectFormatError("Invalid project: 'imagesDir' must be a text.");
  if (!isObject(doc) || !['bones', 'slots', 'skins', 'animations'].every(k => Array.isArray(doc[k])) || typeof doc.fps !== 'number' || !isObject(doc.extras)) {
    throw new ProjectFormatError("Invalid project: 'doc' must be a skeleton.");
  }
  if (!isObject(exportSettings)) throw new ProjectFormatError("Invalid project: 'exportSettings' must be an object.");
  if (!isObject(editor)) throw new ProjectFormatError("Invalid project: 'editor' must be an object.");
  return parsed as unknown as ProjectFile;
}

/** An image name is a relative path below the images folder; `..` would let a file out of it. */
function staysInside(name: string): boolean {
  return !toPosix(name).split('/').includes('..');
}

/**
 * Writes `images` (name to PNG bytes) as `<imagesDir>/<name>.png` next to the project file, then the project itself:
 * to `<projectPath>.tmp` first and then renamed over `projectPath`, so a crash never leaves half a project file.
 * Throws before writing anything when an image name would leave the images folder.
 */
export async function saveProject(
  fs: FileAccess,
  projectPath: string,
  project: ProjectFile,
  images: ReadonlyMap<string, Uint8Array> = new Map(),
): Promise<void> {
  const file = joinPath(projectPath);
  const folder = dirnamePath(file);
  const imagesDir = resolvePath(folder, project.imagesDir);
  const pngs: Array<{ path: string; data: Uint8Array }> = [];
  for (const [name, data] of images) {
    if (!staysInside(name)) throw new Error(`Image name '${name}' is not allowed: it must stay inside the images folder.`);
    pngs.push({ path: joinPath(imagesDir, `${name}.png`), data });
  }

  await fs.mkdirp(folder);
  const made = new Set<string>();
  for (const { path, data } of pngs) {
    const dir = dirnamePath(path);
    if (!made.has(dir)) {
      await fs.mkdirp(dir);
      made.add(dir);
    }
    await fs.writeBytes(path, data);
  }
  const temporary = `${file}.tmp`;
  await fs.writeText(temporary, serializeProject(project));
  await fs.rename(temporary, file);
}

export interface OpenedProject { project: ProjectFile; imagesDir: string; imageNames: string[] }

/** Reads the project and lists its images; `imagesDir` in the result is the folder resolved against the project file. */
export async function openProject(fs: FileAccess, projectPath: string): Promise<OpenedProject> {
  const file = joinPath(projectPath);
  const parsed = parseProject(await fs.readText(file));
  // Up to 0.28.40 a new slot was left out of the draw order keys, and such a project could not be exported.
  const project = { ...parsed, doc: completeDrawOrders(parsed.doc) };
  const imagesDir = resolvePath(dirnamePath(file), project.imagesDir);
  return { project, imagesDir, imageNames: await listImageNames(fs, imagesDir) };
}

/** The `.png` files below `imagesDir` (any letter case) as image names: relative path without the extension, sorted. A missing folder has none. */
export async function listImageNames(fs: FileAccess, imagesDir: string): Promise<string[]> {
  if (!await fs.isDirectory(imagesDir)) return [];
  return (await fs.listFiles(imagesDir))
    .filter(file => basenamePath(file).length > '.png'.length && file.toLowerCase().endsWith('.png'))
    .map(file => file.slice(0, -'.png'.length))
    .sort();
}
