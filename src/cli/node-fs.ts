/** FileAccess on a real disk. It behaves like the in-memory disk of the tests wherever `io` depends on it. */
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import type { FileAccess } from '../io/file-access';
import { dirnamePath, toPosix } from '../io/path';

/** Adds the files below `dir` to `out` as paths with '/', each starting with `prefix`; a link is followed to what it points at. */
async function walk(dir: string, prefix: string, out: string[]): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    const relative = `${prefix}${entry.name}`;
    let isDir = entry.isDirectory();
    let isFile = entry.isFile();
    if (entry.isSymbolicLink()) {
      try {
        const target = await stat(path);
        isDir = target.isDirectory();
        isFile = target.isFile();
      } catch { /* a broken link is not a file */ }
    }
    if (isDir) await walk(path, `${relative}/`, out);
    else if (isFile) out.push(relative);
  }
}

export function createNodeFs(): FileAccess {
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
      await walk(toPosix(dir).replace(/(?<=.)\/+$/, ''), '', out);
      return out.sort();
    },
    async mkdirp(path) { await mkdir(toPosix(path), { recursive: true }); },
    async rename(from, to) { await rename(toPosix(from), toPosix(to)); },
  };
}
