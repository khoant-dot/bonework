/** FileAccess on a real disk. It behaves like the in-memory disk of the tests wherever `io` depends on it. */
import { mkdir, readFile, readdir, realpath, rename, stat, writeFile } from 'node:fs/promises';
import type { FileAccess } from '../io/file-access';
import { dirnamePath, toPosix } from '../io/path';

/** What the walk needs to know about a directory entry; `Dirent` fits. */
export interface DirEntry { name: string; isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean }

/** The disk calls the walk makes. Tests replace them; the defaults are the real thing. */
export interface NodeFsOptions {
  readdir?: (dir: string) => Promise<DirEntry[]>;
  realpath?: (path: string) => Promise<string>;
  rename?: (from: string, to: string) => Promise<void>;
  retryDelay?: (ms: number) => Promise<void>;
}

/** Posix form without trailing slashes, except that a root stays a root: `C:/` is not `C:` (the current folder of drive C), `/` is not ''. */
function cleanDir(dir: string): string {
  const p = toPosix(dir);
  if (/^[A-Za-z]:\/+$/.test(p)) return `${p.slice(0, 2)}/`;
  if (/^\/+$/.test(p)) return '/';
  return p.replace(/\/+$/, '');
}

function childPath(dir: string, name: string): string {
  return dir.endsWith('/') ? `${dir}${name}` : `${dir}/${name}`;
}

/** A folder the user may not enter (System Volume Information, $RECYCLE.BIN, ...). */
function isPermissionError(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  return code === 'EPERM' || code === 'EACCES';
}

export function createNodeFs(options: NodeFsOptions = {}): FileAccess {
  const readEntries = options.readdir ?? (dir => readdir(dir, { withFileTypes: true }));
  const realOf = options.realpath ?? realpath;
  const renameFile = options.rename ?? rename;
  const retryDelay = options.retryDelay ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));

  /** Whether an entry is a folder or a file; a link counts as what it points at, and a broken link as neither. */
  async function kindOf(dir: string, entry: DirEntry): Promise<'dir' | 'file' | 'other'> {
    let isDir = entry.isDirectory();
    let isFile = entry.isFile();
    if (entry.isSymbolicLink()) {
      try {
        const target = await stat(childPath(dir, entry.name));
        isDir = target.isDirectory();
        isFile = target.isFile();
      } catch { /* a broken link is not a file */ }
    }
    return isDir ? 'dir' : isFile ? 'file' : 'other';
  }

  /**
   * Adds the files below `dir` to `out` as paths with '/', each starting with `prefix`. `inside` holds the real paths of
   * the folders being walked, so a link back into one of them is not entered again. A folder below the first that
   * cannot be read for lack of permission is left out; any other failure, and an unreadable first folder, is thrown.
   */
  async function walk(dir: string, prefix: string, out: string[], inside: Set<string>): Promise<void> {
    let entries: DirEntry[];
    try {
      entries = await readEntries(dir);
    } catch (e) {
      if (prefix !== '' && isPermissionError(e)) return;
      throw e;
    }
    let real = dir;
    try { real = await realOf(dir); } catch { /* keep the given path */ }
    if (inside.has(real)) return;
    inside.add(real);
    try {
      for (const entry of entries) {
        const kind = await kindOf(dir, entry);
        if (kind === 'dir') await walk(childPath(dir, entry.name), `${prefix}${entry.name}/`, out, inside);
        else if (kind === 'file') out.push(`${prefix}${entry.name}`);
      }
    } finally {
      inside.delete(real);
    }
  }

  const ensureParent = async (path: string): Promise<void> => { await mkdir(dirnamePath(path), { recursive: true }); };
  return {
    readText: path => readFile(toPosix(path), 'utf8'),
    readBytes: async path => new Uint8Array(await readFile(toPosix(path))),
    async writeText(path, text) { const p = toPosix(path); await ensureParent(p); await writeFile(p, text, 'utf8'); },
    async writeBytes(path, data) { const p = toPosix(path); await ensureParent(p); await writeFile(p, data); },
    async exists(path) { try { await stat(toPosix(path)); return true; } catch { return false; } },
    async isDirectory(path) { try { return (await stat(toPosix(path))).isDirectory(); } catch { return false; } },
    async listFiles(dir) {
      const out: string[] = [];
      await walk(cleanDir(dir), '', out, new Set());
      return out.sort();
    },
    async listDir(dir) {
      const folder = cleanDir(dir);
      const names: string[] = [];
      for (const entry of await readEntries(folder)) if (await kindOf(folder, entry) === 'file') names.push(entry.name);
      return names.sort();
    },
    async mkdirp(path) { await mkdir(toPosix(path), { recursive: true }); },
    async rename(from, to) {
      const delays = [30, 60, 120, 240, 480];
      for (let attempt = 0; ; attempt++) {
        try { await renameFile(toPosix(from), toPosix(to)); return; }
        catch (error) {
          const code = (error as { code?: unknown } | null)?.code;
          if (attempt >= delays.length || !['EPERM', 'EACCES', 'EBUSY'].includes(String(code))) throw error;
          await retryDelay(delays[attempt]);
        }
      }
    },
  };
}
