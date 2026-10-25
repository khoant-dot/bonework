import type { FileAccess } from '../../src/io/file-access';
import { dirnamePath, joinPath } from '../../src/io/path';

const encoder = new TextEncoder();
// ignoreBOM keeps a leading BOM in the text, the way `fs.readFile(path, 'utf8')` does.
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/**
 * A disk in memory for tests. Like a Linux disk it tells 'A.png' from 'a.png'. Paths are normalized with joinPath, so
 * `/p/./x//y` and `/p/x/y` are one file, and `E:\a\b` is `E:/a/b`. Writing a file creates its folders.
 * Bytes are copied on the way in and out, so a test cannot change a stored file by accident.
 */
export class MemoryFs implements FileAccess {
  private readonly files = new Map<string, Uint8Array>();
  private readonly dirs = new Set<string>();

  constructor(files: Record<string, Uint8Array | string> = {}) {
    for (const [path, data] of Object.entries(files)) this.put(path, data);
  }

  private put(path: string, data: Uint8Array | string): void {
    const key = joinPath(path);
    this.files.set(key, typeof data === 'string' ? encoder.encode(data) : data.slice());
    this.addDirs(dirnamePath(key));
  }

  private addDirs(dir: string): void {
    for (let d = dir; !this.dirs.has(d); d = dirnamePath(d)) {
      this.dirs.add(d);
      if (dirnamePath(d) === d) break;
    }
  }

  private isDir(dir: string): boolean {
    return this.dirs.has(dir) || dirnamePath(dir) === dir;
  }

  private get(path: string): Uint8Array {
    const key = joinPath(path);
    const data = this.files.get(key);
    if (data === undefined) throw new Error(`File not found: ${key}`);
    return data;
  }

  has(p: string): boolean { return this.files.has(joinPath(p)); }
  text(p: string): string { return decoder.decode(this.get(p)); }
  bytes(p: string): Uint8Array { return this.get(p).slice(); }
  delete(p: string): void { this.files.delete(joinPath(p)); }

  async readText(path: string): Promise<string> { return this.text(path); }
  async readBytes(path: string): Promise<Uint8Array> { return this.bytes(path); }
  async writeText(path: string, text: string): Promise<void> { this.put(path, text); }
  async writeBytes(path: string, data: Uint8Array): Promise<void> { this.put(path, data); }
  async exists(path: string): Promise<boolean> { return this.has(path) || this.isDir(joinPath(path)); }
  async isDirectory(path: string): Promise<boolean> { return this.isDir(joinPath(path)); }

  /** The files below `dir` as paths relative to it, sorted. */
  private below(dir: string): string[] {
    const root = joinPath(dir);
    if (!this.isDir(root)) throw new Error(`Directory not found: ${root}`);
    const prefix = root.endsWith('/') ? root : `${root}/`;
    const out: string[] = [];
    for (const key of this.files.keys()) if (key.startsWith(prefix)) out.push(key.slice(prefix.length));
    return out.sort();
  }

  async listFiles(dir: string): Promise<string[]> { return this.below(dir); }

  async listDir(dir: string): Promise<string[]> {
    return this.below(dir).filter(file => !file.includes('/'));
  }

  async mkdirp(path: string): Promise<void> { this.addDirs(joinPath(path)); }

  async rename(from: string, to: string): Promise<void> {
    const data = this.get(from);
    this.files.delete(joinPath(from));
    this.put(to, data);
  }
}
