/**
 * Everything `io` needs from a disk. The CLI implements it with `node:fs`, the editor with IPC to the main
 * process and the tests with an in-memory map, so `io` itself never touches a file API. Paths use '/' (see path.ts).
 */
export interface FileAccess {
  readText(path: string): Promise<string>;
  readBytes(path: string): Promise<Uint8Array>;
  writeText(path: string, text: string): Promise<void>;
  writeBytes(path: string, data: Uint8Array): Promise<void>;
  /** A file or a folder. */
  exists(path: string): Promise<boolean>;
  /** False for a file and for a path that does not exist. */
  isDirectory(path: string): Promise<boolean>;
  /** Every file below `dir`, folders searched recursively; paths relative to `dir`, with '/', sorted. Folders are not listed. */
  listFiles(dir: string): Promise<string[]>;
  /** The files directly in `dir`, not those in folders below: bare names, sorted. Folders are not listed. */
  listDir(dir: string): Promise<string[]>;
  /** Creates the folder and its parents; nothing happens when it exists. */
  mkdirp(path: string): Promise<void>;
  /** Moves a file; a file already at `to` is replaced. */
  rename(from: string, to: string): Promise<void>;
}
