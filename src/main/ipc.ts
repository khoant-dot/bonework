import type { FileAccess } from '../io/file-access';
import { CHANNELS, FS_METHODS } from '../shared/api';

/** The part of Electron's ipcMain this module needs, so it can be tested without Electron. */
export interface IpcLike {
  handle(channel: string, fn: (event: unknown, ...args: any[]) => unknown): void;
}

/** Serves every FileAccess method on its own channel (`fs:<method>`). */
export function registerFsHandlers(ipc: IpcLike, fs: FileAccess): void {
  for (const method of FS_METHODS) {
    const fn = fs[method] as (...args: unknown[]) => Promise<unknown>;
    ipc.handle(CHANNELS.fs(method), (_event, ...args) => fn.apply(fs, args));
  }
}
